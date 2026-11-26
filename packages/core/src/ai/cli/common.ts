// What the CLI backends share (docs/65): the error a plan's call fails with, what a run tells the
// plan, the options every backend takes, finding a binary, one run's private files, and the
// process runner for the line-delimited JSON the CLIs print (Codex's `exec --json`, Gemini's
// `-o stream-json`). Claude's own run loop (claude.ts) keeps stdin open and is its own.

import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AiPlanLimit } from "@cmd/protocol";
import type { Usage } from "../backends.ts";
import type { RunBridge } from "./bridge.ts";
import type { CliSessions } from "./sessions.ts";

/** The file in cmd's folder for a CLI that marks it: sessions there are cmd's AI's, not the person's (search/builtin.ts). */
export const PLAN_MARK = ".cmd-ai";

/** Why a plan's call failed, for the service: a limit marks the plan limited, auth signs it out. */
export class PlanError extends Error {
  readonly kind: "limit" | "auth" | "key" | "billing" | "missing" | "resume" | "failed";
  readonly limit?: AiPlanLimit;
  constructor(kind: PlanError["kind"], message: string, limit?: AiPlanLimit) {
    super(message);
    this.kind = kind;
    this.limit = limit;
  }
}

/** What a run learned about the plan. */
export type PlanEvent = { type: "limit"; limit: AiPlanLimit } | { type: "used"; used: Record<string, number> } | { type: "auth"; message: string };

/** Whom a CLI is signed in to, as its own status says. */
export interface CliAccount {
  version?: string;
  signedIn: boolean;
  /** Signed in to a plan (claude.ai, ChatGPT, Google), not an API key. */
  plan: boolean;
  email?: string;
  planName?: string;
  error?: string;
}

export interface CliOptions {
  /** The binary (found by the service); null: not installed. */
  bin: () => string | null;
  /** cmd's MCP server as a command (the core's own `cmd mcp`); null: runs get no tools. */
  mcp: () => { command: string; args: string[] } | null;
  /** The core's socket, for `cmd mcp` to call back on. */
  socketPath: string | null;
  /** cmd's folder for the CLIs: <root>/<cli> is its cwd (kept empty), <root>/runs the per-run files. */
  root: string;
  sessions: CliSessions;
  bridge: RunBridge;
  onPlan: (e: PlanEvent) => void;
  /** The environment it starts from (default: the core's). */
  env?: () => NodeJS.ProcessEnv;
  /** The person's home (tests: another). */
  home?: string;
  /** How long a CLI may print nothing at all before it counts as waiting for a sign-in (Gemini; tests: shorter). */
  silentMs?: number;
}

/** A tool call may wait for the person's approval in cmd (tools/runner.ts waits 15 min). */
export const TOOL_TIMEOUT_MS = 15 * 60_000;
/** cmd's MCP server's name: its tools reach the model as mcp__cmd__<name>. */
export const SERVER = "cmd";

// ── finding a binary ─────────────────────────────────────

