// AiService (docs/17-ai.md): the one way any part of the core uses a model.
// It knows which providers have keys (secrets) and whether they work, resolves
// a tier to a model (pinned in settings, else the newest of the tier's family
// the key can use, else a known fallback), and runs calls: an agent loop
// (Magic), a text completion or an object. Every call names its purpose for
// the log. Background calls (nobody is waiting) share a small limit, so they
// can't flood a provider or slow down a run the user is watching.
//
// Each key's model list is kept in $CMD_HOME/ai-models.json, so tiers resolve
// at startup and offline; it is listed again when the key changes and daily.
//
// A plan (docs/65: the person's own signed-in Claude Code, cli/claude.ts) serves the
// purposes ai.plan.purposes names while its switch is on; everything else stays on
// the keys. A plan at its limit fails fast, or falls back to a key if allowed.

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import type { ContextRecord } from "./context.ts";
import { logger } from "@cmd/protocol/node";
import {
  AI_PROVIDER_IDS,
  AI_PROVIDERS,
  AUTO_MODEL,
  isAiProvider,
  type AiAnyProvider,
  type AiCliProvider,
  type AiModel,
  type AiModelChoice,
  type AiProvider,
  type AiProviderStatus,
  type AiStatus,
  type AiTier,
  type Settings,
} from "@cmd/protocol";
import type { SecretsService } from "../kernel/secrets.ts";
import { aiBackend, completeObject, completeText, runAgent, type AgentResult, type AgentRun, type AiBackendOptions, type Backend, type CompleteRequest, type CompleteResult, type ObjectRequest, type Usage } from "./backends.ts";
import { RunBridge } from "./cli/bridge.ts";
import { PlanError } from "./cli/common.ts";
import { Plans, type PlanOptions } from "./cli/plans.ts";
import { FALLBACK_MODELS, KeyRejected, listModels, pickModel } from "./models.ts";
import type { CoreContext } from "../kernel/context.ts";

const log = logger("ai");

/** Model lists older than this are listed again (in the background). */
const STALE_MS = 24 * 3600_000;
/** ai.models answers from the cache when it is this fresh (the popup opens instantly). */
const POPUP_TTL_MS = 10 * 60_000;
/** Background calls at once, across all features. */
const BACKGROUND_LIMIT = 2;

/** No provider has a key that works: AI features say so instead of failing. */
export class AiNotConfigured extends Error {
  constructor() {
    super("No AI provider is set up. Add an API key in Settings → AI.");
  }
}


export interface AiServiceOptions {
  settings: () => Settings;
  secrets: SecretsService;
  /** Where ai-models.json lives; null: in memory (tests, the CLI writes it too). */
  stateDir: string | null;
  /** Tests: the model list (default: the provider's /v1/models). */
  listModels?: typeof listModels;
  /** Every call, when it ended: for the event log (ai.call) and cost totals. */
  onCall?: (call: AiCallRecord) => void;
  /** The plans (docs/65); absent: none (the CLI's own AiService). */
  plan?: PlanOptions;
}

/** What one model call was: for the log. Input and output are the texts sent and received, when the call had them. */
export interface AiCallRecord {
  purpose: string;
  provider: AiAnyProvider;
  model: string;
  tier: AiTier;
  ms: number;
  usage: Usage | null;
  ok: boolean;
  error?: string;
  input?: string;
  output?: string;
  context?: ContextRecord;
}

export interface CallOptions {
  tier: AiTier;
  /** What the call is for, for the log and per-feature totals: "magic", "notify.agentDone". */
  purpose: string;
  /** Nobody is waiting on it: it queues behind other background calls. */
  background?: boolean;
  /** Overrides (the CLI's --provider/--model/--effort). */
  provider?: AiProvider;
  model?: string;
  effort?: AiBackendOptions["effort"];
  /** What the input was built from (ai/context.ts), recorded with the call. */
  context?: ContextRecord;
}

interface Cached {
  /** Which key the list is for (a hash; the key itself stays in secrets.json). */
  key: string;
  at: number;
  list: AiModel[];
}

const hashKey = (key: string) => createHash("sha256").update(key).digest("hex").slice(0, 16);

