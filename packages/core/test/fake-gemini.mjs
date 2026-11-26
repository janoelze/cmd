#!/usr/bin/env node
// A stand-in for the `gemini` CLI (ai/cli/gemini.ts tests): answers --version, and for -p
// with -o stream-json prints the events the 0.62.0 bundle's StreamJsonFormatter does (init,
// message { role, content, delta }, tool_use, tool_result, error, result { status, stats }: read
// from the source, NOT recorded from a live run, which needed a Google sign-in and a writable
// ~/.gemini the sandbox this was written in didn't have). A tag in the prompt (stdin) picks what
// it does: [tool] calls the first tool of the run through the MCP server the workspace settings
// (<cwd>/.gemini/settings.json) name, env values with $VAR read from its own environment as
// gemini does (cmd's own `cmd mcp`, so the bridge is real), [limit] a quota error result,
// [authfail] what a gemini without a sign-in did (recorded: no stdout, stderr "Error
// authenticating: FatalAuthenticationError: Manual authorization is required …", exit 41),
// [authresult] a FatalAuthenticationError result event, [retry] a warning then an answer, [slow]
// never answers, [silent] prints nothing, [echo] answers with the prompt.
// Every run's argv, the env names it saw, its prompt, settings, policy and system prompt go to
// $FAKE_GEMINI_STATE/runs.jsonl; sessions are files there (so --resume can fail).

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const state = process.env.FAKE_GEMINI_STATE;
const out = (m) => process.stdout.write(JSON.stringify({ ...m, timestamp: "2026-11-26T12:00:00.000Z" }) + "\n");
const opt = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

if (argv[0] === "--version") {
  console.log("0.62.0");
  process.exit(0);
}

let prompt = "";
for await (const c of process.stdin) prompt += c.toString("utf8");
const settingsPath = path.join(process.cwd(), ".gemini", "settings.json");
const settings = fs.existsSync(settingsPath) ? JSON.parse(fs.readFileSync(settingsPath, "utf8")) : null;
/** A server's env block as gemini hands it on: $VAR / ${VAR} read from its own environment. */
const expand = (env) => Object.fromEntries(Object.entries(env ?? {}).map(([k, v]) => [k, String(v).replace(/\$\{?(\w+)\}?/g, (_, n) => process.env[n] ?? "")]));
const session = opt("--resume") ?? opt("--session-id") ?? "00000000-0000-4000-8000-000000000000";
if (state) {
  fs.mkdirSync(state, { recursive: true });
  const env = Object.keys(process.env).filter((k) => /^(GEMINI|GOOGLE|CLOUDSDK|NO_BROWSER|CMD_)/.test(k));
  const policyFile = opt("--admin-policy");
  fs.appendFileSync(path.join(state, "runs.jsonl"), JSON.stringify({ argv, env, prompt, settings, policy: policyFile ? fs.readFileSync(policyFile, "utf8") : null, system: process.env.GEMINI_SYSTEM_MD ? fs.readFileSync(process.env.GEMINI_SYSTEM_MD, "utf8") : null, cwd: process.cwd(), pid: process.pid, token: process.env.CMD_CALLER_TOKEN ?? null }) + "\n");
}
const tag = /\[(\w+)\]/.exec(prompt)?.[1] ?? "text";
if (tag === "authfail") {
  console.error("Error authenticating: FatalAuthenticationError: Manual authorization is required but the current session is non-interactive. Please run the Gemini CLI in an interactive terminal to log in, provide a GEMINI_API_KEY, or ensure Application Default Credentials are configured.\n    at initOauthClient (file:///x.js:1:1) {\n  exitCode: 41\n}");
  console.error("\u001b[31mManual authorization is required but the current session is non-interactive. Please run the Gemini CLI in an interactive terminal to log in, provide a GEMINI_API_KEY, or ensure Application Default Credentials are configured.\u001b[0m");
  process.exit(41);
}
if (tag === "silent") await new Promise(() => setInterval(() => {}, 1000));
if (opt("--resume") && state && !fs.existsSync(path.join(state, `session-${session}`))) {
  console.error(`Error resuming session: Invalid session identifier "${session}".`);
  process.exit(1);
}
if (state) fs.writeFileSync(path.join(state, `session-${session}`), "");

