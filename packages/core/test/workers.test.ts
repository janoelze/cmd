// Claude's subagents as workers (docs/66): a worker's failure stays its own (phase 0),
// names from the Agent call and the meta file, nested parents, resumes, and workers
// cmd learns of from their events. Payloads are shaped like Claude Code 2.1's hooks.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Agent, PaneId } from "@cmd/protocol";
import { ActivityReducer } from "../src/agents/activity/reduce.ts";
import { normalize } from "../src/agents/activity/normalize.ts";
import { AgentTracker } from "../src/agents/tracker.ts";
import { PaneManager } from "../src/terminals/panes.ts";
import { fakeFactory } from "./fake-pty.ts";

let panes: PaneManager;
let agents: AgentTracker;
let dir: string;
let transcript: string;
let pane: PaneId;

beforeEach(() => {
  panes = new PaneManager(fakeFactory().factory, { socketPath: "/tmp/test.sock", pollMs: 0 });
  agents = new AgentTracker(panes, { workerMetaDelays: [0, 20, 60] });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-workers-"));
  transcript = path.join(dir, "s1.jsonl");
  pane = panes.create().id;
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const base = () => ({ session_id: "s1", transcript_path: transcript, cwd: "/repo", prompt_id: "p1" });
const hook = (event: string, p: Record<string, unknown> = {}) => agents.ingestHook(pane, "claude", event, { ...base(), hook_event_name: event, ...p });
/** The host's (or a worker's, with `by`) Agent call, as PreToolUse sends it. */
const launch = (id: string, input: Record<string, unknown>, by?: string) =>
  hook("PreToolUse", { tool_name: "Agent", tool_use_id: id, tool_input: input, ...(by ? { agent_id: by, agent_type: "general-purpose" } : {}) });
const start = (id: string, type = "general-purpose") => hook("SubagentStart", { agent_id: id, agent_type: type });
const meta = (id: string, m: Record<string, unknown>) => {
  const folder = path.join(dir, "s1", "subagents");
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, `agent-${id}.meta.json`), JSON.stringify({ agentType: "general-purpose", isBuiltIn: true, spawnDepth: 1, requestShape: "background", ...m }));
};
const worker = (id: string): Agent => agents.list().find((a) => a.native.claudeAgentId === id)!;

describe("phase 0: a worker's failure is the worker's", () => {
  const events = [
    { name: "UserPromptSubmit", payload: { session_id: "s1", prompt: "fan out" } },
    { name: "SubagentStart", payload: { session_id: "s1", agent_id: "a1", agent_type: "general-purpose" } },
    { name: "PermissionRequest", payload: { session_id: "s1", agent_id: "a1", agent_type: "general-purpose", tool_name: "Bash", tool_input: { command: "rm -rf build" } } },
    { name: "StopFailure", payload: { session_id: "s1", agent_id: "a1", agent_type: "general-purpose", error: "server_error", last_assistant_message: "API Error: 529 Overloaded" } },
  ];

  it("keeps the host's turn open and working, and says which worker failed", () => {
    const red = new ActivityReducer("h", 0, { agentKind: "claude" });
    const out = events.map((e, i) => red.apply(normalize({ at: 1000 + i, agent: "claude", name: e.name, payload: { ...e.payload, hook_event_name: e.name } }, i + 1)));
    expect(out[2]!.change.state).toBe("needs_input"); // the worker's question shows in the host's terminal
    expect(out[3]!.change).toMatchObject({ state: "working", subagent: { op: "fail", id: "a1", text: "API Error: 529 Overloaded" } });
    expect(red.turn).toMatchObject({ endedAt: null, outcome: "working", error: null });
  });

  it("marks the worker failed with the error, not its host", () => {
    for (const e of events) hook(e.name, e.payload);
    const host = agents.list().find((a) => !a.parentId)!;
    expect(host).toMatchObject({ state: "working", turn: { outcome: "working", endedAt: null } });
    expect(worker("a1")).toMatchObject({ parentId: host.id, state: "failed", detail: "API Error: 529 Overloaded" });
  });

  it("leaves Claude's own helpers' failures (no type) alone", () => {
    hook("UserPromptSubmit", { prompt: "go" });
    hook("StopFailure", { agent_id: "h1", error: "rate_limit", last_assistant_message: "You've hit your limit" });
    expect(agents.list()).toEqual([expect.objectContaining({ state: "working", parentId: null })]);
  });
});

