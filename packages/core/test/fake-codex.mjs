#!/usr/bin/env node
// A stand-in for the `codex` CLI (ai/cli/codex.ts tests): answers --version and `login status`,
// and for `exec [resume <id>] --json … -` prints the JSONL events codex 0.144.5 does (ThreadEvent:
// thread.started, turn.started, item.completed { agent_message | mcp_tool_call }, turn.completed
// { usage }, turn.failed, error; the names are the ones in the binary, the item shapes follow
// codex-rs's exec_events.rs: NOT recorded from a live run, which the sandbox this was written in
// couldn't make). A tag in the prompt picks what it does: [tool] calls the first tool of the run
// through the MCP server its -c mcp_servers.cmd.* overrides name (cmd's own `cmd mcp`, started with
// the env_vars it forwards, so the bridge is real), [limit] a usage-limit turn.failed, [retry]
// [auth401] the recorded turn.failed of a codex without a sign-in, [retry] a non-fatal error event then an answer, [slow] never answers, [echo] answers with the prompt,
// [json] answers a JSON object. $FAKE_CODEX_AUTH = apikey | none changes `login status`.
// Every run's argv, the env names it saw and its prompt go to $FAKE_CODEX_STATE/runs.jsonl;
// threads are files there (so resume can fail).

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const state = process.env.FAKE_CODEX_STATE;
const out = (m) => process.stdout.write(JSON.stringify(m) + "\n");

if (argv[0] === "--version") {
  console.log("codex-cli 0.144.5");
  process.exit(0);
}
if (argv[0] === "login" && argv[1] === "status") {
  console.error("WARNING: proceeding, even though we could not create PATH aliases: Operation not permitted (os error 1)");
  const mode = process.env.FAKE_CODEX_AUTH ?? "chatgpt";
  if (mode === "none") {
    console.error("Not logged in");
    process.exit(1);
  }
  console.log(mode === "apikey" ? "Logged in using an API key - sk-proj-***abcde" : "Logged in using ChatGPT");
  process.exit(0);
}
if (argv[0] !== "exec") process.exit(2);

/** `-c key=value` overrides, by key (the value as written, TOML). */
const overrides = {};
for (let i = 0; i < argv.length; i++) if (argv[i] === "-c") {
  const kv = argv[++i];
  const eq = kv.indexOf("=");
  overrides[kv.slice(0, eq)] = kv.slice(eq + 1);
}
const resume = argv[1] === "resume" ? argv.at(-2) : undefined; // …<id> -

let prompt = "";
for await (const c of process.stdin) prompt += c.toString("utf8");
const thread = resume ?? "019a0000-0000-7000-8000-000000000001";
if (state) {
  fs.mkdirSync(state, { recursive: true });
  const env = Object.keys(process.env).filter((k) => /^(CODEX|OPENAI|CMD_)/.test(k));
  const instructions = overrides.model_instructions_file ? fs.readFileSync(JSON.parse(overrides.model_instructions_file), "utf8") : null;
  fs.appendFileSync(path.join(state, "runs.jsonl"), JSON.stringify({ argv, env, prompt, instructions, cwd: process.cwd(), pid: process.pid, token: process.env.CMD_CALLER_TOKEN ?? null }) + "\n");
}
if (resume && state && !fs.existsSync(path.join(state, `thread-${resume}`))) {
  console.error(`Error: no saved session found with ID ${resume}`);
  process.exit(1);
}
if (state && !argv.includes("--ephemeral")) fs.writeFileSync(path.join(state, `thread-${thread}`), "");

const tag = /\[(\w+)\]/.exec(prompt)?.[1] ?? "text";
out({ type: "thread.started", thread_id: thread });
out({ type: "turn.started" });

let n = 0;
const say = (text) => out({ type: "item.completed", item: { id: `item_${n++}`, type: "agent_message", text } });
const done = () => out({ type: "turn.completed", usage: { input_tokens: 1200, cached_input_tokens: 1000, output_tokens: 7 } });

function mcp() {
  const cmd = JSON.parse(overrides["mcp_servers.cmd.command"]);
  const args = JSON.parse(overrides["mcp_servers.cmd.args"]);
  const forward = JSON.parse(overrides["mcp_servers.cmd.env_vars"]);
  const env = {};
  for (const k of forward) if (process.env[k]) env[k] = process.env[k];
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "inherit"] });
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
    setInterval(() => {}, 1000); // until killed
    await new Promise(() => {});
    break;
  case "limit":
    out({ type: "error", message: "You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/codex/settings/usage to purchase more credits or try again at 3:42 PM." });
    out({ type: "turn.failed", error: { message: "You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/codex/settings/usage to purchase more credits or try again at 3:42 PM." } });
    process.exit(1);
    break;
  case "auth401": {
    // As recorded from a codex without a sign-in (2026-11-26, codex 0.144.5).
    const why = "unexpected status 401 Unauthorized: Missing bearer or basic authentication in header, url: https://api.openai.com/v1/responses";
    for (let i = 2; i <= 5; i++) out({ type: "error", message: `Reconnecting... ${i}/5 (${why}, cf-ray: a605eb4fddeaac01-TXL)` });
    out({ type: "item.completed", item: { id: "item_0", type: "error", message: "Falling back from WebSockets to HTTPS transport." } });
    out({ type: "error", message: why });
    out({ type: "turn.failed", error: { message: why } });
    process.exit(1);
    break;
  }
  case "retry":
    out({ type: "error", message: "Reconnecting... 1/5" });
    say("Back again.");
    done();
    break;
  case "tool": {
    const server = mcp();
    await server.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fake-codex", version: "1" } });
    const { tools } = await server.request("tools/list");
    const t = tools[0];
    const call = { id: `item_${n++}`, type: "mcp_tool_call", server: "cmd", tool: t.name, arguments: { a: 2, b: 3 }, result: null, error: null, status: "in_progress" };
    out({ type: "item.started", item: call });
    const r = await server.request("tools/call", { name: t.name, arguments: { a: 2, b: 3 } });
    server.end();
    out({ type: "item.completed", item: { ...call, result: { content: r.content }, status: "completed" } });
    say(`tools: ${tools.map((x) => x.name).join(",")}; ${t.name} said ${r.content.map((c) => c.text ?? `[${c.type}]`).join(" ")}${r.isError ? " (error)" : ""}`);
    done();
    break;
  }
  case "json": {
    const bad = prompt.includes("[json] bad") && !prompt.includes("didn't fit");
    say(bad ? 'Here you go: {"nam": 1}' : '{"name": "Login loop"}');
    done();
    break;
  }
  case "echo":
    say(prompt);
    done();
    break;
  default:
    say("Hello from the plan.");
    done();
}
