// A stand-in for Claude Code with workers (docs/66), for the e2e and for looking at
// worker rows by hand: run in a cmd terminal, it sends a host's hook events through
// cmd's own hook script (the instance's, found from $CMD_CLI), as Claude Code 2.1
// sends them, with the meta files and worker transcripts beside a temp transcript.
// It goes in steps, each after a line on stdin (Enter), and prints `step N` when one is
// sent; after the last it waits until it is stopped (its terminal's agent ends with it).
//
//   1. a host prompted, two workers launched (one launches a third from inside it), the
//      host's Stop listing them: all three working, the host done
//   2. a worker asks (PermissionRequest)
//   3. it is answered and then fails (StopFailure, 529); another finishes and its task
//      notification comes back in a host turn, which ends in a Stop: one still runs
//
// usage: node e2e/fake-workers.mjs [--cwd <dir>] [--worktree <dir>]
//   --cwd: the host's folder (default: here); --worktree: where the second worker works

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const cwd = path.resolve(arg("--cwd", process.cwd()));
const worktree = path.resolve(arg("--worktree", cwd));

const cli = process.env.CMD_CLI;
if (!cli?.endsWith("/bin/cmd") || !process.env.CMD_PANE_ID) {
  console.error("fake-workers: run this in a cmd terminal (CMD_CLI and CMD_PANE_ID aren't set)");
  process.exit(1);
}
const hookScript = path.join(cli.slice(0, -"/bin/cmd".length), "hooks", "cmd-hook");

const session = "f0e1d2c3-0000-4000-8000-00000000c0de";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-fake-workers-"));
const transcript = path.join(dir, `${session}.jsonl`);
const subagents = path.join(dir, session, "subagents");
fs.mkdirSync(subagents, { recursive: true });
fs.writeFileSync(transcript, "");

const W1 = "a1f00000000000001";
const W2 = "a2f00000000000002";
const W3 = "a3f00000000000003";
const WORKERS = {
  [W1]: { tool: "toolu_fake01", type: "Explore", description: "Find the tracker's callers", prompt: "Find every caller of the agent tracker outside packages/core/src/agents, and say which read a worker's state.", cwd },
  [W2]: { tool: "toolu_fake02", type: "general-purpose", description: "Build the worker sheet", prompt: "Build the Show Worker sheet: its facts, prompt, result and latest steps.", cwd: worktree },
  [W3]: { tool: "toolu_fake03", type: "Explore", description: "Check the tests", prompt: "Run the renderer's tests and say what fails.", cwd, parent: W1 },
};

/** One event through cmd's hook, as Claude Code runs it. */
function send(event, payload = {}) {
  const body = { session_id: session, transcript_path: transcript, cwd, prompt_id: "p-fake", hook_event_name: event, ...payload };
  const r = spawnSync("/bin/sh", [hookScript, "claude"], { input: JSON.stringify(body), env: process.env });
  if (r.status !== 0) console.error(`fake-workers: the hook failed on ${event}: ${r.stderr}`);
}
const inWorker = (id, event, payload = {}) => send(event, { agent_id: id, agent_type: WORKERS[id].type, cwd: WORKERS[id].cwd, ...payload });

/** An Agent call (from the host, or from a worker) and its start, with the meta file Claude writes. */
function launch(id) {
  const w = WORKERS[id];
  const input = { description: w.description, prompt: w.prompt, subagent_type: w.type, run_in_background: true };
  if (w.parent) inWorker(w.parent, "PreToolUse", { tool_name: "Agent", tool_use_id: w.tool, tool_input: input });
  else send("PreToolUse", { tool_name: "Agent", tool_use_id: w.tool, tool_input: input });
  const meta = { agentType: w.type, isBuiltIn: true, description: w.description, toolUseId: w.tool, spawnDepth: w.parent ? 2 : 1, requestShape: "background", requestNonInteractive: true, model: "sonnet", pickedEffortModel: "claude-sonnet-5", ...(w.parent ? { parentAgentId: w.parent } : {}) };
  fs.writeFileSync(path.join(subagents, `agent-${id}.meta.json`), JSON.stringify(meta));
  write(id, { type: "user", message: { role: "user", content: w.prompt } });
  send("SubagentStart", { agent_id: id, agent_type: w.type, cwd: w.cwd });
  if (!w.parent) send("PostToolUse", { tool_name: "Agent", tool_use_id: w.tool, tool_input: input, tool_response: {} });
}