/** Whether an AI SDK error means the provider refused the key. */
const isAuthError = (e: unknown) => e instanceof KeyRejected || (e as { statusCode?: number } | null)?.statusCode === 401;

class Limiter {
  #running = 0;
  #queue: (() => void)[] = [];
  readonly max: number;
  constructor(max: number) {
    this.max = max;
  }
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.#running >= this.max) await new Promise<void>((r) => this.#queue.push(r));
    this.#running++;
    try {
      return await fn();
    } finally {
      this.#running--;
      this.#queue.shift()?.();
    }
  }
}

/** What a call runs on: a key provider, or a plan. */
type Route = { key: AiBackendOptions } | { plan: AiCliProvider; model: string };


export class AiService extends EventEmitter<{ updated: [AiStatus] }> {
  #o: AiServiceOptions;
  /** Run tokens for tools.list/tools.call from a plan's `cmd mcp` (cli/bridge.ts). */
  readonly bridge = new RunBridge();
  #plans: Plans | null = null;
  #file: string | null;
  #cache: Partial<Record<AiProvider, Cached>>;
  /** Per provider: the key hash last seen, and what is known about that key. */
  #seen: Partial<Record<AiProvider, string | null>> = {};
  #state: Partial<Record<AiProvider, { state: AiProviderStatus["state"]; error?: string }>> = {};
  #listing = new Map<AiProvider, Promise<AiModel[]>>();
  #background = new Limiter(BACKGROUND_LIMIT);
  #timer: ReturnType<typeof setInterval> | null = null;

