// The Cockpit's status column (renderer cockpit/model.ts): workspaces by activity, agents
// and running commands under each, quiet ones folded to a line, the branch where it differs.
import { describe, expect, it } from "vitest";
import type { Agent, Pane, Workspace } from "@cmd/protocol";
import { agentLine, attachmentOf, statusOf, until, windowLabel, withGrants } from "../src/renderer/src/cockpit/model.ts";

const NOW = 1_800_000_000_000;
const MIN = 60_000;

const ws = (id: string, name: string, o: Partial<Workspace> = {}): Workspace => ({ id, name, root: `/src/${name}`, home: false, icon: null, order: 0, closedAt: null, createdAt: 0, lastActiveAt: NOW - 60 * MIN, view: {}, ...o });
const agent = (id: string, workspaceId: string, o: Partial<Agent> = {}): Agent =>
  ({ id, paneId: `p-${id}`, workspaceId, kind: "claude", name: id, cwd: "/", parentId: null, rootId: id, depth: 0, spawn: { source: "user" }, native: {}, state: "working", stateSince: NOW - 12 * MIN, detail: null, lastMessage: null, lastPrompt: null, seenAt: null, createdAt: 0, ...o }) as Agent;
const pane = (id: string, workspaceId: string, o: Partial<Pane> = {}): Pane =>
  ({ id, workspaceId, title: "", cwd: "/", shell: "/bin/zsh", pid: 1, foreground: "zsh", cols: 80, rows: 24, createdAt: NOW - 70 * MIN, lastActivityAt: 0, exitCode: null, agentId: null, usage: null, attention: null, muted: false, sizedBy: null, progress: null, ...o }) as Pane;

describe("statusOf", () => {
  it("orders by activity, lists agents and running commands, folds the quiet ones", () => {
    const source = {
      workspaces: new Map([ws("a", "quiet"), ws("b", "busy")].map((w) => [w.id, w])),
      agents: new Map([agent("Parser", "b", { state: "needs_input", stateSince: NOW - 2 * MIN, git: { project: "/src/busy", top: "/src/busy", linked: false, branch: "tours" } }), agent("Docs", "b")].map((a) => [a.id, a])),
      panes: new Map([pane("p1", "a"), pane("p2", "a"), pane("p3", "b", { foreground: "node", title: "pnpm dev" })].map((p) => [p.id, p])),
      windows: new Map(),
    };
    const [busy, quiet] = statusOf(source, NOW);
    expect(busy!.name).toBe("busy");
    expect(busy!.branch).toBe("tours");
    expect(busy!.attention).toBe("needs");
    expect(busy!.lines.map((l) => [l.name, l.state])).toEqual([
      ["Parser", "needs you"],
      ["Docs", "working · 12 min"],
      ["pnpm dev", "running · 1 h"],
    ]);
    expect(busy!.lines[0]!.target).toEqual({ workspaceId: "b", windowId: "p-Parser" });
    expect(quiet!.lines).toEqual([]);
    expect(quiet!.quiet).toBe("2 terminals");
  });

  it("shows a host whose turn ended as working while its workers (docs/66) run, the workers not on lines of their own", () => {
    const worker = (id: string, state: Agent["state"]) => agent(id, "b", { parentId: "Host", rootId: "Host", depth: 1, spawn: { source: "claude-subagent" } as Agent["spawn"], state });
    const host = agent("Host", "b", { state: "done", stateSince: NOW - MIN });
    const source = { workspaces: new Map([ws("b", "busy")].map((w) => [w.id, w])), agents: new Map([host, worker("w1", "working"), worker("w2", "done")].map((a) => [a.id, a])), panes: new Map(), windows: new Map() };
    const [busy] = statusOf(source, NOW);
    expect(busy!.lines.map((l) => [l.name, l.state, l.light])).toEqual([["Host", "working · 1 worker", "working"]]);
    source.agents.set("w1", worker("w1", "done"));
    expect(statusOf(source, NOW)[0]!.lines.map((l) => [l.state, l.light])).toEqual([["done 1 min", "unseen"]]);
  });

  it("says states and times short", () => {
    expect(agentLine(agent("x", "a", { state: "done", stateSince: NOW - 4 * MIN }), NOW)).toBe("done 4 min");
    expect(until(NOW + 9 * MIN, NOW)).toBe("in 9 min");
    expect(until(NOW, NOW)).toBe("now");
  });

  it("knows an attachment's kind by its name", () => {
    expect(attachmentOf("/tmp/a/Screen Shot.PNG")).toEqual({ path: "/tmp/a/Screen Shot.PNG", name: "Screen Shot.PNG", kind: "image" });
    expect(attachmentOf("/x/spec.pdf").kind).toBe("pdf");
    expect(attachmentOf("/x/notes.md").kind).toBe("file");
  });
});

describe("the Cockpit's labels and marks", () => {
  it("names a terminal with an agent by the agent: its name, else its kind, never the shell", () => {
    const src = { panes: new Map([pane("p1", "a", { agentId: "x", title: "zsh" }), pane("p2", "a", { agentId: "y", title: "zsh" }), pane("p3", "a", { title: "pnpm dev" })].map((p) => [p.id, p])), agents: new Map([agent("x", "a", { name: "Wikipedia report" }), agent("y", "a", { name: null })].map((a) => [a.id, a])), windows: new Map() };
    expect(windowLabel(src, "p1")).toBe("Wikipedia report");
    expect(windowLabel(src, "p2")).toBe("Claude");
    expect(windowLabel(src, "p3")).toBe("pnpm dev");
    expect(windowLabel(src, "gone")).toBeNull();
  });

  it("marks the agents it may direct, and the ones it directed while you were away", () => {
    const source = { workspaces: new Map([ws("b", "busy")].map((w) => [w.id, w])), agents: new Map([agent("Parser", "b"), agent("Docs", "b"), agent("Window", "b")].map((a) => [a.id, a])), panes: new Map(), windows: new Map() };
    const [w] = withGrants(statusOf(source, NOW), { grants: [{ agentId: "Docs", workspaceId: "b", name: "Claude “Docs”", at: NOW, until: NOW + 60 * MIN, by: "person" }, { agentId: "Parser", workspaceId: "b", name: "Claude “Parser”", at: NOW, until: NOW + 60 * MIN, by: "person" }], directed: [{ agentId: "Parser", at: NOW - 2 * MIN }] }, NOW);
    expect(Object.fromEntries(w!.lines.map((l) => [l.name, l.mark]))).toEqual({ Parser: "directed by the Cockpit · 2 min", Docs: "Cockpit directs", Window: undefined });
  });
});