describe("phase 1: identity and tree", () => {
  it("names a worker from its Agent call before the meta file is read", () => {
    const host = hook("UserPromptSubmit", { prompt: "go" })!;
    launch("toolu_1", { description: "Parser fix", prompt: "Fix the parser.", subagent_type: "Explore", model: "sonnet" });
    start("a1", "Explore");
    expect(worker("a1")).toMatchObject({
      name: "Parser fix",
      nameBy: "spawn",
      parentId: host.id,
      depth: 1,
      kind: "claude",
      state: "working",
      spawn: { source: "claude-subagent", prompt: "Fix the parser.", agentType: "Explore", model: "sonnet", toolUseId: "toolu_1" },
      native: { claudeAgentId: "a1", transcriptPath: path.join(dir, "s1", "subagents", "agent-a1.jsonl") },
    });
    // cmd's AI naming never renames it.
    expect(agents.modelName(worker("a1").id, "Something else", "test")).toBe(false);
  });

  it("takes the meta file's word over the guess: the Agent call it names, background, model", async () => {
    hook("UserPromptSubmit", { prompt: "go" });
    launch("toolu_1", { description: "First", prompt: "one" });
    launch("toolu_2", { description: "Second", prompt: "two" });
    meta("a1", { description: "First", toolUseId: "toolu_1", model: "opus", pickedEffortModel: "claude-opus-5-5" });
    start("a1");
    expect(worker("a1").name).toBe("Second"); // by order, until the meta file says otherwise
    await agents.workers.settled();
    expect(worker("a1")).toMatchObject({ name: "First", nameBy: "spawn", model: "claude-opus-5-5", spawn: { prompt: "one", toolUseId: "toolu_1", model: "opus", background: true } });
    // The other call is still there for its own worker.
    start("a2");
    expect(worker("a2").name).toBe("Second");
  });

  it("finds a meta file written a moment after the start", async () => {
    hook("UserPromptSubmit", { prompt: "go" });
    start("a1");
    expect(worker("a1").name).toBe("general-purpose");
    setTimeout(() => meta("a1", { description: "Late meta" }), 30);
    await agents.workers.settled();
    expect(worker("a1")).toMatchObject({ name: "Late meta", nameBy: "spawn" });
  });

  it("never names over the person's name", async () => {
    hook("UserPromptSubmit", { prompt: "go" });
    start("a1");
    agents.rename(worker("a1").id, "Mine");
    meta("a1", { description: "Theirs" });
    await agents.workers.settled();
    expect(worker("a1")).toMatchObject({ name: "Mine", nameBy: "user" });
  });

  it("puts a worker's workers under it, from its Agent call or the meta file's parentAgentId", async () => {
    const host = hook("UserPromptSubmit", { prompt: "go" })!;
    launch("toolu_1", { description: "Lead" });
    start("a1");
    launch("toolu_2", { description: "Helper" }, "a1");
    start("a2");
    expect(worker("a2")).toMatchObject({ name: "Helper", parentId: worker("a1").id, rootId: host.id, depth: 2 });

    // No Agent call seen (it came while the core was away): the meta file says.
    meta("a3", { description: "Deep", parentAgentId: "a2", spawnDepth: 3 });
    start("a3");
    expect(worker("a3").parentId).toBe(host.id);
    await agents.workers.settled();
    expect(worker("a3")).toMatchObject({ name: "Deep", parentId: worker("a2").id, rootId: host.id, depth: 3 });

    // The host's exit takes the whole tree.
    hook("SessionEnd");
    expect(agents.list()).toEqual([]);
  });

  it("removing a worker takes its workers along", () => {
    hook("UserPromptSubmit", { prompt: "go" });
    start("a1");
    launch("toolu_2", { description: "Helper" }, "a1");
    start("a2");
    agents.kill(worker("a1").id);
    expect(agents.list().filter((a) => a.parentId)).toEqual([]);
  });

  it("takes a repeated start (a resume) as the same worker working again", () => {
    hook("UserPromptSubmit", { prompt: "go" });
    launch("toolu_1", { description: "Parser fix" });
    start("a1");
    hook("SubagentStop", { agent_id: "a1", agent_type: "general-purpose", last_assistant_message: "done" });
    expect(worker("a1").state).toBe("done");
    start("a1");
    expect(agents.list().filter((a) => a.parentId)).toEqual([expect.objectContaining({ name: "Parser fix", state: "working" })]);
  });

  it("makes a worker it never saw start from its events, not from a helper's", async () => {
    const host = hook("UserPromptSubmit", { prompt: "go" })!;
    meta("a9", { description: "Started earlier" });
    hook("PreToolUse", { agent_id: "a9", agent_type: "general-purpose", tool_name: "Bash", tool_input: { command: "ls" } });
    expect(worker("a9")).toMatchObject({ parentId: host.id, state: "working" });
    await agents.workers.settled();
    expect(worker("a9").name).toBe("Started earlier");
    // A helper of Claude's own sends no type.
    hook("PreToolUse", { agent_id: "h1", tool_name: "Bash", tool_input: { command: "ls" } });
    expect(agents.list().filter((a) => a.parentId)).toHaveLength(1);
    // Its stop counts: it is a worker, not a helper's note.
    hook("SubagentStop", { agent_id: "a9", agent_type: "general-purpose", last_assistant_message: "listed" });
    expect(worker("a9")).toMatchObject({ state: "done", lastMessage: "listed" });
  });
});
