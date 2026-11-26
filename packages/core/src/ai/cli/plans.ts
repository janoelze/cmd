// The plans as the AiService sees them (docs/65): whether the Claude plan is there, signed in,
// switched on and within its limits, which purposes it serves, and where a call goes when it
// can't. The service routes with it; claude.ts runs the calls.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AI_CLI_PROVIDERS, planServes, type AiCliProvider, type AiModelChoice, type AiPlanLimit, type AiPlanStatus, type AiTier, type Settings } from "@cmd/protocol";
import { logger } from "@cmd/protocol/node";
import type { RunBridge } from "./bridge.ts";
import { ClaudeCli, findClaude, limitText, PlanError, type ClaudeAccount, type PlanEvent } from "./claude.ts";
import { CliSessions } from "./sessions.ts";

const log = logger("ai");

/** A plan without a fixed reset time is tried again after this long. */
const LIMIT_RETRY_MS = 15 * 60_000;
const NOT_SIGNED_IN = "Claude Code isn't signed in to a Claude plan. Run “claude login” in a terminal.";

/** What the core gives the plans; tests swap the CLI and the server. */
export interface PlanOptions {
  /** cmd's folder for the CLIs (<state>/ai); null: a temporary one. */
  root: string | null;
  /** cmd's MCP server for a run's tools (the core's own `cmd mcp`). */
  mcp: () => { command: string; args: string[] } | null;
  socketPath: string | null;
  /** Tests: where `claude` is (default: looked for). */
  find?: () => string | null;
  env?: () => NodeJS.ProcessEnv;
}

export class Plans {
  readonly claude: ClaudeCli;
  #o: PlanOptions;
  #settings: () => Settings;
  #changed: () => void;
  #bin: string | null;
  #account: ClaudeAccount | null = null;
  #checking: Promise<void> | null = null;
  #limit: (AiPlanLimit & { at: number }) | null = null;
  #used: Record<string, number> | undefined;
  /** Why the last run stopped (it would have billed a key): shown, not sticky. */
  #error: string | undefined;

  constructor(o: PlanOptions, d: { settings: () => Settings; bridge: RunBridge; changed: () => void }) {
    this.#o = o;
    this.#settings = d.settings;
    this.#changed = d.changed;
    this.claude = new ClaudeCli({
      bin: () => this.#bin,
      mcp: o.mcp,
      socketPath: o.socketPath,
      root: o.root ?? fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "cmd-ai-")),
      sessions: new CliSessions(o.root ? path.join(o.root, "sessions.json") : null),
      bridge: d.bridge,
      onPlan: (e) => this.#event(e),
      env: o.env,
    });
    this.#bin = this.#find();
  }

  #find(): string | null {
    return (this.#o.find ?? (() => findClaude(this.#o.env?.() ?? process.env)))();
  }

  /** The switch. */
  on(): boolean {
    return !!this.#settings()[AI_CLI_PROVIDERS["claude-code"].enabled];
  }

  /** Whether the account was asked yet (a switched-on plan is asked at start and on first use). */
  get checked(): boolean {
    return !!this.#account || !!this.#checking;
  }

  /** Look for the CLI again and ask whom it is signed in to. */
  check(): Promise<void> {
    this.#checking ??= (async () => {
      this.#bin = this.#find();
      this.#account = this.#bin ? await this.claude.account(this.#bin) : null;
      log.info("claude plan checked", { bin: this.#bin, version: this.#account?.version, signedIn: this.#account?.signedIn, plan: this.#account?.plan });
    })().finally(() => {
      this.#checking = null;
      this.#changed();
    });
    return this.#checking;
  }

  #event(e: PlanEvent): void {
    if (e.type === "used") this.#used = { ...this.#used, ...e.used };
    else if (e.type === "limit") {
      log.warn("claude plan limited", { ...e.limit });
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
    const error = this.#error ?? a?.error ?? (a?.signedIn && !a.plan ? "Signed in with an API key, not a Claude plan." : undefined);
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
    const def = AI_CLI_PROVIDERS["claude-code"];
    const id = tier === "fast" ? def.fast : String(this.#settings()[def.model] ?? "sonnet");
    return { id, name: id.charAt(0).toUpperCase() + id.slice(1), auto: false };
  }

  /** The plan a call for `purpose` goes to: switched on and named in ai.plan.purposes, unless a provider was asked for. */
  serves(o: { purpose: string; provider?: string }): AiCliProvider | null {
    if (o.provider || !this.on()) return null;
    return planServes(String(this.#settings()["ai.plan.purposes"] ?? ""), o.purpose) ? "claude-code" : null;
  }

  /** Why a call can't go to the plan now, as the error it fails with; null when it can. */
  refusal(): PlanError | null {
    const st = this.status();
    if (st.state === "ready") return null;
    if (st.state === "limited") return new PlanError("limit", limitText(st.limit!), st.limit);
    if (st.state === "missing") return new PlanError("missing", "Claude Code isn't installed. Install it, or turn off “Use my Claude plan” in Settings → AI.");
    return new PlanError("auth", NOT_SIGNED_IN);
  }

  /** Before a call: the account known, and a plan's. */
  async signedIn(): Promise<void> {
    if (!this.#account) await this.check();
    if (!this.#account?.plan) throw new PlanError("auth", this.#account?.error ?? NOT_SIGNED_IN);
  }

  /** After a call: what it says about the plan. */
  ended(e: unknown): void {
    const error = e instanceof PlanError && e.kind === "key" ? e.message : undefined;
    if (error !== this.#error) (this.#error = error), this.#changed();
    if (e instanceof PlanError && e.kind === "missing") void this.check();
  }
}