  constructor(o: AiServiceOptions) {
    super();
    this.#o = o;
    this.#file = o.stateDir ? path.join(o.stateDir, "ai-models.json") : null;
    this.#cache = this.#readCache();
    for (const p of AI_PROVIDER_IDS) this.#keyChanged(p);
    if (o.plan) this.usePlans(o.plan);
    o.secrets.on("updated", () => {
      if (AI_PROVIDER_IDS.map((p) => this.#keyChanged(p)).some(Boolean)) this.#emit();
    });
  }

  /** Check keys never checked or not lately, now and every few hours (the core calls this; the CLI doesn't). */
  start(): void {
    if (this.#plans?.on()) void this.#plans.checkNew();
    const check = () => {
      for (const p of AI_PROVIDER_IDS) {
        const c = this.#cache[p];
        if (this.#key(p) && (this.#state[p]?.state === "unchecked" || !c || Date.now() - c.at > STALE_MS)) void this.#list(p).catch(() => {});
      }
    };
    check();
    this.#timer = setInterval(check, 3 * 3600_000);
    this.#timer.unref?.();
  }

  dispose(): void {
    if (this.#timer) clearInterval(this.#timer);
  }

  /** Settings that change what tiers resolve to changed (the core binds ai.*). */
  settingsChanged(): void {
    // Switched on: find out whom the CLI is signed in to.
    if (this.#plans?.on() && !this.#plans.checked) void this.#plans.checkNew();
    this.#emit();
  }

  // ── plans (docs/65) ────────────────────────────────────

  /** Set up the plans (the core does with a state dir; tests with a fake CLI). */
  usePlans(o: PlanOptions): void {
    this.#plans = new Plans(o, { settings: this.#o.settings, bridge: this.bridge, changed: () => this.#emit() });
  }

  /** Look for the agent CLIs again and ask whom they're signed in to. */
  async checkPlans(): Promise<AiStatus> {
    await this.#plans?.check();
    return this.status();
  }

  /** Whether a call for `purpose` can run now (a feature asks before it builds a prompt). */
  ready(purpose: string): boolean {
    const plan = this.#plans?.serves({ purpose });
    if (plan) return !this.#plans!.plan(plan).refusal() || (!!this.#o.settings()["ai.plan.fallback"] && this.provider() !== null);
    return this.provider() !== null;
  }

  /** Where a call goes: the plan for its purpose (or a key, when the plan can't and that's allowed), else a key. */
  #route(o: CallOptions): Route {
    const plan = this.#plans?.serves(o);
    if (!plan) return { key: this.#choose(o) };
    const p = this.#plans!.plan(plan);
    const no = p.refusal();
    if (!no) return { plan, model: o.model?.trim() || p.model(o.tier).id };
    if (!this.#o.settings()["ai.plan.fallback"] || !this.provider()) throw no;
    log.info(`${o.purpose}: the ${plan} plan can't (${no.kind}), using a key`);
    return { key: this.#choose(o) };
  }

  /** A plan's call: once the account is known, logged like a key's; what it says about the plan marks it. */
  async #planCall<T>(o: CallOptions, plan: AiCliProvider, model: string, fn: () => Promise<{ usage: Usage; model: string } & T>, io?: { input: string; output: (r: T) => string }): Promise<T & { usage: Usage; model: string }> {
    const p = this.#plans!.plan(plan);
    await p.signedIn();
    try {
      const r = await this.#call(o, { provider: plan, model }, fn, io);
      p.ended(null);
      return r;
    } catch (e) {
      p.ended(e);
      throw e;
    }
  }

  /** A one-shot call on the plan; at its limit, on a key instead when that's allowed. */
  async #planOnce<T>(o: CallOptions, plan: AiCliProvider, model: string, run: () => Promise<CompleteResult<T>>, key: (b: AiBackendOptions) => Promise<CompleteResult<T>>, io: { input: string; output: (r: CompleteResult<T>) => string }): Promise<CompleteResult<T>> {
    try {
      return await this.#planCall(o, plan, model, run, io as never);
    } catch (e) {
      if (!(e instanceof PlanError && e.kind === "limit" && this.#o.settings()["ai.plan.fallback"] && this.provider())) throw e;
      const b = this.#choose(o);
      return this.#call(o, b, () => key(b), io as never);
    }
  }

  // ── status ─────────────────────────────────────────────

  status(): AiStatus {
    const providers = Object.fromEntries(AI_PROVIDER_IDS.map((p) => [p, this.#providerStatus(p)])) as AiStatus["providers"];
    const provider = this.provider();
    if (!this.#plans) return { ready: provider !== null, provider, providers };
    const plans = this.#plans.status();
    return { ready: provider !== null || Object.values(plans).some((p) => p.state === "ready"), provider, providers, plans };
  }

  /** The provider calls use: ai.provider if its key is usable, else another one that is. */
  provider(): AiProvider | null {
    const usable = (p: AiProvider) => !!this.#key(p) && this.#state[p]?.state !== "rejected";
    const preferred = this.#o.settings()["ai.provider"];
    if (usable(preferred)) return preferred;
    return AI_PROVIDER_IDS.find(usable) ?? null;
  }

  /** The model `tier` uses with `provider`: pinned in settings, else picked from the key's list, else the fallback. */
  model(provider: AiProvider, tier: AiTier): AiModelChoice {
    const list = this.#cache[provider]?.list ?? [];
    const setting = String(this.#o.settings()[AI_PROVIDERS[provider].tiers[tier]] ?? "").trim();
    if (setting && setting !== AUTO_MODEL) return { id: setting, name: list.find((m) => m.id === setting)?.name ?? setting, auto: false };
    const picked = pickModel(provider, tier, list);
    if (picked) return { id: picked.id, name: picked.name, auto: true };
    const id = FALLBACK_MODELS[provider][tier];
    return { id, name: id, auto: true };
  }

  #providerStatus(p: AiProvider): AiProviderStatus {
    const key = this.#o.secrets.status()[AI_PROVIDERS[p].keySecret];
    if (!key.set) return { key, state: "none" };
    const st = this.#state[p] ?? { state: "unchecked" };
    return { key, state: st.state, error: st.error, models: { smart: this.model(p, "smart"), fast: this.model(p, "fast") } };
  }

  #emit(): void {
    this.emit("updated", this.status());
  }

  // ── keys ───────────────────────────────────────────────

  #key(p: AiProvider): string | undefined {
    return this.#o.secrets.get(AI_PROVIDERS[p].keySecret);
  }

  /** Notice a new, changed or removed key; true if it changed. A key the cache knows is known to work. */
  #keyChanged(p: AiProvider): boolean {
    const key = this.#key(p);
    const h = key ? hashKey(key) : null;
    if (p in this.#seen && this.#seen[p] === h) return false;
    this.#seen[p] = h;
    if (!h) this.#state[p] = { state: "none" };
    else if (this.#cache[p]?.key === h) this.#state[p] = { state: "ok" };
    else {
      this.#state[p] = { state: "unchecked" };
      if (this.#timer) void this.#list(p).catch(() => {});
    }
    return true;
  }

  /**
   * Check a key with the provider and store it. A refused key is not stored
   * (throws why); a key that can't be checked now is stored unchecked.
   */
  async connect(provider: string, key: string | null): Promise<AiStatus> {
    if (!isAiProvider(provider)) throw new Error(`unknown provider "${provider}"`);
    const secret = AI_PROVIDERS[provider].keySecret;
    const k = key?.trim();
    if (!k) {
      this.#o.secrets.set(secret, null);
      return this.status();
    }
    try {
      const list = await (this.#o.listModels ?? listModels)(provider, k);
      this.#remember(provider, k, list);
      log.info(`${provider} key added`, { models: list.length });
    } catch (e) {
      if (e instanceof KeyRejected) throw new Error(`${AI_PROVIDERS[provider].title} didn't accept this key.`);
      log.warn(`could not check the ${provider} key, storing it unchecked: ${(e as Error).message}`);
      this.#seen[provider] = hashKey(k);
      this.#state[provider] = { state: "unchecked", error: `Couldn't reach ${AI_PROVIDERS[provider].title} to check the key.` };
    }
    // The cache already knows the key, so the secrets event doesn't list again.
    this.#o.secrets.set(secret, k);
    this.#emit();
    return this.status();
  }

  // ── models ─────────────────────────────────────────────

  /** The models `provider` offers to the stored key, newest first (refresh: ask again). */
  async models(provider: string, refresh = false): Promise<AiModel[]> {
    if (!isAiProvider(provider)) throw new Error(`unknown provider "${provider}"`);
    const key = this.#key(provider);
    if (!key) throw new Error(`No ${AI_PROVIDERS[provider].title} API key`);
    const c = this.#cache[provider];
    if (!refresh && c?.key === hashKey(key) && Date.now() - c.at < POPUP_TTL_MS) return c.list;
    return this.#list(provider);
  }

  /** List the key's models (one request at a time per provider) and record what that says about the key. */
  #list(p: AiProvider): Promise<AiModel[]> {
    const running = this.#listing.get(p);
    if (running) return running;
    const key = this.#key(p);
    if (!key) return Promise.reject(new Error(`No ${AI_PROVIDERS[p].title} API key`));
    const run = (this.#o.listModels ?? listModels)(p, key)
      .then((list) => {
        if (this.#key(p) === key) this.#remember(p, key, list), this.#emit();
        return list;
      })
      .catch((e: Error) => {
        if (this.#key(p) === key) {
          if (e instanceof KeyRejected) this.#reject(p);
          else if (this.#state[p]?.state !== "ok") (this.#state[p] = { state: "unchecked", error: `Couldn't reach ${AI_PROVIDERS[p].title}: ${e.message}` }), this.#emit();
        }
        log.warn(`listing ${p} models failed: ${e.message}`);
        throw e;
      })
      .finally(() => this.#listing.delete(p));
    this.#listing.set(p, run);
    return run;
  }

  #remember(p: AiProvider, key: string, list: AiModel[]): void {
    const h = hashKey(key);
    this.#cache[p] = { key: h, at: Date.now(), list };
    this.#seen[p] = h;
    this.#state[p] = { state: "ok" };
    this.#writeCache();
  }

  #reject(p: AiProvider): void {
    if (this.#state[p]?.state === "rejected") return;
    log.warn(`${p} refused the stored key`);
    this.#state[p] = { state: "rejected", error: `${AI_PROVIDERS[p].title} no longer accepts this key.` };
    delete this.#cache[p];
    this.#writeCache();
    this.#emit();
  }

  #readCache(): Partial<Record<AiProvider, Cached>> {
    if (!this.#file) return {};
    try {
      const v = JSON.parse(fs.readFileSync(this.#file, "utf8")) as Record<string, Cached>;
      return Object.fromEntries(Object.entries(v).filter(([p, c]) => isAiProvider(p) && typeof c?.key === "string" && Array.isArray(c.list)));
    } catch {
      return {};
    }
  }

  #writeCache(): void {
    if (!this.#file) return;
    try {
      fs.mkdirSync(path.dirname(this.#file), { recursive: true });
      const tmp = `${this.#file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.#cache) + "\n", { mode: 0o600 });
      fs.renameSync(tmp, this.#file);
    } catch (e) {
      log.warn(`could not save the model lists: ${(e as Error).message}`);
    }
  }

  // ── calls ──────────────────────────────────────────────

  /** What a call runs on; throws AiNotConfigured when no provider is usable. */
  #choose(o: CallOptions): AiBackendOptions {
    const provider = o.provider ?? this.provider();
    if (!provider) throw new AiNotConfigured();
    const apiKey = this.#key(provider);
    if (!apiKey) throw new Error(`No ${AI_PROVIDERS[provider].title} API key. Add one in Settings → AI.`);
    return { provider, apiKey, model: o.model?.trim() || this.model(provider, o.tier).id, effort: o.effort };
  }

  /** Run a call: queued if in the background, logged, and a refused key marks the provider. */
  async #call<T>(o: CallOptions, b: { provider: AiAnyProvider; model: string }, fn: () => Promise<{ usage: Usage; model: string } & T>, io?: { input: string; output: (r: T) => string }): Promise<T & { usage: Usage; model: string }> {
    const t0 = Date.now();
    try {
      const r = await (o.background ? this.#background.run(fn) : fn());
      log.info(o.purpose, { provider: b.provider, model: r.model, ms: Date.now() - t0, tokens: { in: r.usage.input, out: r.usage.output }, ...(r.usage.estimateUSD !== undefined ? { estimateUSD: r.usage.estimateUSD } : {}) });
      this.#o.onCall?.({ purpose: o.purpose, provider: b.provider, model: r.model, tier: o.tier, ms: Date.now() - t0, usage: r.usage, ok: true, input: io?.input, output: io ? safeOutput(() => io.output(r)) : undefined, context: o.context });
      return r;
    } catch (e) {
      if (isAiProvider(b.provider) && isAuthError(e)) this.#reject(b.provider);
      log.warn(`${o.purpose} failed`, { provider: b.provider, model: b.model, error: (e as Error).message });
      this.#o.onCall?.({ purpose: o.purpose, provider: b.provider, model: b.model, tier: o.tier, ms: Date.now() - t0, usage: null, ok: false, error: (e as Error).message, input: io?.input, context: o.context });
      throw e;
    }
  }

  /** A backend for an agent loop (Magic's build). */
  backend(o: CallOptions): Backend {
    const route = this.#route(o);
    if ("plan" in route) {
      const cli = this.#plans!.plan(route.plan).cli;
      return {
        name: route.plan,
        model: route.model,
        run: (r) =>
          this.#planCall(o, route.plan, route.model, async () => {
            const res = await cli.agent(route.model, { system: r.system, messages: r.messages, tools: r.tools, exec: (c) => r.exec(c.name, c.input), maxSteps: r.maxSteps, signal: r.signal, onText: r.onText, onStep: r.onTurn, effort: o.effort });
            const last = res.messages.at(-1);
            return { text: typeof last?.content === "string" ? last.content : "", usage: res.usage, model: res.model };
          }),
      };
    }
    const b = route.key;
    const inner = aiBackend(b);
    return { name: inner.name, model: inner.model, run: (r) => this.#call(o, b, () => inner.run(r)) };
  }

  /**
   * A conversation with tools (a model calling cmd's tools): history in, what the run added out. Logged as one
   * call, with the last message sent and the text that came back.
   */
  agent(o: CallOptions & AgentRun): Promise<AgentResult> {
    const route = this.#route(o);
    const last = o.messages[o.messages.length - 1];
    const io = {
      input: `${o.system}\n\n---\n\n${typeof last?.content === "string" ? last.content : JSON.stringify(last?.content ?? "")}`,
      output: (r: AgentResult) => r.messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n"),
    };
    if ("plan" in route) return this.#planCall(o, route.plan, route.model, () => this.#plans!.plan(route.plan).cli.agent(route.model, o), io as never);
    const b = route.key;
    return this.#call(o, b, () => runAgent(b, o), io as never);
  }

  /** One answer as text. */
  complete(o: CallOptions & CompleteRequest): Promise<CompleteResult<string>> {
    const route = this.#route(o);
    const io = { input: inputText(o), output: (r: CompleteResult<string>) => r.value };
    if ("plan" in route) return this.#planOnce(o, route.plan, route.model, () => this.#plans!.plan(route.plan).cli.completeText(route.model, o), (b) => completeText(b, o), io);
    const b = route.key;
    return this.#call(o, b, () => completeText(b, o), io as never);
  }

  /** One answer as an object matching `schema` (JSON schema); streamed with `onPartial`. */
  object<T>(o: CallOptions & ObjectRequest<T>): Promise<CompleteResult<T>> {
    const route = this.#route(o);
    const io = { input: inputText(o), output: (r: CompleteResult<T>) => JSON.stringify(r.value) };
    if ("plan" in route) return this.#planOnce(o, route.plan, route.model, () => this.#plans!.plan(route.plan).cli.completeObject<T>(route.model, o), (b) => completeObject<T>(b, o), io);
    const b = route.key;
    return this.#call(o, b, () => completeObject<T>(b, o), io as never);
  }
}

const inputText = (o: CompleteRequest) => (o.system ? `${o.system}\n\n---\n\n` : "") + o.prompt;
const safeOutput = (fn: () => string) => {
  try {
    return fn();
  } catch {
    return undefined;
  }
};

/** The AI service (`core.ai`): every model call recorded in the log, settings applied live, clients told. */
export function createAi(core: Pick<CoreContext, "settings" | "secrets" | "data" | "broadcast">, o: { stateDir: string | null; listModels?: AiServiceOptions["listModels"]; cli?: string | null; socketPath?: string }): AiService {
  const cli = o.cli;
  const ai = new AiService({
    settings: () => core.settings.settings,
    secrets: core.secrets,
    stateDir: o.stateDir,
    listModels: o.listModels,
    // A plan's runs (docs/65) reach cmd's tools through this core's own `cmd mcp`, on its socket.
    plan: o.stateDir ? { root: path.join(o.stateDir, "ai"), mcp: () => (cli ? { command: cli, args: ["mcp"] } : null), socketPath: o.socketPath && path.isAbsolute(o.socketPath) ? o.socketPath : null } : undefined,
    // Every model call is a fact: what for, which model, how much; what was sent and what came back as the content.
    onCall: (c) => {
      const at = Date.now() - c.ms;
      const content = c.input !== undefined || c.output !== undefined ? `${c.input ?? ""}\n\n=== output ===\n\n${c.output ?? ""}` : null;
      core.data.record({ id: `ai:${at}:${c.purpose}:${Math.random().toString(36).slice(2, 8)}`, at, until: at + c.ms, type: "ai.call", source: "cmd", text: `${c.purpose} · ${c.model}`, data: { purpose: c.purpose, provider: c.provider, model: c.model, tier: c.tier, ms: c.ms, tokens: { in: c.usage?.input ?? 0, out: c.usage?.output ?? 0 }, ok: c.ok, ...(c.error ? { error: c.error } : {}), ...(c.context ? { context: { budget: c.context.budget, chars: c.context.chars, hash: c.context.hash, parts: c.context.parts, events: c.context.events.slice(0, 500) } } : {}) }, content });
    },
  });
  ai.on("updated", (status) => core.broadcast({ type: "ai.updated", status }));
  core.settings.bind(["ai.provider", "ai.anthropic.model", "ai.anthropic.fastModel", "ai.openai.model", "ai.openai.fastModel", "ai.claudeCode.enabled", "ai.claudeCode.model", "ai.codex.enabled", "ai.codex.model", "ai.geminiCli.enabled", "ai.geminiCli.model", "ai.plan.provider", "ai.plan.purposes", "ai.plan.fallback"], () => ai.settingsChanged());
  return ai;
}