/** Where a CLI may be: $PATH (a GUI app's is short), then where its installers put it. */
export function findBinary(name: string, env: NodeJS.ProcessEnv, home: string, extra: string[] = []): string | null {
  const dirs = [...(env.PATH ?? "").split(path.delimiter), ...extra, path.join(home, ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin", path.join(home, ".npm-global/bin"), path.join(home, ".bun/bin")];
  for (const d of dirs) {
    if (!d) continue;
    const f = path.join(d, name);
    try {
      fs.accessSync(f, fs.constants.X_OK);
      if (fs.statSync(f).isFile()) return f;
    } catch {
      // not here
    }
  }
  return null;
}

/** A CLI's output (stdout and stderr, whatever its exit): for status commands that say their answer either way. */
export const execText = (bin: string, args: string[], o: { env: NodeJS.ProcessEnv; cwd: string }, timeout = 15_000) =>
  new Promise<{ out: string; err: string; ok: boolean }>((resolve, reject) =>
    execFile(bin, args, { ...o, timeout, encoding: "utf8" }, (e, out, err) => {
      if (e && !out && !err) return reject(e);
      resolve({ out, err, ok: !e });
    }),
  );

// ── a run's files ────────────────────────────────────────

/** Files for one run (the system prompt, the MCP config), 0600 in a folder of its own, removed when it ends. */
export function runFiles(root: string): { dir: string; write: (name: string, text: string) => string; remove: () => void } {
  const dir = path.join(root, "runs", randomUUID());
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return {
    dir,
    write: (name, text) => {
      const f = path.join(dir, name);
      fs.writeFileSync(f, text, { mode: 0o600 });
      return f;
    },
    remove: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

/** The folder a CLI runs in: empty but for the mark that keeps its sessions out of transcript search. */
export function ensureCwd(cwd: string, what: string): void {
  const mark = path.join(cwd, PLAN_MARK);
  if (fs.existsSync(mark)) return;
  fs.mkdirSync(cwd, { recursive: true });
  fs.writeFileSync(mark, `cmd's AI runs ${what} here (docs/65). Its sessions aren't yours: transcript search leaves them out.\n`);
}

// ── the process ──────────────────────────────────────────

const abortError = (signal: AbortSignal) => (signal.reason instanceof Error ? signal.reason : new Error("stopped"));

export interface JsonlRun<T> {
  bin: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** The prompt, written to stdin, which then closes. */
  input: string;
  signal?: AbortSignal;
  /** The CLI isn't there (ENOENT). */
  missing: () => PlanError;
  /** Stop with an error when nothing has been printed after this long (a CLI waiting for a sign-in nobody sees). */
  silentMs?: number;
  silentError?: () => PlanError;
  /** One line of its output. `finish` says the answer is in; `fail` stops the run. */
  handle: (m: Record<string, unknown>, ctl: { fail: (e: Error) => void; finish: () => void }) => void;
  /** The process ended without `finish`: why, from its exit code and what it printed to stderr. */
  ended: (code: number | null, stderr: string) => Error;
  /** What the run came to, once `finish` was called and the process ended. */
  result: () => T;
}

/** Run a CLI that prints JSON lines: one prompt in, lines out, killed on abort. */
export function runJsonl<T>(r: JsonlRun<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const child = spawn(r.bin, r.args, { cwd: r.cwd, env: r.env, stdio: ["pipe", "pipe", "pipe"] });
    let finished = false;
    let settled = false;
    let stderr = "";
    let buf = "";
    let quiet: NodeJS.Timeout | undefined;
    const kill = () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill("SIGTERM");
      setTimeout(() => child.exitCode === null && child.signalCode === null && child.kill("SIGKILL"), 3000).unref();
    };
    const fail = (e: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(quiet);
      kill();
      reject(e);
    };
    const onAbort = () => fail(abortError(r.signal!));
    if (r.signal?.aborted) return onAbort();
    r.signal?.addEventListener("abort", onAbort, { once: true });
    if (r.silentMs) quiet = setTimeout(() => fail((r.silentError ?? (() => new PlanError("failed", "No answer.")))()), r.silentMs);
    const ctl = {
      fail,
      finish: () => {
        finished = true;
        clearTimeout(quiet);
      },
    };

    child.on("error", (e: NodeJS.ErrnoException) => fail(e.code === "ENOENT" ? r.missing() : e));
    child.stderr.on("data", (d: Buffer) => (stderr = (stderr + d.toString("utf8")).slice(-4000)));
    child.stdout.on("data", (d: Buffer) => {
      clearTimeout(quiet);
      buf += d.toString("utf8");
      for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line || settled) continue;
        let m: Record<string, unknown>;
        try {
          m = JSON.parse(line) as Record<string, unknown>;
        } catch {
          continue;
        }
        r.handle(m, ctl);
      }
    });
    child.on("close", (code) => {
      clearTimeout(quiet);
      r.signal?.removeEventListener("abort", onAbort);
      if (settled) return;
      settled = true;
      if (finished) return resolve(r.result());
      reject(r.ended(code, stderr));
    });
    child.stdin.on("error", () => {}); // it ended before reading everything: close says why
    child.stdin.end(r.input);
  });
}

// ── values ───────────────────────────────────────────────

export const addUsage = (a: Usage, b: Usage): Usage => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
  ...(a.estimateUSD !== undefined || b.estimateUSD !== undefined ? { estimateUSD: (a.estimateUSD ?? 0) + (b.estimateUSD ?? 0) } : {}),
});

/** JSON in a model's text: the whole of it, or the first {…} in it (a fenced block, a sentence around it). */
export function parseJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a < 0 || b <= a) return undefined;
    try {
      return JSON.parse(t.slice(a, b + 1));
    } catch {
      return undefined;
    }
  }
}

const typeOf = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v === "number" ? (Number.isInteger(v) ? "integer" : "number") : typeof v);

/** Why `value` doesn't fit `schema` at its top level (an object with its required properties of their types), else null. */
export function misfit(schema: Record<string, unknown>, value: unknown): string | null {
  if (value === undefined) return "no JSON";
  if (schema.type === "object" && typeOf(value) !== "object") return "not an object";
  if (typeOf(value) !== "object") return null;
  const v = value as Record<string, unknown>;
  for (const k of (schema.required as string[] | undefined) ?? []) if (!(k in v)) return `no "${k}"`;
  const props = (schema.properties ?? {}) as Record<string, { type?: string | string[] }>;
  for (const [k, p] of Object.entries(props)) {
    if (!(k in v) || !p?.type) continue;
    const want = Array.isArray(p.type) ? p.type : [p.type];
    const got = typeOf(v[k]);
    if (!want.includes(got) && !(got === "integer" && want.includes("number"))) return `"${k}" is ${got}, not ${want.join(" or ")}`;
  }
  return null;
}

/** For CLIs without a structured-output switch (the schema goes into the prompt; the answer is parsed and checked after). */
export const schemaPrompt = (prompt: string, schema: Record<string, unknown>) => `${prompt}\n\nAnswer with only a JSON object, no code fence and no other text, that matches this JSON schema:\n${JSON.stringify(schema)}`;

/** A reached limit as people read it: "Your ChatGPT plan hit its session limit; it resets 18:00." */
export function limitText(l: AiPlanLimit, plan = "Claude plan"): string {
  const what = l.window === "five_hour" ? "session limit" : l.window?.startsWith("seven_day") ? "weekly limit" : "limit";
  const at = l.resetsAt ? new Date(l.resetsAt) : null;
  const when = at ? (at.toDateString() === new Date().toDateString() ? at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : at.toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })) : null;
  return `Your ${plan} hit its ${what}${when ? `; it resets ${when}` : ""}.`;
}
