import { describe, expect, it } from "vitest";
import { bucketOf, needsAttention, workersRunning, type Agent, type Pane } from "@cmd/protocol";
import { buildRows, fieldsOf, wantsYou, workersOf, workersText, workerStatus, type SidebarRow } from "../src/renderer/src/lib/model.ts";
import type { State } from "../src/renderer/src/lib/store.ts";

// Claude's workers in the Navigator (docs/66): named by their launch, typed, saying what they
// do or how they ended, never news of their own; their host says how many still run.

const MIN = 60_000;
const pane = (id: string, p: Partial<Pane> = {}): Pane =>
  ({ id, title: "", cwd: "/Users/someone/src/cmd", foreground: "claude", agentId: null, lastActivityAt: 0, createdAt: 0, attention: null, ...p }) as Pane;
const agent = (id: string, a: Partial<Agent> = {}): Agent =>
  ({ id, kind: "claude", state: "working", stateSince: 0, seenAt: null, parentId: null, rootId: id, paneId: null, cwd: "/Users/someone/src/cmd", name: null, detail: null, lastMessage: null, spawn: { source: "user" }, native: {}, ...a }) as Agent;
const worker = (id: string, a: Partial<Agent> = {}): Agent =>
  agent(id, { parentId: "host", rootId: "host", name: "Find the tracker's callers", nameBy: "spawn", spawn: { source: "claude-subagent", agentType: "Explore", prompt: "Find every caller of the tracker" }, ...a });
const row = (a: Agent, children: SidebarRow[] = []): SidebarRow => ({ key: a.id, pane: null, win: null, agent: a, children, urgent: null });
const state = (panes: Pane[], agents: Agent[]) => ({ panes: new Map(panes.map((p) => [p.id, p])), agents: new Map(agents.map((a) => [a.id, a])), windows: new Map() }) as unknown as State;

describe("a worker's row", () => {
  it("is named by its launch's description, its type as the kind", () => {
    const f = fieldsOf(row(worker("w")), undefined, 0);
    expect(f).toMatchObject({ name: "Find the tracker's callers", kind: "Explore", light: "working", status: { text: "Working…" } });
  });

  it("without a description: its type, said once", () => {
    const f = fieldsOf(row(worker("w", { name: null })), undefined, 0);
    expect(f.name).toBe("Explore");
    expect(f.kind).toBeUndefined();
  });

  it("says what it does, asks, or how it ended", () => {
    const at = (a: Partial<Agent>) => workerStatus(worker("w", a), 2 * MIN).text;
    expect(at({ detail: "Reading tracker.ts" })).toBe("Reading tracker.ts");
    expect(at({})).toBe("Working…");
    expect(at({ state: "needs_input", detail: "Allow “rm NOTES.md”?" })).toBe("Allow “rm NOTES.md”?");
    expect(at({ state: "done", lastMessage: "Found 3 callers." })).toBe("Done 2m ago");
    expect(at({ state: "failed", detail: "API Error: 529 Overloaded" })).toBe("Failed: API Error: 529 Overloaded");
    expect(at({ state: "failed" })).toBe("Failed");
    expect(at({ state: "exited", detail: "Stopped" })).toBe("Stopped");
    expect(at({ state: "exited" })).toBe("Stopped");
  });

  it("its end isn't news: done stays out of unseen, its question still needs you", () => {
    const done = worker("w", { state: "done", stateSince: 5, seenAt: null });
    expect(bucketOf(done)).toBe("rest");
    expect(needsAttention(done)).toBe(false);
    expect(fieldsOf(row(done), undefined, 0).light).toBe("done");
    expect(bucketOf(worker("w", { state: "failed", stateSince: 5 }))).toBe("rest");
    expect(bucketOf(worker("w", { state: "needs_input" }))).toBe("needs");
    // A host's own Done still is.
    expect(bucketOf(agent("host", { state: "done", stateSince: 5 }))).toBe("unseen");
  });

  it("a finished worker doesn't make its host's row urgent", () => {
    const host = agent("host", { paneId: "p", state: "working" });
    const rows = buildRows(state([pane("p", { agentId: "host" })], [host, worker("w", { state: "done", stateSince: 9 })]));
    expect(rows[0]!.urgent).toBe(host);
  });
});