/** A line of a worker's own transcript (its sheet's latest steps). */
function write(id, o) {
  fs.appendFileSync(path.join(subagents, `agent-${id}.jsonl`), JSON.stringify({ isSidechain: true, agentId: id, sessionId: session, timestamp: new Date().toISOString(), ...o }) + "\n");
}

/** A tool call inside a worker, before (and with `done`, after) it runs. */
function tool(id, name, input, done = true) {
  write(id, { type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: `${id}-${name}`, name, input }] } });
  inWorker(id, "PreToolUse", { tool_name: name, tool_use_id: `${id}-${name}`, tool_input: input });
  if (done) inWorker(id, "PostToolUse", { tool_name: name, tool_use_id: `${id}-${name}`, tool_input: input, tool_response: {} });
}

const notification = (id, status, summary, result) =>
  `<task-notification>\n<task-id>${id}</task-id>\n<tool-use-id>${WORKERS[id].tool}</tool-use-id>\n<output-file>${path.join(dir, `${id}.output`)}</output-file>\n<status>${status}</status>\n<summary>${summary}</summary>\n<result>${result}</result>\n</task-notification>`;
const background = (ids) => ids.map((id) => ({ id, type: "subagent", status: "running", description: WORKERS[id].description, agent_type: WORKERS[id].type }));

const steps = [
  () => {
    send("SessionStart", { source: "startup" });
    send("UserPromptSubmit", { prompt: "Make Claude's workers first-class in cmd: fan out." });
    launch(W1);
    launch(W2);
    tool(W1, "Grep", { pattern: "tracker", path: "packages" });
    launch(W3);
    tool(W3, "Bash", { command: "pnpm vitest run apps/desktop/test" }, false);
    tool(W2, "Read", { file_path: path.join(worktree, "apps/desktop/src/renderer/src/shell/WorkerSheet.tsx") });
    tool(W1, "Read", { file_path: path.join(cwd, "apps/desktop/src/renderer/src/lib/model.ts") }, false);
    send("Stop", { last_assistant_message: "Three workers are on it; I'll pick up their results.", background_tasks: background([W1, W2, W3]) });
  },
  () => {
    tool(W2, "Bash", { command: "rm -rf apps/desktop/out-dev" }, false);
    inWorker(W2, "PermissionRequest", { tool_name: "Bash", tool_input: { command: "rm -rf apps/desktop/out-dev" } });
  },
  () => {
    inWorker(W2, "PostToolUse", { tool_name: "Bash", tool_use_id: `${W2}-Bash`, tool_input: { command: "rm -rf apps/desktop/out-dev" }, tool_response: {} });
    inWorker(W2, "StopFailure", { error: "server_error", last_assistant_message: "API Error: 529 Overloaded" });
    inWorker(W1, "PostToolUse", { tool_name: "Read", tool_use_id: `${W1}-Read`, tool_input: {}, tool_response: {} });
    const answer = "Three callers read a worker's state: `lib/model.ts`, `AgentActivity.tsx` and `cli/src/tree.ts`.";
    write(W1, { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: answer }] } });
    inWorker(W1, "SubagentStop", { last_assistant_message: answer, agent_transcript_path: path.join(subagents, `agent-${W1}.jsonl`) });
    send("UserPromptSubmit", { prompt: notification(W1, "completed", `Agent "${WORKERS[W1].description}" finished`, answer) });
    send("Stop", { last_assistant_message: "The callers are found; the tests still run.", background_tasks: background([W3]) });
  },
];

const input = readline.createInterface({ input: process.stdin });
let next = 0;
const run = () => {
  steps[next]();
  next++;
  console.log(`step ${next}${next === steps.length ? " (last: stop me with ⌃C)" : " (Enter for the next)"}`);
};
run();
input.on("line", () => next < steps.length && run());
const stop = () => {
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(0);
};
input.on("SIGINT", stop);
process.on("SIGINT", stop);
