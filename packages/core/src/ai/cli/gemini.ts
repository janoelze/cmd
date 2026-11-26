// The Gemini CLI as an AI provider (docs/65): cmd's model calls run in the person's own,
// Google-signed-in `gemini`, in the shapes backends.ts has, as claude.ts does for Claude.
//
// - Which subscription: always the default home (~/.gemini), the "Sign in with Google" account.
//   The child's environment loses GEMINI_*, GOOGLE_API_KEY, the Vertex switches and
//   GOOGLE_CLOUD_*/GOOGLE_APPLICATION_CREDENTIALS, and the settings file in cmd's folder (see
//   below) sets security.auth.selectedType and enforcedType to "oauth-personal": the CLI either
//   uses the cached Google sign-in or refuses (exit 41), whatever auth type the person's own
//   settings select (Jan's: "gemini-api-key") or key a .env holds. Its stream doesn't say how it
//   signed in, so before every run cmd reads the account list the CLI keeps (google_accounts.json:
//   the active email, nothing secret) and stops when nobody is signed in. cmd never reads
//   oauth_creds.json. NO_BROWSER=true is set: a signed-out gemini otherwise asks "Opening
//   authentication page in your browser? [Y/n]" on stdin and takes the prompt for the answer.
// - Where the person's settings stay out: a system settings file (GEMINI_CLI_SYSTEM_SETTINGS_PATH)
//   would win over theirs, but gemini refuses one unless its folder is owned by root. The
//   workspace layer beats the user layer too, so cmd's own folder (<root>/gemini, trusted with
//   --skip-trust) holds .gemini/settings.json: auth as above, hooks, skills and the person's
//   context files off, only cmd's MCP server allowed (named cmdai, so the person's own `cmd`
//   entry can't merge into it) and the built-in tools excluded; a policy file (--admin-policy)
//   denies every tool but that server's, and -e none-such loads no extension. Nothing is written
//   to ~/.gemini/settings.json. A second folder (<root>/gemini-once) has the same without the server.
// - Tools: a run's ToolSpecs reach the model through the run-scoped bridge (bridge.ts): gemini
//   starts `cmd mcp` as the settings file says, and the run's token reaches it through gemini's own
//   environment ($CMD_CALLER_TOKEN in the server's env block; gemini drops variables named like
//   tokens from what it passes on unless the server's env names them), so no file holds it.
// - History: `--session-id <uuid>` the first time, `--resume <uuid>` after (sessions.ts); only
//   the newest message is sent.
// - Limits: errors that read like quota ("RESOURCE_EXHAUSTED", "exhausted your capacity",
//   "retry after 3h2m") become the plan's state through onPlan. No windows are reported.
//
// Event shapes (read from the 0.62.0 bundle's StreamJsonFormatter): init { session_id, model },
// message { role: "user" | "assistant", content, delta: true }, tool_use { tool_name, tool_id,
// parameters }, tool_result { tool_id, status, output, error }, error { severity, message },
// result { status: "success" | "error", error?: { type, message }, stats: { total_tokens,
// input_tokens, output_tokens, cached, input, duration_ms, tool_calls, models } }. Recorded
// 2026-11-26 (0.62.0, a scratch GEMINI_CLI_HOME with no sign-in, since ~/.gemini wasn't writable):
// no stdout at all, stderr "Error authenticating: FatalAuthenticationError: Manual authorization
// is required but the current session is non-interactive. …", exit 41. Answering runs' events
// are from the source, not a recording.

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AI_CLI_PROVIDERS, type AiPlanLimit } from "@cmd/protocol";
import { logger, PANE_ENV } from "@cmd/protocol/node";
import type { AgentResult, AgentRun, CompleteRequest, CompleteResult, ObjectRequest, Usage } from "../backends.ts";
import { addUsage, ensureCwd, execText, findBinary, limitText, misfit, parseJson, PlanError, runFiles, runJsonl, schemaPrompt, TOOL_TIMEOUT_MS, type CliAccount, type CliOptions } from "./common.ts";
import { promptOf } from "./stream.ts";

