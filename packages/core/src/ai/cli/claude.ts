// The Claude plan as an AI provider (docs/65, "Proposal: agent CLIs as AI providers"): cmd's
// model calls run in the person's own, signed-in `claude`, in the shapes backends.ts has, so
// features don't know which backend they got.
//
// - Which subscription: always the default home (~/.claude). The child's environment loses
//   CLAUDE_CONFIG_DIR, every ANTHROPIC_* (keys, tokens, base URLs) and the Bedrock/Vertex/Foundry
//   switches, and every run's system/init must say apiKeySource "none": anything else stops the
//   run, never a key quietly billed. cmd never reads a credential, never passes --bare.
// - Where: a folder cmd owns (<state>/ai/claude, empty), --setting-sources project (none of the
//   person's hooks or CLAUDE.md), no built-in tools, only cmd's MCP server, no subagents.
// - Tools: a run's ToolSpecs reach the model through the run-scoped bridge (bridge.ts): the CLI
//   starts `cmd mcp` with the run's token, whose calls come back to the run's `exec`.
// - History: a feature's conversation (AgentRun.session) maps to a CLI session (sessions.ts):
//   --session-id the first time, --resume after, and only the newest message is sent.
// - Limits: rate_limit_event, system/api_retry and the "limit reached" texts (stream.ts) become
//   the plan's state through onPlan; a reached limit stops the run.

import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { AI_CLI_PROVIDERS } from "@cmd/protocol";
import { logger, PANE_ENV } from "@cmd/protocol/node";
import type { AgentResult, AgentRun, CompleteRequest, CompleteResult, ObjectRequest, Usage } from "../backends.ts";
import { addUsage, ensureCwd, execText, findBinary, limitText, misfit, parseJson, PLAN_MARK, PlanError, runFiles, SERVER, TOOL_TIMEOUT_MS, type CliAccount, type CliOptions, type PlanEvent } from "./common.ts";
import { limitInText, promptOf, readRateLimit, usageOfResult, type RateLimitInfo, type ResultUsage } from "./stream.ts";

const log = logger("ai");

export const PROVIDER = "claude-code";
const TITLE = AI_CLI_PROVIDERS[PROVIDER].title;
const PLAN = AI_CLI_PROVIDERS[PROVIDER].plan;

// Shared with the other CLI backends (common.ts), kept importable from here.
export { limitText, misfit, PLAN_MARK, PlanError };
export type { PlanEvent };

// ── the environment ──────────────────────────────────────

/** Variables that pick another home, another account, a key or another provider. */
const FOREIGN = /^(ANTHROPIC_|CLAUDE_|CLAUDECODE$|AWS_BEARER_TOKEN_BEDROCK$|ANTHROPIC$)/;

/** The environment the CLI runs in: the core's, without anything that points it away from the plan in ~/.claude, nor a pane's context. */
export function planEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined && !FOREIGN.test(k) && !PANE_ENV.includes(k) && k !== "CMD_CALLER_TOKEN") env[k] = v;
  env.MCP_TOOL_TIMEOUT = String(TOOL_TIMEOUT_MS);
  return env;
}

// ── finding it ───────────────────────────────────────────