describe("a host with workers", () => {
  const kids = (...states: Agent["state"][]) => states.map((s, i) => row(worker(`w${i}`, { state: s })));

  it("counts its workers, and only workers", () => {
    expect(workersOf([...kids("working", "needs_input", "done"), row(agent("codex", { parentId: "host" }))])).toEqual({ running: 2, total: 3 });
  });

  it("says them running", () => {
    expect(workersText({ running: 1, total: 1 })).toBe("1 worker running");
    expect(workersText({ running: 3, total: 3 })).toBe("3 workers running");
    expect(workersText({ running: 2, total: 3 })).toBe("2 of 3 workers running");
  });

  it("isn't finished while they run: working light, Done · n workers running", () => {
    const host = agent("host", { paneId: "p", state: "done", stateSince: 0, seenAt: null });
    const f = fieldsOf(row(host, kids("working", "working", "done")), undefined, MIN);
    expect(f.light).toBe("working");
    expect(f.status).toEqual({ text: "Done · 2 of 3 workers running", key: "workers" });
    const idle = fieldsOf(row(agent("host", { state: "idle" }), kids("working")), undefined, 0);
    expect(idle.status?.text).toBe("1 worker running");
  });

  it("is itself again once they finish, and while it works or asks", () => {
    const done = fieldsOf(row(agent("host", { state: "done", stateSince: 0, seenAt: 1 }), kids("done", "failed")), undefined, 2 * MIN);
    expect(done).toMatchObject({ light: "done", status: { text: "Done 2m ago" } });
    expect(fieldsOf(row(agent("host", { state: "working", detail: "Editing a.ts" }), kids("working")), undefined, 0).status?.text).toBe("Editing a.ts");
    expect(fieldsOf(row(agent("host", { state: "needs_input" }), kids("working")), undefined, 0).light).toBe("needs");
  });

  it("builds its workers under it, nested ones under theirs", () => {
    const rows = buildRows(state([pane("p", { agentId: "host" })], [agent("host", { paneId: "p" }), worker("w1"), worker("w2", { parentId: "w1" })]));
    expect(rows[0]!.children.map((c) => c.key)).toEqual(["w1"]);
    expect(rows[0]!.children[0]!.children.map((c) => c.key)).toEqual(["w2"]);
  });
});

describe("a host's attention while its workers run (bucketOf with every agent)", () => {
  const host = agent("host", { paneId: "p", state: "done", stateSince: 5, seenAt: null });
  const nested = worker("w2", { parentId: "w1", state: "working" });

  it("isn't done-unseen while any worker of it, at any depth, still runs", () => {
    expect(bucketOf(host, [host, worker("w1", { state: "done" }), nested])).toBe("rest");
    expect(needsAttention(host, [host, worker("w1", { state: "needs_input" })])).toBe(false);
    // Without the others, or once they are through, it is.
    expect(bucketOf(host)).toBe("unseen");
    expect(bucketOf(host, [host, worker("w1", { state: "done" }), worker("w2", { parentId: "w1", state: "failed" })])).toBe("unseen");
  });

  it("counts only its own workers", () => {
    const other = worker("x", { parentId: "other", rootId: "other" });
    expect(workersRunning(host, [host, other])).toBe(0);
    expect(workersRunning(host, [host, worker("w1"), nested])).toBe(2);
  });

  it("sorts and marks in the Navigator as working, not unseen", () => {
    const rows = buildRows(state([pane("p", { agentId: "host" })], [host, worker("w1", { state: "done" }), nested]));
    expect(wantsYou(rows[0]!)).toBe(false);
    expect(fieldsOf(rows[0]!, undefined, 0)).toMatchObject({ light: "working", status: { text: "Done · 1 of 2 workers running" } });
  });
});