const log = logger("ai");

export const PROVIDER = "gemini-cli";
const TITLE = AI_CLI_PROVIDERS[PROVIDER].title;
const PLAN = AI_CLI_PROVIDERS[PROVIDER].plan;
/** The server's name in Gemini's settings: not `cmd`, which the person's own settings may use. */
const SERVER = "cmdai";
/** A first line of output takes longer than this: it's waiting for a sign-in nobody can see. */
const SILENT_MS = 90_000;

// ── the environment ──────────────────────────────────────

/** Variables that pick another home, a key, Vertex or another project. */
const FOREIGN = /^(GEMINI_|GOOGLE_API_KEY$|GOOGLE_GENAI_|GOOGLE_CLOUD_|GOOGLE_APPLICATION_CREDENTIALS$|CLOUDSDK_)/;

/** The environment the CLI runs in: the core's, without anything that points it away from the sign-in in ~/.gemini, nor a pane's context. */
export function geminiEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined && !FOREIGN.test(k) && !PANE_ENV.includes(k) && k !== "CMD_CALLER_TOKEN") env[k] = v;
  return env;
}

export const findGemini = (env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string | null => findBinary("gemini", env, home);

/** The account the CLI says it is signed in to (google_accounts.json: { active, old }), null when nobody. Never its credentials. */
export function readActiveAccount(home: string): string | null {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(home, ".gemini", "google_accounts.json"), "utf8")) as { active?: unknown };
    return typeof j.active === "string" && j.active ? j.active : null;
  } catch {
    return null;
  }
}

// ── limits ───────────────────────────────────────────────

/** ms from "after 3h45m12s", "after 60s", "in 12.5s", else undefined. */
export function parseRetryDelay(text: string): number | undefined {
  const m = /(?:reset|retry)(?:s)?\s+(?:after|in)\s+(?:(\d+)\s*h)?\s*(?:(\d+)\s*m(?!s))?\s*(?:(\d+(?:\.\d+)?)\s*s)?/i.exec(text);
  if (!m || (!m[1] && !m[2] && !m[3])) return undefined;
  return Math.ceil(((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0)) * 1000);
}

/** A quota or rate limit in Gemini's words, else null. */
export function geminiLimit(text: string, now = Date.now()): AiPlanLimit | null {
  if (!/RESOURCE_EXHAUSTED|quota|exhausted your capacity|capacity exceeded|MODEL_CAPACITY|rate.?limit|too many requests|\b429\b/i.test(text)) return null;
  const delay = parseRetryDelay(text);
  const window = /per ?day|daily/i.test(text) ? "daily" : undefined;
  return { ...(window ? { window } : {}), ...(delay ? { resetsAt: now + delay } : {}), message: text.trim().split("\n")[0]!.slice(0, 200) };
}

const AUTH = /FatalAuthenticationError|manual authorization is required|not (?:logged|signed) in|please (?:sign|log) in|unauthenticated|invalid_grant|authentication (?:failed|required|error)|\b401\b/i;
const NO_SESSION = /(?:session|chat)[^\n]*(?:not found|invalid|no longer)|invalid session|no (?:previous )?sessions? found|error resuming/i;

/** What a failed run's text means: a limit, a signed-out CLI, a lost session, or just a failure. */
export function geminiFailure(text: string, type?: string, now = Date.now(), code?: number | null): PlanError {
  const limit = geminiLimit(text, now);
  if (limit) return new PlanError("limit", limitText(limit, PLAN), limit);
  if (NO_SESSION.test(text)) return new PlanError("resume", text.split("\n")[0]!);
  if (type === "FatalAuthenticationError" || code === 41 || AUTH.test(text)) return new PlanError("auth", `${TITLE} isn't signed in with Google. Run “gemini” in a terminal and sign in.`);
  return new PlanError("failed", `${TITLE} stopped: ${text.split("\n")[0]!.slice(0, 300)}`);
}

// ── cmd's settings and policy for a run ──────────────────