/** Where `claude` may be: $PATH (a GUI app's is short), then where its installers put it. */
export const findClaude = (env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string | null => findBinary("claude", env, home, [path.join(home, ".claude/local")]);

export type ClaudeAccount = CliAccount;

const run = (bin: string, args: string[], o: { env: NodeJS.ProcessEnv; cwd: string }) =>
  execText(bin, args, o).then(({ out, err }) => {
    if (!out) throw new Error(err.trim());
    return out;
  });

/** Its version and whom it's signed in to (`claude auth status`); never its credentials. */
export async function claudeAccount(bin: string, o: { env: NodeJS.ProcessEnv; cwd: string }): Promise<ClaudeAccount> {
  const version = await run(bin, ["--version"], o).then((s) => /\d+\.\d+\.\d+/.exec(s)?.[0], () => undefined);
  try {
    const st = JSON.parse(await run(bin, ["auth", "status", "--json"], o)) as { loggedIn?: boolean; authMethod?: string; email?: string; subscriptionType?: string; planTier?: string };
    const plan = !!st.loggedIn && st.authMethod === "claude.ai";
    return { version, signedIn: !!st.loggedIn, plan, email: st.email, planName: planName(st.subscriptionType, st.planTier) };
  } catch (e) {
    return { version, signedIn: false, plan: false, error: (e as Error).message.split("\n")[0] };
  }
}

const planName = (type?: string, tier?: string): string | undefined => {
  if (!type) return undefined;
  const name = type.charAt(0).toUpperCase() + type.slice(1);
  const x = tier && /_(\d+x)$/.exec(tier)?.[1];
  return x ? `${name} ${x}` : name;
};

// ── runs ─────────────────────────────────────────────────

export type ClaudeCliOptions = CliOptions;

interface Spawn {
  args: string[];
  /** What goes to stdin: one stream-json user message (kept open until the result), or the prompt as text. */
  input: { message: string } | { text: string };
  signal?: AbortSignal;
  /** The run has tools: cmd's server must be connected. */
  tools: boolean;
  onText?: (delta: string) => void;
  onStep?: () => void;
  onInit?: (sessionId: string) => void;
}

interface ResultMessage {
  subtype?: string;
  is_error?: boolean;
  result?: string;
  errors?: string[];
  usage?: ResultUsage;
  total_cost_usd?: number;
  structured_output?: unknown;
  session_id?: string;
}

interface Outcome {
  sessionId: string | null;
  model: string | null;
  /** Each assistant message's text, in order. */
  steps: { id: string; text: string }[];
  result: ResultMessage;
}

const abortError = (signal: AbortSignal) => (signal.reason instanceof Error ? signal.reason : new Error("stopped"));

/** A model a call asked for, as the CLI takes it: haiku has no effort setting. */
const effortArgs = (model: string, effort: string | undefined) => (effort && !/haiku/i.test(model) ? ["--effort", effort === "minimal" ? "low" : effort] : []);

export class ClaudeCli {
  #o: ClaudeCliOptions;
  /** Per conversation, the run in progress: the next waits (one CLI per session at a time). */
  #busy = new Map<string, Promise<unknown>>();

  constructor(o: ClaudeCliOptions) {
    this.#o = o;
  }

  /** The folder the CLI runs in: empty but for the mark that keeps its sessions out of transcript search. */
  get cwd(): string {
    return path.join(this.#o.root, "claude");
  }

  #ensureCwd(): void {
    ensureCwd(this.cwd, "Claude Code");
  }

  #env(): NodeJS.ProcessEnv {
    return planEnv(this.#o.env?.() ?? process.env);
  }

  /** Whom the CLI is signed in to. */
  account(bin: string): Promise<ClaudeAccount> {
    this.#ensureCwd();
    return claudeAccount(bin, { env: this.#env(), cwd: this.cwd });
  }

  #files() {
    return runFiles(this.#o.root);
  }

  /** What every run gets: the model, cmd's prompt instead of Claude Code's, no built-in tools, none of the person's settings, hooks or servers. */
  #common(model: string, systemFile: string, effort?: string): string[] {
    return ["--model", model, "--system-prompt-file", systemFile, "--tools", "", "--strict-mcp-config", "--disallowedTools", "Agent", "--setting-sources", "project", "--permission-prompts", "none", "--disable-slash-commands", ...effortArgs(model, effort)];
  }

  // ── agent runs ─────────────────────────────────────────

  /** A conversation with tools (backends.ts runAgent's shape), on the plan. */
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
        // The CLI lost the session (deleted, another machine): start again with the whole conversation.
        if (!(known?.started && e instanceof PlanError && e.kind === "resume")) throw e;
        log.info(`claude session ${known.id.slice(0, 8)} is gone, starting a new one`);
        this.#o.sessions.delete(r.session!);
        return await this.#agentOnce(model, r, bridged?.token ?? null, null);
      }
    } finally {
      bridged?.close();
    }
  }

  async #agentOnce(model: string, r: AgentRun & { effort?: string }, token: string | null, resume: string | null): Promise<AgentResult> {
    const files = this.#files();
    try {
      const id = resume ?? (r.session ? randomUUID() : null);
      const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", ...this.#common(model, files.write("system.md", r.system || " "), r.effort)];
      // maxSteps tool turns, plus the answer.
      args.push("--max-turns", String(r.maxSteps + 1));
      if (resume) args.push("--resume", resume);
      else if (id) args.push("--session-id", id);
      else args.push("--no-session-persistence");
      if (token) args.push("--mcp-config", files.write("mcp.json", this.#mcpConfig(token)), "--allowedTools", r.tools.map((t) => `mcp__${SERVER}__${t.name}`).join(","));
      const message = JSON.stringify({ type: "user", message: { role: "user", content: promptOf(r.messages, !!resume) } });
      const out = await this.#spawn({
        args,
        input: { message },
        signal: r.signal,
        tools: !!token,
        onText: r.onText,
        onStep: r.onStep,
        // The CLI has the session from here on: a failure later still resumes it.
        onInit: (sid) => r.session && this.#o.sessions.set(r.session, { id: sid, provider: PROVIDER, started: true, at: Date.now() }),
      });
      this.#check(out, true);
      if (r.session && out.sessionId) this.#o.sessions.set(r.session, { id: out.sessionId, provider: PROVIDER, started: true, at: Date.now() });
      return {
        messages: out.steps.filter((s) => s.text.trim()).map((s) => ({ role: "assistant" as const, content: s.text })),
        usage: usageOfResult(out.result.usage, out.result.total_cost_usd),
        model: out.model ?? model,
      };
    } finally {
      files.remove();
    }
  }

  #mcpConfig(token: string): string {
    const server = this.#o.mcp();
    if (!server) throw new PlanError("failed", "cmd's tools aren't available to Claude Code here.");
    const env: Record<string, string> = { CMD_CALLER_TOKEN: token };
    if (this.#o.socketPath) env.CMD_SOCKET = this.#o.socketPath;
    return JSON.stringify({ mcpServers: { [SERVER]: { type: "stdio", command: server.command, args: server.args, env } } });
  }

  // ── one-shot calls ─────────────────────────────────────

  async #once(model: string, r: CompleteRequest & { effort?: string }, schema?: Record<string, unknown>): Promise<{ out: Outcome; usage: Usage }> {
    const files = this.#files();
    try {
      const args = ["-p", "--output-format", "stream-json", "--verbose", ...this.#common(model, files.write("system.md", r.system || "Answer the request."), r.effort), "--no-session-persistence"];
      if (schema) args.push("--json-schema", JSON.stringify(schema));
      const out = await this.#spawn({ args, input: { text: r.prompt }, signal: r.signal, tools: false });
      this.#check(out, false);
      return { out, usage: usageOfResult(out.result.usage, out.result.total_cost_usd) };
    } finally {
      files.remove();
    }
  }

  /** One answer as text. */
  async completeText(model: string, r: CompleteRequest & { effort?: string }): Promise<CompleteResult<string>> {
    const { out, usage } = await this.#once(model, r);
    return { value: out.result.result ?? out.steps.map((s) => s.text).join(""), usage, model: out.model ?? model };
  }

  /** One answer as an object matching `schema`: the CLI's structured output, else its text parsed; asked again once if it doesn't fit. */
  async completeObject<T>(model: string, r: ObjectRequest<T> & { effort?: string }): Promise<CompleteResult<T>> {
    let usage: Usage | null = null;
    let problem = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const prompt = attempt ? `${r.prompt}\n\nYour last answer didn't fit the schema (${problem}). Answer again with only the JSON object.` : r.prompt;
      const { out, usage: u } = await this.#once(model, { ...r, prompt }, r.schema);
      usage = usage ? addUsage(usage, u) : u;
      const value = out.result.structured_output ?? parseJson(out.result.result ?? "");
      problem = misfit(r.schema, value) ?? "";
      if (!problem) {
        r.onPartial?.(value as Partial<T>);
        return { value: value as T, usage, model: out.model ?? model };
      }
      log.warn(`claude's answer didn't fit the schema: ${problem}`);
    }
    throw new PlanError("failed", `${TITLE}'s answer didn't have the expected shape (${problem}).`);
  }

  // ── the process ────────────────────────────────────────

  /** A finished run's result: an error result is a limit, a lost session or a failure; out of turns keeps what was said. */
  #check(out: Outcome, agent: boolean): void {
    const r = out.result;
    if (!r.is_error && r.subtype === "success") return;
    if (agent && r.subtype === "error_max_turns") return log.info("claude ran out of turns");
    const text = r.result || r.errors?.join("\n") || r.subtype || "no answer";
    const limit = limitInText(text);
    if (limit) {
      this.#o.onPlan({ type: "limit", limit });
      throw new PlanError("limit", limitText(limit, PLAN), limit);
    }
    if (/no conversation found/i.test(text)) throw new PlanError("resume", text);
    throw new PlanError("failed", `${TITLE} stopped: ${text.split("\n")[0]}`);
  }

  #spawn(s: Spawn): Promise<Outcome> {
    const bin = this.#o.bin();
    if (!bin) return Promise.reject(new PlanError("missing", `${TITLE} isn't installed. Install it, then sign in with “claude login”.`));
    this.#ensureCwd();
    return new Promise<Outcome>((resolve, reject) => {
      const child = spawn(bin, s.args, { cwd: this.cwd, env: this.#env(), stdio: ["pipe", "pipe", "pipe"] });
      const out: Outcome = { sessionId: null, model: null, steps: [], result: {} };
      let got = false;
      let settled = false;
      let stderr = "";
      let buf = "";
      const kill = () => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        child.kill("SIGTERM");
        setTimeout(() => child.exitCode === null && child.signalCode === null && child.kill("SIGKILL"), 3000).unref();
      };
      const fail = (e: Error) => {
        if (settled) return;
        settled = true;
        kill();
        reject(e);
      };
      const onAbort = () => fail(abortError(s.signal!));
      if (s.signal?.aborted) return onAbort();
      s.signal?.addEventListener("abort", onAbort, { once: true });

      const handle = (m: Record<string, unknown>) => {
        // A subagent's messages (none: no Agent tool) never count as the run's.
        if (m.parent_tool_use_id) return;
        switch (m.type) {
          case "system":
            if (m.subtype === "init") {
              out.sessionId = typeof m.session_id === "string" ? m.session_id : null;
              out.model = typeof m.model === "string" ? m.model : null;
              if (m.apiKeySource !== "none") {
                log.warn(`claude would use ${String(m.apiKeySource)}, not the plan: stopped`);
                return fail(new PlanError("key", `${TITLE} would bill an API key (${String(m.apiKeySource)}) instead of your Claude plan, so cmd stopped it. Sign in with “claude login” and remove the key from Claude Code's settings.`));
              }
              if (s.tools) {
                const server = (m.mcp_servers as { name: string; status: string }[] | undefined)?.find((x) => x.name === SERVER);
                if (server?.status !== "connected") return fail(new PlanError("failed", `cmd's tools didn't start for ${TITLE} (${server?.status ?? "missing"}).`));
              }
              if (out.sessionId) s.onInit?.(out.sessionId);
            } else if (m.subtype === "api_retry") {
              const error = String(m.error ?? "");
              log.warn(`claude retries: ${error}`, { attempt: m.attempt, status: m.error_status });
              if (error === "authentication_failed") {
                const message = `${TITLE} isn't signed in. Run “claude login” in a terminal.`;
                this.#o.onPlan({ type: "auth", message });
                fail(new PlanError("auth", message));
              } else if (error === "billing_error") fail(new PlanError("billing", `Your Claude plan can't be used right now (billing). Check it at claude.ai.`));
            }
            return;
          case "rate_limit_event": {
            const info = m.rate_limit_info as RateLimitInfo | undefined;
            const r = readRateLimit(info);
            if (Object.keys(r.used).length) this.#o.onPlan({ type: "used", used: r.used });
            if (r.limit) {
              log.warn("claude plan limit reached", { info });
              this.#o.onPlan({ type: "limit", limit: r.limit });
              fail(new PlanError("limit", limitText(r.limit, PLAN), r.limit));
            }
            return;
          }
          case "stream_event": {
            const e = m.event as { type?: string; delta?: { type?: string; text?: string } } | undefined;
            if (e?.type === "message_start") s.onStep?.();
            else if (e?.type === "content_block_delta" && e.delta?.type === "text_delta" && e.delta.text) s.onText?.(e.delta.text);
            return;
          }
          case "assistant": {
            const msg = m.message as { id?: string; content?: { type: string; text?: string }[] } | undefined;
            const id = msg?.id ?? `m${out.steps.length}`;
            const text = (msg?.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
            const step = out.steps.find((x) => x.id === id);
            if (step) step.text += text;
            else out.steps.push({ id, text });
            if (m.error === "rate_limit" || m.error === "billing_error") {
              const limit = limitInText(text);
              if (limit) {
                this.#o.onPlan({ type: "limit", limit });
                fail(new PlanError("limit", limitText(limit, PLAN), limit));
              }
            }
            return;
          }
          case "result":
            got = true;
            out.result = m as ResultMessage;
            // The answer is in: no more input, so the CLI ends.
            child.stdin.end();
            return;
        }
      };

      child.on("error", (e: NodeJS.ErrnoException) => fail(e.code === "ENOENT" ? new PlanError("missing", `${TITLE} isn't at ${bin} any more.`) : e));
      child.stderr.on("data", (d: Buffer) => (stderr = (stderr + d.toString("utf8")).slice(-4000)));
      child.stdout.on("data", (d: Buffer) => {
        buf += d.toString("utf8");
        for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          let m: Record<string, unknown>;
          try {
            m = JSON.parse(line) as Record<string, unknown>;
          } catch {
            continue;
          }
          handle(m);
        }
      });
      child.on("close", (code) => {
        s.signal?.removeEventListener("abort", onAbort);
        if (settled) return;
        if (got) {
          settled = true;
          return resolve(out);
        }
        const said = stderr.trim().split("\n").filter(Boolean).at(-1) ?? "";
        if (/no conversation found/i.test(stderr)) return fail(new PlanError("resume", said));
        const limit = limitInText(stderr);
        if (limit) {
          this.#o.onPlan({ type: "limit", limit });
          return fail(new PlanError("limit", limitText(limit, PLAN), limit));
        }
        fail(new PlanError("failed", `${TITLE} stopped without an answer${code ? ` (exit ${code})` : ""}${said ? `: ${said}` : "."}`));
      });
      child.stdin.on("error", () => {}); // it ended before reading everything: close says why
      if ("message" in s.input) child.stdin.write(s.input.message + "\n");
      else child.stdin.end(s.input.text);
    });
  }
}