console.error("Loaded cached credentials.");
const model = opt("-m") === "flash" ? "gemini-3.5-flash" : "gemini-3.5-pro";
out({ type: "init", session_id: session, model });
out({ type: "message", role: "user", content: prompt });

const say = (text) => {
  for (const part of text.match(/.{1,8}/gs) ?? []) out({ type: "message", role: "assistant", content: part, delta: true });
};
const stats = () => ({ total_tokens: 1300, input_tokens: 1200, output_tokens: 7, cached: 1000, input: 200, duration_ms: 1234, tool_calls: 0, models: { [model]: { total_tokens: 1300, input_tokens: 1200, output_tokens: 7, cached: 1000, input: 200 } } });
const success = () => out({ type: "result", status: "success", stats: stats() });
const failure = (type, message, code) => {
  out({ type: "result", status: "error", error: { type, message }, stats: stats() });
  process.exit(code);
};

function mcp() {
  const cfg = settings.mcpServers.cmdai;
  if (process.env.CMD_CALLER_TOKEN === undefined) throw new Error("no token in the environment");
  const p = spawn(cfg.command, cfg.args, { env: { ...process.env, ...expand(cfg.env) }, stdio: ["pipe", "pipe", "inherit"] });
  const waiting = new Map();
  let buf = "";
  p.stdout.on("data", (d) => {
    buf += d.toString("utf8");
    for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
      const m = JSON.parse(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
      waiting.get(m.id)?.(m.result ?? { error: m.error });
    }
  });
  let id = 0;
  const request = (method, params = {}) => new Promise((resolve) => (waiting.set(++id, resolve), p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n")));
  return { request, end: () => p.stdin.end() };
}

switch (tag) {
  case "slow":
    say("Thinking");
    setInterval(() => {}, 1000);
    await new Promise(() => {});
    break;
  case "limit":
    out({ type: "error", severity: "error", message: "You have exhausted your capacity on this model. Your quota will reset after 3h45m12s. RESOURCE_EXHAUSTED" });
    failure("Error", "You have exhausted your capacity on this model. Your quota will reset after 3h45m12s.", 1);
    break;
  case "authresult":
    failure("FatalAuthenticationError", "Failed to login. Message: Please sign in again.", 41);
    break;
  case "retry":
    out({ type: "error", severity: "warning", message: "Attempt 1 failed with status 429. Retrying with backoff..." });
    say("Back again.");
    success();
    break;
  case "tool": {
    const server = mcp();
    await server.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fake-gemini", version: "1" } });
    const { tools } = await server.request("tools/list");
    const t = tools[0];
    say("Adding. ");
    out({ type: "tool_use", tool_name: `mcp_cmdai_${t.name}`, tool_id: "call-1", parameters: { a: 2, b: 3 } });
    const r = await server.request("tools/call", { name: t.name, arguments: { a: 2, b: 3 } });
    server.end();
    out({ type: "tool_result", tool_id: "call-1", status: r.isError ? "error" : "success", output: r.content.map((c) => c.text ?? "").join("") });
    say(`tools: ${tools.map((x) => x.name).join(",")}; ${t.name} said ${r.content.map((c) => c.text ?? `[${c.type}]`).join(" ")}${r.isError ? " (error)" : ""}`);
    success();
    break;
  }
  case "json": {
    const bad = prompt.includes("[json] bad") && !prompt.includes("didn't fit");
    say(bad ? 'Here you go: {"nam": 1}' : '{"name": "Login loop"}');
    success();
    break;
  }
  case "echo":
    say(prompt);
    success();
    break;
  default:
    say("Hello from the plan.");
    success();
}
