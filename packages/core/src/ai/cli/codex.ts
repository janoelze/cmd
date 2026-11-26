// The ChatGPT plan as an AI provider (docs/65): cmd's model calls run in the person's own,
// signed-in `codex`, in the shapes backends.ts has, as claude.ts does for Claude.
//
// - Which subscription: always the default home (~/.codex). The child's environment loses
//   CODEX_HOME, CODEX_API_KEY and every OPENAI_* (keys, base URL), and before every run
//   `codex login status` must say "Logged in using ChatGPT": an API-key sign-in stops the run,
//   never a key quietly billed. `exec --json` doesn't say how it signed in, so the check is made
//   on the status command, just before the run. cmd never reads ~/.codex/auth.json.
// - How: `codex exec --json` per run (resume <thread id> for a conversation); not `app-server`,
//   which is experimental. --ignore-user-config keeps the person's config.toml (MCP servers,
//   profiles, hooks settings) out and keeps the sign-in; hooks, plugins, apps, the shell and
//   web search are switched off, the sandbox is read-only and nothing asks for approval.
// - Tools: a run's ToolSpecs reach the model through the run-scoped bridge (bridge.ts): codex
//   starts `cmd mcp` (-c mcp_servers.cmd…) and takes the run's token from its own environment
//   (env_vars), so nothing secret is on a command line.
// - History: the thread id from `thread.started` is the CLI session (sessions.ts); later runs
//   `exec resume` it and send only the newest message.
// - Limits: the "You've hit your usage limit … try again at …" texts (error and turn.failed
//   events) become the plan's state through onPlan; a reached limit stops the run.
//
// Event shapes (ThreadEvent in codex-rs, strings confirmed in codex 0.144.5): thread.started
// { thread_id }, turn.started, item.started|updated|completed { item: { id, type: "agent_message"
// { text } | "mcp_tool_call" { server, tool, arguments, status } | "reasoning" | "command_execution"
// … } }, turn.completed { usage: { input_tokens, cached_input_tokens, output_tokens } },
// turn.failed { error: { message } }, error { message }. Recorded 2026-11-26 from a run in an empty
// CODEX_HOME (no sign-in), which is all a sandbox without write access to ~/.codex could run:
// thread.started, turn.started, then error { message: "Reconnecting... 2/5 (unexpected status 401
// Unauthorized: Missing bearer or basic authentication in header, url: …)" } x5, item.completed
// { item: { id: "item_0", type: "error", message: "Falling back from WebSockets to HTTPS …" } }, the
// same five retries over HTTPS, error { message }, turn.failed { error: { message } }, exit 1.
// An answering run's agent_message and mcp_tool_call items are from codex-rs's source, not a recording.

import os from "node:os";
import path from "node:path";
import { AI_CLI_PROVIDERS, type AiPlanLimit } from "@cmd/protocol";
import { logger, PANE_ENV } from "@cmd/protocol/node";
import type { AgentResult, AgentRun, CompleteRequest, CompleteResult, ObjectRequest, Usage } from "../backends.ts";
import { addUsage, ensureCwd, execText, findBinary, limitText, misfit, parseJson, PlanError, runFiles, runJsonl, schemaPrompt, SERVER, TOOL_TIMEOUT_MS, type CliAccount, type CliOptions } from "./common.ts";
import { promptOf } from "./stream.ts";

const log = logger("ai");

export const PROVIDER = "codex";
const TITLE = AI_CLI_PROVIDERS[PROVIDER].title;
const PLAN = AI_CLI_PROVIDERS[PROVIDER].plan;
const LOGIN = AI_CLI_PROVIDERS[PROVIDER].login;

// ── the environment ──────────────────────────────────────

/** Variables that pick another home, a key or another endpoint. */
const FOREIGN = /^(CODEX_HOME$|CODEX_API_KEY$|OPENAI_)/;

/** The environment the CLI runs in: the core's, without anything that points it away from the sign-in in ~/.codex, nor a pane's context. */
export function codexEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined && !FOREIGN.test(k) && !PANE_ENV.includes(k) && k !== "CMD_CALLER_TOKEN") env[k] = v;
  return env;
}