/** Built-in tools, excluded from discovery (gemini warns that tools.exclude is deprecated; the policy denies every non-cmd tool as well, for those a newer version adds). */
export const BUILTIN_TOOLS = ["run_shell_command", "read_file", "read_many_files", "write_file", "replace", "glob", "grep_search", "search_file_content", "list_directory", "web_fetch", "google_web_search", "ask_user", "write_todos", "save_memory", "activate_skill", "get_internal_docs", "enter_plan_mode", "exit_plan_mode", "list_mcp_resources", "read_mcp_resource", "tracker_create_task", "tracker_update_task", "tracker_get_task", "tracker_list_tasks", "tracker_add_dependency", "tracker_visualize", "update_topic"];

/** The workspace settings file in cmd's folder (workspace settings override the person's own). No secrets: the run's token comes from gemini's environment. */
export function workspaceSettings(server: { command: string; args: string[] } | null): string {
  return JSON.stringify(
    {
      security: { auth: { selectedType: "oauth-personal", enforcedType: "oauth-personal" } },
      mcpServers: server ? { [SERVER]: { command: server.command, args: server.args, env: { CMD_CALLER_TOKEN: "$CMD_CALLER_TOKEN", CMD_SOCKET: "$CMD_SOCKET" }, timeout: TOOL_TIMEOUT_MS, trust: true } } : {},
      mcp: { allowed: [SERVER] },
      tools: { exclude: BUILTIN_TOOLS },
      hooksConfig: { enabled: false },
      skills: { enabled: false },
      context: { fileName: ["CMD_AI_NO_CONTEXT.md"] },
      general: { enableAutoUpdate: false, enableAutoUpdateNotification: false },
    },
    null,
    2,
  );
}

/** Policy (admin tier, given with --admin-policy): cmd's tools run, everything else is denied. */
export const POLICY = `[[rule]]
mcpName = "${SERVER}"
toolName = "*"
decision = "allow"
priority = 900

[[rule]]
toolName = "*"
decision = "deny"
priority = 100
`;

// ── runs ─────────────────────────────────────────────────

interface Outcome {
  sessionId: string | null;
  model: string | null;
  steps: { text: string }[];
  /** The last message was the model's and a tool call hasn't followed it: more text belongs to the same step. */
  open: boolean;
  usage: Usage;
  error: { type?: string; message: string } | null;
}

interface Spawn {
  args: string[];
  cwd: string;
  prompt: string;
  env: Record<string, string>;
  signal?: AbortSignal;
  onText?: (delta: string) => void;
  onStep?: () => void;
  onInit?: (sessionId: string) => void;
}

export class GeminiCli {
  #o: CliOptions;
  #busy = new Map<string, Promise<unknown>>();

  constructor(o: CliOptions) {
    this.#o = o;
  }

  /** The folder the CLI runs in, with cmd's settings in its .gemini: one for runs with tools, one without. */
  cwd(tools = false): string {
    return path.join(this.#o.root, tools ? "gemini" : "gemini-once");
  }

  /** The folder with its settings written (when they differ from what's there) and the mark that keeps sessions out of transcript search. */
  #workspace(tools: boolean): string {
    const cwd = this.cwd(tools);
    ensureCwd(cwd, "Gemini CLI");
    const mcp = tools ? this.#o.mcp() : null;
    if (tools && !mcp) throw new PlanError("failed", `cmd's tools aren't available to ${TITLE} here.`);
    const text = workspaceSettings(mcp);
    const file = path.join(cwd, ".gemini", "settings.json");
    try {
      if (fs.readFileSync(file, "utf8") === text) return cwd;
    } catch {
      // not there yet
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return cwd;
  }

  get #home(): string {
    return this.#o.home ?? os.homedir();
  }

  #env(): NodeJS.ProcessEnv {
    return geminiEnv(this.#o.env?.() ?? process.env);
  }

