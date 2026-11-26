// The plans as the AiService sees them (docs/65): for each agent CLI (Claude Code, Codex, Gemini
// CLI), whether it is there, signed in, switched on and within its limits; which purposes the
// plans serve, which plan serves first, and where a call goes when it can't. The service routes
// with it; claude.ts, codex.ts and gemini.ts run the calls.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AI_CLI_PROVIDER_IDS, AI_CLI_PROVIDERS, planOrder, planServes, type AiCliProvider, type AiModelChoice, type AiPlanLimit, type AiPlanStatus, type AiTier, type Settings } from "@cmd/protocol";
import { logger } from "@cmd/protocol/node";
import type { AgentResult, AgentRun, CompleteRequest, CompleteResult, ObjectRequest } from "../backends.ts";
import type { RunBridge } from "./bridge.ts";
import { ClaudeCli, findClaude } from "./claude.ts";
import { CodexCli, findCodex } from "./codex.ts";
import { limitText, PlanError, type CliAccount, type CliOptions, type PlanEvent } from "./common.ts";
import { findGemini, GeminiCli } from "./gemini.ts";
import { CliSessions } from "./sessions.ts";

const log = logger("ai");

/** A plan without a fixed reset time is tried again after this long. */
const LIMIT_RETRY_MS = 15 * 60_000;

/** What a plan's CLI backend does for the AiService (claude.ts, codex.ts, gemini.ts). */
export interface PlanBackend {
  account(bin: string): Promise<CliAccount>;
  agent(model: string, r: AgentRun & { effort?: string }): Promise<AgentResult>;
  completeText(model: string, r: CompleteRequest & { effort?: string }): Promise<CompleteResult<string>>;
  completeObject<T>(model: string, r: ObjectRequest<T> & { effort?: string }): Promise<CompleteResult<T>>;
}

/** What the core gives the plans; tests swap the CLIs and the server. */
export interface PlanOptions {
  /** cmd's folder for the CLIs (<state>/ai); null: a temporary one. */
  root: string | null;
  /** cmd's MCP server for a run's tools (the core's own `cmd mcp`). */
  mcp: () => { command: string; args: string[] } | null;
  socketPath: string | null;
  /** Tests: where each CLI is. Given, only the CLIs named here are found; default: looked for. */
  find?: Partial<Record<AiCliProvider, () => string | null>>;
  env?: () => NodeJS.ProcessEnv;
  /** The person's home (tests: another). */
  home?: string;
  /** Tests: how long Gemini may stay silent. */
  silentMs?: number;
}

const FINDERS: Record<AiCliProvider, (env: NodeJS.ProcessEnv) => string | null> = {
  "claude-code": (env) => findClaude(env),
  codex: (env) => findCodex(env),
  "gemini-cli": (env) => findGemini(env),
};

/** One CLI's plan: its state, the switch, and its limit. */
export class Plan {
  readonly id: AiCliProvider;
  readonly cli: PlanBackend;
  #o: PlanOptions;
  #settings: () => Settings;
  #changed: () => void;
  #bin: string | null;
  #account: CliAccount | null = null;
  #checking: Promise<void> | null = null;
  #limit: (AiPlanLimit & { at: number }) | null = null;
  #used: Record<string, number> | undefined;
  /** Why the last run stopped (it would have billed a key): shown, not sticky. */
  #error: string | undefined;
  /** When a signed-out plan last asked its CLI again (it may have been signed in since). */
  #recheckAt = 0;

