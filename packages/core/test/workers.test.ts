// Claude's subagents as workers (docs/66): a worker's failure stays its own (phase 0),
// names from the Agent call and the meta file, nested parents, resumes, and workers
// cmd learns of from their events. Payloads are shaped like Claude Code 2.1's hooks.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HOME_WORKSPACE_ID } from "@cmd/protocol";
import type { Agent, PaneId } from "@cmd/protocol";
import { ActivityReducer } from "../src/agents/activity/reduce.ts";
import { normalize, taskNotification } from "../src/agents/activity/normalize.ts";
import { workerOutlives } from "../src/agents/workers.ts";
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

/** The host's prompt Claude submits when a worker ends (or is resumed). */
const notification = (id: string, status: string | null, summary: string, result?: string) =>
  [
    "<task-notification>",
    `<task-id>${id}</task-id>`,
    "<tool-use-id>toolu_1</tool-use-id>",
    `<output-file>/tmp/tasks/${id}.output</output-file>`,
    status ? `<status>${status}</status>` : "",
    `<summary>${summary}</summary>`,
    result !== undefined ? `<result>${result}</result>` : "",
    "</task-notification>",
  ]
    .filter(Boolean)
    .join("\n");
const W1 = "a0123456789abcdef";
const W2 = "a1111111111111111";
const tool = (id: string, event: string, name: string, input: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  hook(event, { agent_id: id, agent_type: "general-purpose", tool_name: name, tool_input: input, tool_use_id: `${id}-${name}`, ...extra });

describe("phase 2: a reducer per worker", () => {
  it("gives a worker its own detail and turn; its calls stay out of the host's", () => {
    const host = hook("UserPromptSubmit", { prompt: "go" })!;
    hook("PreToolUse", { tool_name: "Bash", tool_input: { command: "git status" } });
    launch("toolu_1", { description: "Tests", prompt: "Run the tests." });
    start(W1);
    tool(W1, "PreToolUse", "Bash", { command: "pnpm test" });
    expect(worker(W1)).toMatchObject({ state: "working", detail: "pnpm test", lastPrompt: "Run the tests.", turn: { index: 0, prompt: "Run the tests.", outcome: "working" } });
    tool(W1, "PostToolUse", "Bash", { command: "pnpm test" }, { tool_response: {} });
    expect(worker(W1)).toMatchObject({ state: "working", detail: null });
    tool(W1, "PreToolUse", "Edit", { file_path: "/repo/a.ts" });
    tool(W1, "PostToolUse", "Edit", { file_path: "/repo/a.ts" }, { tool_response: {} });
    hook("SubagentStop", { agent_id: W1, agent_type: "general-purpose", last_assistant_message: "All green." });
    const w = worker(W1);
    expect(w).toMatchObject({ state: "done", lastMessage: "All green.", turn: { outcome: "done", final: "All green." } });
    expect(w.turn!.tools).toEqual([
      { name: "Bash", count: 1, failed: 0 },
      { name: "Edit", count: 1, failed: 0 },
    ]);
    expect(w.turn!.files.map((f) => f.path)).toEqual(["/repo/a.ts"]);
    // Its turns are saved under its own id.
    expect(agents.activity.turns(w.id).map((t) => t.outcome)).toEqual(["done"]);
    // The host's turn has only its own call (and the launch).
    expect(agents.get(host.id)!.turn!.tools.map((t) => t.name)).toEqual(["Bash", "Agent"]);
    expect(agents.get(host.id)).toMatchObject({ state: "working" });
  });

  it("puts a worker that asks in needs_input, beside its host, and back to working once answered", () => {
    const host = hook("UserPromptSubmit", { prompt: "go" })!;
    start(W1);
    tool(W1, "PreToolUse", "Bash", { command: "rm -rf build" });
    hook("PermissionRequest", { agent_id: W1, agent_type: "general-purpose", tool_name: "Bash", tool_input: { command: "rm -rf build" } });
    expect(worker(W1)).toMatchObject({ state: "needs_input", detail: "Allow Bash?" });
    expect(agents.get(host.id)!.state).toBe("needs_input");
    tool(W1, "PostToolUse", "Bash", { command: "rm -rf build" }, { tool_response: {} });
    expect(worker(W1)).toMatchObject({ state: "working", detail: null });
  });

  it("opens a new turn when a worker is resumed", () => {
    hook("UserPromptSubmit", { prompt: "go" });
    launch("toolu_1", { description: "Tests", prompt: "Run the tests." });
    start(W1);
    hook("SubagentStop", { agent_id: W1, agent_type: "general-purpose", last_assistant_message: "first" });
    start(W1);
    expect(worker(W1)).toMatchObject({ state: "working", turn: { index: 1, outcome: "working" } });
  });
});

describe("phase 3: lifecycle", () => {
  it("reads a worker's task notification, not a shell task's", () => {
    expect(taskNotification(notification(W1, "completed", 'Agent "Tests" finished', "All green."))).toEqual({ id: W1, status: "completed", toolUseId: "toolu_1", summary: 'Agent "Tests" finished', result: "All green." });
    expect(taskNotification(notification(W1, null, 'Agent "Tests" was resumed by the user'))).toMatchObject({ id: W1, status: "resumed" });
    expect(taskNotification(notification("bx1y2z3w4", "completed", 'Background command "pnpm build" completed (exit code 0)'))).toBeNull();
    expect(taskNotification("fix the bug")).toBeNull();
    // Still the host's auto prompt.
    const ev = normalize({ at: 1, agent: "claude", name: "UserPromptSubmit", payload: { prompt: notification(W1, "failed", 'Agent "Tests" failed', "boom") } });
    expect(ev).toMatchObject({ kind: "prompt", auto: true, notify: { id: W1, status: "failed", result: "boom" } });
    expect(ev.subagent).toBeUndefined();
  });

  it.each([
    ["completed", { state: "done", lastMessage: "All green.", detail: null }],
    ["failed", { state: "failed", lastMessage: "All green.", detail: "All green." }],
    ["killed", { state: "exited", detail: "Stopped" }],
  ])("ends a worker by its notification: %s", (status, want) => {
    const host = hook("UserPromptSubmit", { prompt: "go" })!;
    launch("toolu_1", { description: "Tests" });
    start(W1);
    tool(W1, "PreToolUse", "Bash", { command: "pnpm test" });
    hook("Stop", { last_assistant_message: "started it" });
    hook("UserPromptSubmit", { prompt: notification(W1, status, `Agent "Tests" ${status}`, "All green.") });
    expect(worker(W1)).toMatchObject(want);
    expect(worker(W1).turn!.endedAt).not.toBeNull();
    // The host answers it in a turn of its own.
    expect(agents.get(host.id)).toMatchObject({ state: "working", turn: { index: 1, auto: true } });
    // A SubagentStop after it changes nothing.
    hook("SubagentStop", { agent_id: W1, agent_type: "general-purpose", last_assistant_message: "late" });
    expect(worker(W1).state).toBe(want.state);
  });

  it("takes a resumed notification as the worker working again", () => {
    hook("UserPromptSubmit", { prompt: "go" });
    start(W1);
    hook("UserPromptSubmit", { prompt: notification(W1, "completed", 'Agent "x" finished', "one") });
    hook("UserPromptSubmit", { prompt: notification(W1, null, 'Agent "x" was resumed by the user') });
    expect(worker(W1)).toMatchObject({ state: "working", turn: { index: 1, outcome: "working" } });
  });

  it("keeps a worker that stops while its host is idle, done, with its answer", () => {
    hook("UserPromptSubmit", { prompt: "go" });
    start(W1);
    hook("Stop", { last_assistant_message: "it runs in the background" });
    hook("SubagentStop", { agent_id: W1, agent_type: "general-purpose", last_assistant_message: "found it" });
    expect(worker(W1)).toMatchObject({ state: "done", lastMessage: "found it" });
  });

  it("retires a finished worker once seen and its host prompted again", () => {
    hook("UserPromptSubmit", { prompt: "go" });
    start(W1);
    start(W2);
    hook("SubagentStop", { agent_id: W1, agent_type: "general-purpose", last_assistant_message: "one" });
    hook("SubagentStop", { agent_id: W2, agent_type: "general-purpose", last_assistant_message: "two" });
    hook("Stop", {});
    agents.markSeen(worker(W1).id);
    // The host's own answer to a notification isn't the person moving on.
    hook("UserPromptSubmit", { prompt: notification(W1, "completed", 'Agent "x" finished', "one") });
    hook("Stop", {});
    expect(worker(W1)).toBeTruthy();
    hook("UserPromptSubmit", { prompt: "next" });
    expect(worker(W1)).toBeUndefined();
    expect(worker(W2)).toMatchObject({ state: "done" }); // not seen
  });

  it("retires finished workers at any depth after the TTL, moving their running workers up", () => {
    const t = new AgentTracker(panes, { subagentDoneTtlMs: 1000 });
    agents = t;
    const host = hook("UserPromptSubmit", { prompt: "go" })!;
    start(W1);
    launch("toolu_2", { description: "Inner" }, W1);
    start(W2);
    launch("toolu_3", { description: "Innermost" }, W2);
    start("a2222222222222222");
    expect(worker("a2222222222222222")).toMatchObject({ depth: 3, parentId: worker(W2).id });
    hook("SubagentStop", { agent_id: W2, agent_type: "general-purpose", last_assistant_message: "done" });
    t.tick(Date.now() + 500);
    expect(worker(W2)).toBeTruthy();
    t.tick(Date.now() + 1000);
    expect(worker(W2)).toBeUndefined();
    expect(worker("a2222222222222222")).toMatchObject({ state: "working", parentId: worker(W1).id, depth: 2, rootId: host.id });
  });

  it("makes a running worker the host's Stop lists that cmd didn't know, named from it", () => {
    const host = hook("UserPromptSubmit", { prompt: "go" })!;
    hook("Stop", { background_tasks: [
      { id: W1, type: "subagent", status: "running", description: "Long research", agent_type: "general-purpose" },
      { id: "bshell123", type: "shell", status: "running", description: "pnpm dev" },
    ] });
    expect(agents.list().filter((a) => a.parentId)).toEqual([expect.objectContaining({ parentId: host.id, name: "Long research", nameBy: "spawn", state: "working", native: expect.objectContaining({ claudeAgentId: W1 }) })]);
  });

  it("brings back a finished worker after a restart while its TTL lasts", () => {
    const now = Date.now();
    expect(workerOutlives({ state: "done", stateSince: now - 60_000 }, now)).toBe(true);
    expect(workerOutlives({ state: "failed", stateSince: now - 31 * 60_000 }, now)).toBe(false);
    expect(workerOutlives({ state: "working", stateSince: 0 }, now)).toBe(true);
    const t = new AgentTracker(panes);
    const p = panes.create().id;
    const stub = (id: string, paneId: string | null, more: Partial<Agent> = {}): Agent => ({
      id, paneId, workspaceId: HOME_WORKSPACE_ID, kind: "claude", name: null, cwd: "/", parentId: null, rootId: id, depth: 0,
      spawn: { source: paneId ? "detected" : "claude-subagent" }, native: {}, state: "idle", stateSince: now, detail: null,
      lastMessage: null, lastPrompt: null, seenAt: null, createdAt: now, ...more,
    });
    const h = t.restore(stub("h", p), true);
    t.restore(stub("w", null, { parentId: h.id, rootId: h.id, depth: 1, state: "done", lastMessage: "ok", native: { claudeAgentId: W1 } }), true);
    expect(t.get("w")).toMatchObject({ state: "done", lastMessage: "ok" });
    expect(t.workers.find(W1)?.id).toBe("w");
  });
});