  /** The Google account the CLI is signed in to, from the account list it keeps. */
  async account(bin: string): Promise<CliAccount> {
    const cwd = this.#workspace(false);
    const version = await execText(bin, ["--version"], { env: this.#env(), cwd }).then((r) => /\d+\.\d+\.\d+/.exec(r.out)?.[0], () => undefined);
    const email = readActiveAccount(this.#home);
    return email ? { version, signedIn: true, plan: true, email } : { version, signedIn: false, plan: false, error: "Not signed in with Google." };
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
        log.info(`gemini session ${known.id.slice(0, 8)} is gone, starting a new one`);
        this.#o.sessions.delete(r.session!);
        return await this.#agentOnce(model, r, bridged?.token ?? null, null);
      }
    } finally {
      bridged?.close();
    }
  }

  async #agentOnce(model: string, r: AgentRun & { effort?: string }, token: string | null, resume: string | null): Promise<AgentResult> {
    const id = resume ?? (r.session ? randomUUID() : null);
    const session = resume ? ["--resume", resume] : id ? ["--session-id", id] : [];
    const out = await this.#run(model, r.system || " ", promptOf(r.messages, !!resume), token, session, { signal: r.signal, onText: r.onText, onStep: r.onStep, onInit: (sid) => r.session && this.#o.sessions.set(r.session, { id: sid, provider: PROVIDER, started: true, at: Date.now() }) });
    if (r.session && out.sessionId) this.#o.sessions.set(r.session, { id: out.sessionId, provider: PROVIDER, started: true, at: Date.now() });
    return { messages: out.steps.filter((s) => s.text.trim()).map((s) => ({ role: "assistant" as const, content: s.text })), usage: out.usage, model: out.model ?? model };
  }

  // ── one-shot calls ─────────────────────────────────────