/** Where `codex` may be (a Homebrew cask links it into /opt/homebrew/bin). */
export const findCodex = (env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string | null => findBinary("codex", env, home, [path.join(home, ".codex/bin"), "/Applications/Codex.app/Contents/Resources"]);

/** What `codex login status` says: "Logged in using ChatGPT", "Logged in using an API key - sk-…", "Not logged in". */
export function readLoginStatus(text: string): { signedIn: boolean; plan: boolean } {
  const chatgpt = /logged in using chatgpt/i.test(text);
  const signedIn = chatgpt || /logged in using/i.test(text);
  return { signedIn, plan: chatgpt };
}

/** Its version and whether it's signed in to ChatGPT (`codex login status`); never its credentials. Codex doesn't say whose account. */
export async function codexAccount(bin: string, o: { env: NodeJS.ProcessEnv; cwd: string }): Promise<CliAccount> {
  const version = await execText(bin, ["--version"], o).then((r) => /\d+\.\d+\.\d+/.exec(r.out)?.[0], () => undefined);
  try {
    const r = await execText(bin, ["login", "status"], o);
    const st = readLoginStatus(`${r.out}\n${r.err}`);
    return { version, ...st, ...(st.signedIn ? {} : { error: "Not signed in." }) };
  } catch (e) {
    return { version, signedIn: false, plan: false, error: (e as Error).message.split("\n")[0] };
  }
}

// ── limits ───────────────────────────────────────────────

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** When "… try again at 3:42 PM." / "… at Nov 28th, 2026 3:42 PM." says the limit lifts (local time), else undefined. */
export function parseTryAgainAt(text: string, now = Date.now()): number | undefined {
  const m = /try again (?:at|after)\s+(?:(?<mon>[a-z]{3})[a-z]*\s+(?<day>\d{1,2})(?:st|nd|rd|th)?,?\s+(?:(?<year>\d{4}),?\s+)?)?(?<h>\d{1,2})(?::(?<min>\d{2}))?\s*(?<ap>am|pm)/i.exec(text);
  if (!m?.groups) return undefined;
  const g = m.groups;
  let h = Number(g.h) % 12;
  if (g.ap!.toLowerCase() === "pm") h += 12;
  const d = new Date(now);
  d.setHours(h, Number(g.min ?? 0), 0, 0);
  if (g.mon) {
    const month = MONTHS.indexOf(g.mon.toLowerCase());
    if (month < 0) return undefined;
    d.setMonth(month, Number(g.day));
    if (g.year) d.setFullYear(Number(g.year));
    else if (d.getTime() <= now) d.setFullYear(d.getFullYear() + 1);
  } else if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** A usage limit in Codex's words ("You've hit your usage limit. … or try again at …"), else null. */
export function codexLimit(text: string, now = Date.now()): AiPlanLimit | null {
  if (!/(?:hit|reached) your (?:\w+ )?usage limit|usage_limit_exceeded|usage limit has been reached/i.test(text)) return null;
  const window = /weekly/i.test(text) ? "seven_day" : /5[ -]?hour|session/i.test(text) ? "five_hour" : undefined;
  const resetsAt = parseTryAgainAt(text, now);
  return { ...(window ? { window } : {}), ...(resetsAt ? { resetsAt } : {}), message: text.trim().split("\n")[0]!.slice(0, 200) };
}

const AUTH = /not logged in|log in again|sign in again|unauthorized|\b401\b|token (?:is )?(?:expired|invalid)|refresh token/i;
const NO_SESSION = /no (?:saved )?(?:session|conversation|rollout|thread)[^\n]*found|session[^\n]*not found|could not find[^\n]*session/i;

/** What a failed run's text means: a limit, a signed-out CLI, a lost session, or just a failure. */
export function codexFailure(text: string, now = Date.now()): PlanError {
  const limit = codexLimit(text, now);
  if (limit) return new PlanError("limit", limitText(limit, PLAN), limit);
  if (NO_SESSION.test(text)) return new PlanError("resume", text.split("\n")[0]!);
  if (AUTH.test(text)) return new PlanError("auth", `${TITLE} isn't signed in. Run “${LOGIN}” in a terminal.`);
  return new PlanError("failed", `${TITLE} stopped: ${text.split("\n")[0]!.slice(0, 300)}`);
}

// ── runs ─────────────────────────────────────────────────

/** Features that give the model more than cmd's tools, or run the person's own extensions. Switched off for every run. */
export const OFF_FEATURES = ["shell_tool", "apps", "browser_use", "browser_use_external", "computer_use", "image_generation", "multi_agent", "hooks", "plugins", "in_app_browser", "tool_suggest", "goals", "memories"];

/** A TOML string. */
const toml = (s: string) => JSON.stringify(s);

interface Outcome {
  threadId: string | null;
  /** Each agent message's text, in order. */
  steps: { id: string; text: string }[];
  usage: Usage;
  failed: string | null;
}

interface Spawn {
  args: string[];
  prompt: string;
  signal?: AbortSignal;
  /** Added to the environment (the run's token). */
  extraEnv?: Record<string, string>;
  onText?: (delta: string) => void;
  onStep?: () => void;
  onInit?: (threadId: string) => void;
}

/** A model's effort as codex takes it. */
const effortArgs = (effort: string | undefined) => (effort ? ["-c", `model_reasoning_effort=${toml(effort === "minimal" ? "low" : effort)}`] : []);

export class CodexCli {
  #o: CliOptions;
  #busy = new Map<string, Promise<unknown>>();

  constructor(o: CliOptions) {
    this.#o = o;
  }

  /** The folder the CLI runs in: empty but for the mark that keeps its sessions out of transcript search. */
  get cwd(): string {
    return path.join(this.#o.root, "codex");
  }

  #env(): NodeJS.ProcessEnv {
    return codexEnv(this.#o.env?.() ?? process.env);
  }

  /** Whether the CLI is signed in to ChatGPT. */
  account(bin: string): Promise<CliAccount> {
    ensureCwd(this.cwd, "Codex");
    return codexAccount(bin, { env: this.#env(), cwd: this.cwd });
  }

  /** What every run gets: the model, cmd's prompt, a read-only sandbox, nothing asking for approval, no shell, none of the person's config, rules, hooks or plugins. */
  #common(model: string, systemFile: string, effort?: string): string[] {
    return [
      "--json",
      "--ignore-user-config",
      "--ignore-rules",
      "--skip-git-repo-check",
      "-m",
      model,
      "-c",
      `sandbox_mode="read-only"`,
      "-c",
      `approval_policy="never"`,
      "-c",
      `model_instructions_file=${toml(systemFile)}`,
      "-c",
      `web_search="disabled"`,
      ...OFF_FEATURES.flatMap((f) => ["--disable", f]),
      ...effortArgs(effort),
    ];
  }

  /** cmd's MCP server for a run, as -c overrides; the token and socket come from codex's own environment (env_vars). */
  #mcpArgs(): string[] {
    const server = this.#o.mcp();
    if (!server) throw new PlanError("failed", `cmd's tools aren't available to ${TITLE} here.`);
    const key = `mcp_servers.${SERVER}`;
    return ["-c", `${key}.command=${toml(server.command)}`, "-c", `${key}.args=${JSON.stringify(server.args)}`, "-c", `${key}.env_vars=["CMD_CALLER_TOKEN","CMD_SOCKET"]`, "-c", `${key}.tool_timeout_sec=${TOOL_TIMEOUT_MS / 1000}`];
  }

  // ── agent runs ─────────────────────────────────────────

  async agent(model: string, r: AgentRun & { effort?: string }): Promise<AgentResult> {
    if (!r.session) return this.#agent(model, r);
    const key = r.session;
    const before = this.#busy.get(key) ?? Promise.resolve();
    const run = before.then(() => this.#agent(model, r));
    const settled = run.then(() => undefined, () => undefined);
    this.#busy.set(key, settled);
    void settled.then(() => this.#busy.get(key) === settled && this.#busy.delete(key));
    return run;
  }

  async #agent(model: string, r: AgentRun & { effort?: string }): Promise<AgentResult> {
    const bridged = r.tools.length ? this.#o.bridge.open({ tools: r.tools, exec: r.exec }) : null;
    try {
      const known = r.session ? this.#o.sessions.get(r.session, PROVIDER) : null;
      try {
        return await this.#agentOnce(model, r, bridged?.token ?? null, known?.started ? known.id : null);
      } catch (e) {
        if (!(known?.started && e instanceof PlanError && e.kind === "resume")) throw e;
        log.info(`codex thread ${known.id.slice(0, 8)} is gone, starting a new one`);
        this.#o.sessions.delete(r.session!);
        return await this.#agentOnce(model, r, bridged?.token ?? null, null);
      }
    } finally {
      bridged?.close();
    }
  }

  async #agentOnce(model: string, r: AgentRun & { effort?: string }, token: string | null, resume: string | null): Promise<AgentResult> {
    const files = runFiles(this.#o.root);
    try {
      const common = this.#common(model, files.write("system.md", r.system || " "), r.effort);
      const mcp = token ? this.#mcpArgs() : [];
      // A conversation is kept (the thread is saved in ~/.codex); a call without one leaves nothing behind.
      const args = resume ? ["exec", "resume", ...common, ...mcp, resume, "-"] : ["exec", ...common, ...(r.session ? [] : ["--ephemeral"]), ...mcp, "-"];
      const out = await this.#spawn({
        args,
        prompt: promptOf(r.messages, !!resume),
        signal: r.signal,
        extraEnv: token ? { CMD_CALLER_TOKEN: token, ...(this.#o.socketPath ? { CMD_SOCKET: this.#o.socketPath } : {}) } : undefined,
        onText: r.onText,
        onStep: r.onStep,
        onInit: (id) => r.session && this.#o.sessions.set(r.session, { id, provider: PROVIDER, started: true, at: Date.now() }),
      });
      if (r.session && out.threadId) this.#o.sessions.set(r.session, { id: out.threadId, provider: PROVIDER, started: true, at: Date.now() });
      return { messages: out.steps.filter((s) => s.text.trim()).map((s) => ({ role: "assistant" as const, content: s.text })), usage: out.usage, model };
    } finally {
      files.remove();
    }
  }

  // ── one-shot calls ─────────────────────────────────────

  async #once(model: string, r: CompleteRequest & { effort?: string }, prompt: string): Promise<{ text: string; usage: Usage }> {
    const files = runFiles(this.#o.root);
    try {
      const args = ["exec", ...this.#common(model, files.write("system.md", r.system || "Answer the request."), r.effort), "--ephemeral", "-"];
      const out = await this.#spawn({ args, prompt, signal: r.signal });
      return { text: out.steps.at(-1)?.text ?? "", usage: out.usage };
    } finally {
      files.remove();
    }
  }

  async completeText(model: string, r: CompleteRequest & { effort?: string }): Promise<CompleteResult<string>> {
    const { text, usage } = await this.#once(model, r, r.prompt);
    return { value: text, usage, model };
  }

  /** One answer as an object matching `schema`: asked for in the prompt, parsed and checked here; asked again once if it doesn't fit. */
  async completeObject<T>(model: string, r: ObjectRequest<T> & { effort?: string }): Promise<CompleteResult<T>> {
    let usage: Usage | null = null;
    let problem = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const prompt = schemaPrompt(attempt ? `${r.prompt}\n\nYour last answer didn't fit the schema (${problem}).` : r.prompt, r.schema);
      const { text, usage: u } = await this.#once(model, r, prompt);
      usage = usage ? addUsage(usage, u) : u;
      const value = parseJson(text);
      problem = misfit(r.schema, value) ?? "";
      if (!problem) {
        r.onPartial?.(value as Partial<T>);
        return { value: value as T, usage, model };
      }
      log.warn(`codex's answer didn't fit the schema: ${problem}`);
    }
    throw new PlanError("failed", `${TITLE}'s answer didn't have the expected shape (${problem}).`);
  }

  // ── the process ────────────────────────────────────────

  /** The sign-in must be ChatGPT's, checked on the status command just before the run (the run's own output doesn't say). */
  async #verify(bin: string): Promise<void> {
    const a = await codexAccount(bin, { env: this.#env(), cwd: this.cwd });
    if (a.plan) return;
    if (a.signedIn) {
      log.warn("codex is signed in with an API key, not the plan: stopped");
      throw new PlanError("key", `${TITLE} is signed in with an API key, so it would bill that instead of your ${PLAN}. cmd stopped it. Run “${LOGIN}” and choose ChatGPT.`);
    }
    const message = `${TITLE} isn't signed in. Run “${LOGIN}” in a terminal.`;
    this.#o.onPlan({ type: "auth", message });
    throw new PlanError("auth", message);
  }

  async #spawn(s: Spawn): Promise<Outcome> {
    const bin = this.#o.bin();
    if (!bin) throw new PlanError("missing", `${TITLE} isn't installed. Install it, then sign in with “${LOGIN}”.`);
    ensureCwd(this.cwd, "Codex");
    await this.#verify(bin);
    const out: Outcome = { threadId: null, steps: [], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, failed: null };
    let refused = 0;
    return runJsonl<Outcome>({
      bin,
      args: s.args,
      cwd: this.cwd,
      env: { ...this.#env(), ...s.extraEnv },
      input: s.prompt,
      signal: s.signal,
      missing: () => new PlanError("missing", `${TITLE} isn't at ${bin} any more.`),
      handle: (m, ctl) => {
        const stop = (text: string) => {
          const e = codexFailure(text);
          if (e.kind === "limit") this.#o.onPlan({ type: "limit", limit: e.limit! });
          else if (e.kind === "auth") this.#o.onPlan({ type: "auth", message: e.message });
          ctl.fail(e);
        };
        switch (m.type) {
          case "thread.started":
            if (typeof m.thread_id === "string") {
              out.threadId = m.thread_id;
              s.onInit?.(m.thread_id);
            }
            return;
          case "item.completed": {
            const item = m.item as { id?: string; type?: string; text?: string } | undefined;
            if (item?.type === "agent_message" && typeof item.text === "string") {
              out.steps.push({ id: item.id ?? `m${out.steps.length}`, text: item.text });
              s.onStep?.();
              if (item.text) s.onText?.(item.text);
            }
            return;
          }
          case "turn.completed": {
            const u = m.usage as { input_tokens?: number; cached_input_tokens?: number; output_tokens?: number } | undefined;
            const cached = u?.cached_input_tokens ?? 0;
            out.usage = { input: Math.max(0, (u?.input_tokens ?? 0) - cached), output: u?.output_tokens ?? 0, cacheRead: cached, cacheWrite: 0 };
            ctl.finish();
            return;
          }
          case "turn.failed":
            return stop(messageOf(m.error) || "the turn failed");
          case "error": {
            // Retries ("Reconnecting... 2/5 (unexpected status 401 Unauthorized …)") are errors too, and not the end (the
            // turn.failed that follows is): a limit stops here, a sign-in that keeps failing after the third retry.
            const text = messageOf(m);
            out.failed = text;
            if (AUTH.test(text)) refused++;
            if (codexLimit(text) || refused >= 3) stop(text);
            else log.warn(`codex: ${text.slice(0, 200)}`);
            return;
          }
        }
      },
      ended: (code, stderr) => {
        const said = out.failed || stderr.trim().split("\n").filter(Boolean).at(-1) || "";
        const e = codexFailure(said);
        if (e.kind === "limit") this.#o.onPlan({ type: "limit", limit: e.limit! });
        else if (e.kind === "auth") this.#o.onPlan({ type: "auth", message: e.message });
        if (e.kind !== "failed") return e;
        return new PlanError("failed", `${TITLE} stopped without an answer${code ? ` (exit ${code})` : ""}${said ? `: ${said.slice(0, 300)}` : "."}`);
      },
      result: () => out,
    });
  }
}

/** An error event's message: the text, or the message inside a JSON error body. */
function messageOf(e: unknown): string {
  const raw = typeof e === "string" ? e : String((e as { message?: unknown } | null)?.message ?? "");
  try {
    const j = JSON.parse(raw) as { error?: { message?: string }; message?: string };
    return j.error?.message ?? j.message ?? raw;
  } catch {
    return raw;
  }
}
