#!/usr/bin/env node
// A stand-in for Claude Code's `claude` (ai/cli/claude.ts tests): answers --version and
// `auth status`, and for -p emits stream-json shaped like Claude Code 2.1.332's (recorded
// 2026-11-26). What it does is picked by a tag in the prompt: [tool] calls the first tool of
// the run through the MCP server its --mcp-config names (cmd's own `cmd mcp`, so the bridge is
// real), [key] reports an API key, [limit] a rate_limit_event that refuses, [limittext] a
// "session limit" result, [slow] never answers, [json]/[badjson] structured output, [echo]
// answers with the prompt it got. Every run's argv and the env names it saw go to
// $FAKE_CLAUDE_STATE/runs.jsonl; sessions it knows are files there (so --resume can fail).

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

const argv = process.argv.slice(2);
const state = process.env.FAKE_CLAUDE_STATE;
const out = (m) => process.stdout.write(JSON.stringify(m) + "\n");
const opt = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

if (argv[0] === "--version") {
  console.log("2.1.332 (Claude Code)");
  process.exit(0);
}
if (argv[0] === "auth" && argv[1] === "status") {
  console.log(JSON.stringify({ loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty", email: "someone@example.com", subscriptionType: "max", planTier: "max_5x" }, null, 2));
  process.exit(0);
}

async function readInput() {
  let text = "";
  for await (const c of process.stdin) {
    text += c.toString("utf8");
    // stream-json: the one user message is enough (cmd keeps stdin open until the result).
    if (opt("--input-format") === "stream-json" && text.includes("\n")) break;
  }
  if (opt("--input-format") !== "stream-json") return text;
  const m = JSON.parse(text.split("\n")[0]);
  return typeof m.message.content === "string" ? m.message.content : m.message.content.map((p) => p.text ?? "").join("");
}

const prompt = await readInput();
const session = opt("--resume") ?? opt("--session-id") ?? "00000000-0000-4000-8000-000000000000";
if (state) {
  fs.mkdirSync(state, { recursive: true });
  const env = Object.keys(process.env).filter((k) => /^(ANTHROPIC|CLAUDE|CMD_)/.test(k));
  fs.appendFileSync(path.join(state, "runs.jsonl"), JSON.stringify({ argv, env, prompt, cwd: process.cwd(), pid: process.pid }) + "\n");
}
if (opt("--resume") && state && !fs.existsSync(path.join(state, `session-${session}`))) {
  console.error(`No conversation found with session ID: ${session}`);
  process.exit(1);
}
if (state && !argv.includes("--no-session-persistence")) fs.writeFileSync(path.join(state, `session-${session}`), "");

const tag = /\[(\w+)\]/.exec(prompt)?.[1] ?? "text";
const model = opt("--model") === "haiku" ? "claude-haiku-5-5" : `claude-${opt("--model")}-5`;
const meta = { session_id: session, parent_tool_use_id: null };
const mcpConfig = opt("--mcp-config") ? JSON.parse(fs.readFileSync(opt("--mcp-config"), "utf8")) : null;

let server = null;
const connected = mcpConfig ? "connected" : null;
out({ type: "system", subtype: "init", cwd: process.cwd(), session_id: session, tools: (opt("--allowedTools") ?? "").split(",").filter(Boolean), mcp_servers: connected ? [{ name: "cmd", status: connected }] : [], model, apiKeySource: tag === "key" ? "ANTHROPIC_API_KEY" : "none" });
if (tag === "key") await new Promise((r) => setTimeout(r, 5000)); // cmd must stop it

let step = 0;
const say = (text) => {
  const id = `msg_${++step}`;
  out({ type: "stream_event", event: { type: "message_start", message: { id, role: "assistant" } }, ...meta });
  for (const part of text.match(/.{1,8}/gs) ?? []) out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: part } }, ...meta });
  out({ type: "assistant", message: { id, role: "assistant", content: [{ type: "text", text }] }, ...meta });
};
const result = (r) => out({ type: "result", subtype: "success", is_error: false, num_turns: step, session_id: session, total_cost_usd: 0.0003, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 }, ...r });
// resetsAt: far ahead, so a limited plan stays limited whenever the tests run (the real event's was 1795677600, docs/65).
const limits = (status) => ({ type: "rate_limit_event", rate_limit_info: { status, resetsAt: 4102444800, rateLimitType: "five_hour", overageStatus: "rejected", isUsingOverage: false, unifiedWindows: { five_hour: { utilization: status === "rejected" ? 1 : 0.04, resetsAt: 4102444800, status }, seven_day: { utilization: 0.19, resetsAt: 1796173200, status: "allowed" } } }, uuid: "u", session_id: session });

/** An MCP client for the configured server: initialize, list, call. */
function mcp() {
  const cfg = mcpConfig.mcpServers.cmd;
  const p = spawn(cfg.command, cfg.args, { env: { ...process.env, ...cfg.env }, stdio: ["pipe", "pipe", "inherit"] });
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
    out(limits("rejected"));
    await new Promise((r) => setTimeout(r, 5000)); // cmd must stop it
    break;
  case "limittext":
    out({ type: "assistant", message: { id: "m1", role: "assistant", content: [{ type: "text", text: "You've hit your session limit · resets 6pm" }] }, error: "rate_limit", ...meta });
    result({ subtype: "success", is_error: true, result: "You've hit your session limit · resets 6pm" });
    break;
  case "tool": {
    server = mcp();
    await server.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fake-claude", version: "1" } });
    const { tools } = await server.request("tools/list");
    const t = tools[0];
    out({ type: "stream_event", event: { type: "message_start", message: { id: "msg_t", role: "assistant" } }, ...meta });
    out({ type: "assistant", message: { id: "msg_t", role: "assistant", content: [{ type: "tool_use", id: "toolu_1", name: `mcp__cmd__${t.name}`, input: { a: 2, b: 3 } }] }, ...meta });
    out(limits("allowed"));
    const r = await server.request("tools/call", { name: t.name, arguments: { a: 2, b: 3 } });
    server.end();
    out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: r.content }] }, ...meta });
    step++;
    say(`tools: ${tools.map((x) => x.name).join(",")}; ${t.name} said ${r.content.map((c) => c.text ?? `[${c.type}]`).join(" ")}${r.isError ? " (error)" : ""}`);
    result({ result: "done" });
    break;
  }
  case "json":
  case "badjson": {
    const bad = tag === "badjson" && !prompt.includes("didn't fit");
    say(bad ? "Here you go: {\"nam\": 1}" : "{\"name\": \"Login loop\"}");
    result(opt("--json-schema") && !bad ? { result: "{\"name\": \"Login loop\"}", structured_output: { name: "Login loop" } } : { result: bad ? "Here you go: {\"nam\": 1}" : "{\"name\": \"Login loop\"}" });
    break;
  }
  case "echo":
    say(prompt);
    result({ result: prompt });
    break;
  default:
    out(limits("allowed"));
    say("Hello from the plan.");
    result({ result: "Hello from the plan." });
}