  constructor(id: AiCliProvider, o: PlanOptions, make: (c: CliOptions) => PlanBackend, shared: { root: string; sessions: CliSessions; bridge: RunBridge; settings: () => Settings; changed: () => void }) {
    this.id = id;
    this.#o = o;
    this.#settings = shared.settings;
    this.#changed = shared.changed;
    this.cli = make({ bin: () => this.#bin, mcp: o.mcp, socketPath: o.socketPath, root: shared.root, sessions: shared.sessions, bridge: shared.bridge, onPlan: (e) => this.#event(e), env: o.env, home: o.home, silentMs: o.silentMs });
    this.#bin = this.#find();
  }

  get #def() {
    return AI_CLI_PROVIDERS[this.id];
  }

  #find(): string | null {
    const f = this.#o.find;
    return f ? (f[this.id]?.() ?? null) : FINDERS[this.id](this.#o.env?.() ?? process.env);
  }

  /** The switch. */
  on(): boolean {
    return !!this.#settings()[this.#def.enabled];
  }

  /** Whether the account was asked yet (a switched-on plan is asked at start and on first use). */
  get checked(): boolean {
    return !!this.#account || !!this.#checking;
  }

  /** Look for the CLI again and ask whom it is signed in to. */
  check(): Promise<void> {
    this.#checking ??= (async () => {
      this.#bin = this.#find();
      this.#account = this.#bin ? await this.cli.account(this.#bin) : null;
      log.info(`${this.id} plan checked`, { bin: this.#bin, version: this.#account?.version, signedIn: this.#account?.signedIn, plan: this.#account?.plan });
    })().finally(() => {
      this.#checking = null;
      this.#changed();
    });
    return this.#checking;
  }

  #event(e: PlanEvent): void {
    if (e.type === "used") this.#used = { ...this.#used, ...e.used };
    else if (e.type === "limit") {
      log.warn(`${this.id} plan limited`, { ...e.limit });
      this.#limit = { ...e.limit, at: Date.now() };
    } else if (e.type === "auth" && this.#account) this.#account = { ...this.#account, signedIn: false, plan: false, error: e.message };
    this.#changed();
  }

  /** The limit while it holds. */
  #limitNow(): AiPlanLimit | null {
    const l = this.#limit;
    if (!l) return null;
    if (l.resetsAt ? Date.now() >= l.resetsAt : Date.now() - l.at > LIMIT_RETRY_MS) return (this.#limit = null);
    return l;
  }

  status(): AiPlanStatus {
    const a = this.#account;
    const limit = this.#limitNow();
    const state: AiPlanStatus["state"] = !this.#bin ? "missing" : a && !a.plan ? (a.error && !a.version ? "error" : "signedOut") : !this.on() ? "off" : limit ? "limited" : "ready";
    const error = this.#error ?? a?.error ?? (a?.signedIn && !a.plan ? `Signed in with an API key, not a ${this.#def.plan}.` : undefined);
    return {
      state,
      enabled: this.on(),
      ...(this.#bin ? { path: this.#bin } : {}),
      ...(a?.version ? { version: a.version } : {}),
      ...(a?.email ? { account: a.email } : {}),
      ...(a?.planName ? { plan: a.planName } : {}),
      ...(error ? { error } : {}),
      ...(limit ? { limit: { ...(limit.resetsAt ? { resetsAt: limit.resetsAt } : {}), ...(limit.window ? { window: limit.window } : {}), message: limit.message } } : {}),
      ...(this.#used ? { used: this.#used } : {}),
      models: { smart: this.model("smart"), fast: this.model("fast") },
    };
  }

  model(tier: AiTier): AiModelChoice {
    const def = this.#def;
    const id = tier === "fast" ? def.fast : String(this.#settings()[def.model] || "");
    return { id, name: id.charAt(0).toUpperCase() + id.slice(1), auto: false };
  }

  /** Why a call can't go to this plan now, as the error it fails with; null when it can. */
  refusal(): PlanError | null {
    const st = this.status();
    if (st.state === "ready") return null;
    if (st.state === "limited") return new PlanError("limit", limitText(st.limit!, this.#def.plan), st.limit);
    if (st.state === "missing") return new PlanError("missing", `${this.#def.title} isn't installed. Install it, or switch off its plan in Settings → AI.`);
    // Signing in happens outside cmd: look again, at most every half minute, so the next call finds it.
    if (Date.now() - this.#recheckAt > 30_000) {
      this.#recheckAt = Date.now();
      void this.check();
    }
    return new PlanError("auth", this.#notSignedIn());
  }

  #notSignedIn(): string {
    return `${this.#def.title} isn't signed in to a ${this.#def.plan}. Run “${this.#def.login}” in a terminal.`;
  }

  /** Before a call: the account known, and a plan's. */
  async signedIn(): Promise<void> {
    if (!this.#account) await this.check();
    if (!this.#account?.plan) throw new PlanError("auth", this.#account?.error ?? this.#notSignedIn());
  }

  /** After a call: what it says about the plan. */
  ended(e: unknown): void {
    const error = e instanceof PlanError && e.kind === "key" ? e.message : undefined;
    if (error !== this.#error) (this.#error = error), this.#changed();
    if (e instanceof PlanError && e.kind === "missing") void this.check();
  }
}

/** The plans together: routing between them. */
export class Plans {
  readonly #plans: Record<AiCliProvider, Plan>;
  #settings: () => Settings;

  constructor(o: PlanOptions, d: { settings: () => Settings; bridge: RunBridge; changed: () => void }) {
    this.#settings = d.settings;
    const root = o.root ?? fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "cmd-ai-"));
    const sessions = new CliSessions(o.root ? path.join(o.root, "sessions.json") : null);
    const shared = { root, sessions, bridge: d.bridge, settings: d.settings, changed: d.changed };
    this.#plans = {
      "claude-code": new Plan("claude-code", o, (c) => new ClaudeCli(c), shared),
      codex: new Plan("codex", o, (c) => new CodexCli(c), shared),
      "gemini-cli": new Plan("gemini-cli", o, (c) => new GeminiCli(c), shared),
    };
  }

  plan(id: AiCliProvider): Plan {
    return this.#plans[id];
  }

  /** Any plan's switch is on. */
  on(): boolean {
    return AI_CLI_PROVIDER_IDS.some((p) => this.#plans[p].on());
  }

  /** Every switched-on plan was asked for its account. */
  get checked(): boolean {
    return AI_CLI_PROVIDER_IDS.every((p) => !this.#plans[p].on() || this.#plans[p].checked);
  }

  /** Look for the CLIs again and ask whom they're signed in to. */
  async check(only?: AiCliProvider[]): Promise<void> {
    await Promise.all((only ?? AI_CLI_PROVIDER_IDS).map((p) => this.#plans[p].check()));
  }

  /** Check the switched-on plans that weren't asked yet. */
  checkNew(): Promise<void> {
    return this.check(AI_CLI_PROVIDER_IDS.filter((p) => this.#plans[p].on() && !this.#plans[p].checked));
  }

  status(): Record<AiCliProvider, AiPlanStatus> {
    return Object.fromEntries(AI_CLI_PROVIDER_IDS.map((p) => [p, this.#plans[p].status()])) as Record<AiCliProvider, AiPlanStatus>;
  }

  /**
   * The plan a call for `purpose` goes to: one that's switched on, with the purpose named in ai.plan.purposes. The
   * preferred plan (ai.plan.provider) first, then the others in Claude, ChatGPT, Gemini order, the first that can serve
   * now; when none can, the first that's on (its refusal says why). Not when a provider was asked for.
   */
  serves(o: { purpose: string; provider?: string }): AiCliProvider | null {
    if (o.provider || !planServes(String(this.#settings()["ai.plan.purposes"] ?? ""), o.purpose)) return null;
    const on = planOrder(String(this.#settings()["ai.plan.provider"] ?? "")).filter((p) => this.#plans[p].on());
    return on.find((p) => !this.#plans[p].refusal()) ?? on[0] ?? null;
  }
}