  async #once(model: string, r: CompleteRequest & { effort?: string }, prompt: string): Promise<{ text: string; usage: Usage; model: string }> {
    const out = await this.#run(model, r.system || "Answer the request.", prompt, null, [], { signal: r.signal });
    return { text: out.steps.at(-1)?.text ?? "", usage: out.usage, model: out.model ?? model };
  }

  async completeText(model: string, r: CompleteRequest & { effort?: string }): Promise<CompleteResult<string>> {
    const { text, usage, model: m } = await this.#once(model, r, r.prompt);
    return { value: text, usage, model: m };
  }

  async completeObject<T>(model: string, r: ObjectRequest<T> & { effort?: string }): Promise<CompleteResult<T>> {
    let usage: Usage | null = null;
    let problem = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const prompt = schemaPrompt(attempt ? `${r.prompt}\n\nYour last answer didn't fit the schema (${problem}).` : r.prompt, r.schema);
      const { text, usage: u, model: m } = await this.#once(model, r, prompt);
      usage = usage ? addUsage(usage, u) : u;
      const value = parseJson(text);
      problem = misfit(r.schema, value) ?? "";
      if (!problem) {
        r.onPartial?.(value as Partial<T>);
        return { value: value as T, usage, model: m };
      }
      log.warn(`gemini's answer didn't fit the schema: ${problem}`);
    }
    throw new PlanError("failed", `${TITLE}'s answer didn't have the expected shape (${problem}).`);
  }

  // ── the process ────────────────────────────────────────

  /** One run: its files (cmd's prompt, settings and policy), checked sign-in, the process. */
  async #run(model: string, system: string, prompt: string, token: string | null, session: string[], s: Pick<Spawn, "signal" | "onText" | "onStep" | "onInit">): Promise<Outcome> {
    const bin = this.#o.bin();
    if (!bin) throw new PlanError("missing", `${TITLE} isn't installed. Install it, then run “gemini” and sign in.`);
    // Its stream doesn't say how it signed in: nobody signed in means it would wait for a browser.
    if (!readActiveAccount(this.#home)) {
      const message = `${TITLE} isn't signed in with Google. Run “gemini” in a terminal and sign in.`;
      this.#o.onPlan({ type: "auth", message });
      throw new PlanError("auth", message);
    }
    const cwd = this.#workspace(!!token);
    const files = runFiles(this.#o.root);
    try {
      const args = ["-p", " ", "-o", "stream-json", "-m", model, "--skip-trust", "-e", "cmd-ai-none", "--approval-mode", "default", "--admin-policy", files.write("policy.toml", POLICY), "--allowed-mcp-server-names", SERVER, ...session];
      const env: Record<string, string> = { GEMINI_SYSTEM_MD: files.write("system.md", system), GEMINI_CLI_TRUST_WORKSPACE: "true", NO_BROWSER: "true" };
      if (token) {
        env.CMD_CALLER_TOKEN = token;
        if (this.#o.socketPath) env.CMD_SOCKET = this.#o.socketPath;
      }
      return await this.#spawn(bin, { args, cwd, prompt, signal: s.signal, onText: s.onText, onStep: s.onStep, onInit: s.onInit, env });
    } finally {
      files.remove();
    }
  }

  #spawn(bin: string, s: Spawn): Promise<Outcome> {
    const out: Outcome = { sessionId: null, model: null, steps: [], open: false, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, error: null };
    return runJsonl<Outcome>({
      bin,
      args: s.args,
      cwd: s.cwd,
      env: { ...this.#env(), ...s.env },
      input: s.prompt,
      signal: s.signal,
      silentMs: this.#o.silentMs ?? SILENT_MS,
      silentError: () => {
        const message = `${TITLE} didn't start. It may be waiting for a Google sign-in: run “gemini” in a terminal.`;
        this.#o.onPlan({ type: "auth", message });
        return new PlanError("auth", message);
      },
      missing: () => new PlanError("missing", `${TITLE} isn't at ${bin} any more.`),
      handle: (m, ctl) => {
        switch (m.type) {
          case "init":
            out.sessionId = typeof m.session_id === "string" ? m.session_id : null;
            out.model = typeof m.model === "string" ? m.model : null;
            if (out.sessionId) s.onInit?.(out.sessionId);
            return;
          case "message": {
            if (m.role !== "assistant" || typeof m.content !== "string") return;
            if (!out.open) {
              out.steps.push({ text: "" });
              out.open = true;
              s.onStep?.();
            }
            out.steps[out.steps.length - 1]!.text += m.content;
            if (m.content) s.onText?.(m.content);
            return;
          }
          case "tool_use":
            out.open = false;
            return;
          case "error": {
            const text = String(m.message ?? "");
            out.error = { message: text };
            // Retries and notices are warnings; a quota that won't lift or a lost sign-in ends the run.
            if (m.severity === "error" && (geminiLimit(text) || AUTH.test(text))) {
              const e = geminiFailure(text);
              if (e.kind === "limit") this.#o.onPlan({ type: "limit", limit: e.limit! });
              ctl.fail(e);
            } else log.warn(`gemini: ${text.slice(0, 200)}`);
            return;
          }
          case "result": {
            const st = m.stats as { input_tokens?: number; output_tokens?: number; cached?: number; input?: number } | undefined;
            const cached = st?.cached ?? 0;
            out.usage = { input: st?.input ?? Math.max(0, (st?.input_tokens ?? 0) - cached), output: st?.output_tokens ?? 0, cacheRead: cached, cacheWrite: 0 };
            if (m.status === "success") return ctl.finish();
            const err = m.error as { type?: string; message?: string } | undefined;
            const e = geminiFailure(err?.message || out.error?.message || "the run failed", err?.type);
            if (e.kind === "limit") this.#o.onPlan({ type: "limit", limit: e.limit! });
            else if (e.kind === "auth") this.#o.onPlan({ type: "auth", message: e.message });
            return ctl.fail(e);
          }
        }
      },
      ended: (code, stderr) => {
        const said = out.error?.message || stderr.trim().split("\n").filter(Boolean).at(-1) || "";
        const e = geminiFailure(said, undefined, Date.now(), code);
        if (e.kind === "limit") this.#o.onPlan({ type: "limit", limit: e.limit! });
        else if (e.kind === "auth") this.#o.onPlan({ type: "auth", message: e.message });
        if (e.kind !== "failed") return e;
        return new PlanError("failed", `${TITLE} stopped without an answer${code ? ` (exit ${code})` : ""}${said ? `: ${said.slice(0, 300)}` : "."}`);
      },
      result: () => out,
    });
  }
}
