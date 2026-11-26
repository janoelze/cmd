// The Cockpit's status column (renderer cockpit/model.ts): workspaces by activity, agents
// and running commands under each, quiet ones folded to a line, the branch where it differs.
import { describe, expect, it } from "vitest";
import type { Agent, Pane, Workspace } from "@cmd/protocol";
import { agentLine, attachmentOf, statusOf, until } from "../src/renderer/src/cockpit/model.ts";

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
