// `cmd ls`'s tree: Claude's workers (docs/66) by name and type under their launchers,
// nested by depth, with what they do or how they ended, and their worktree where it isn't their parent's.

import { describe, expect, it, vi } from "vitest";
import type { Agent, GitPlace, Pane, Workspace } from "@cmd/protocol";
import { printTree } from "../src/tree.ts";

const ws = { id: "ws", name: "cmd", root: "/src/cmd", git: { top: "/src/cmd", project: "/src/cmd", linked: false, branch: "master" } } as unknown as Workspace;
const worktree: GitPlace = { top: "/src/cmd-ui", project: "/src/cmd", linked: true, branch: "ui" } as GitPlace;
const agent = (id: string, a: Partial<Agent> = {}): Agent =>
  ({ id, kind: "claude", workspaceId: "ws", state: "working", stateSince: 0, parentId: null, paneId: null, cwd: "/src/cmd", git: null, name: null, detail: null, lastMessage: null, spawn: { source: "user" }, native: {}, depth: 0, ...a }) as Agent;
const worker = (id: string, parentId: string, name: string, a: Partial<Agent> = {}) => agent(id, { parentId, name, spawn: { source: "claude-subagent", agentType: "Explore" }, ...a });

function print(agents: Agent[], panes: Pane[] = []): string[] {
  const lines: string[] = [];
  const log = vi.spyOn(console, "log").mockImplementation((s: string) => void lines.push(s));
  try {
    printTree(panes, agents, new Map([["ws", ws]]));
  } finally {
    log.mockRestore();
  }
  return lines;
}

describe("cmd ls", () => {
  it("lists workers by name and type, nested, with their detail", () => {
    const lines = print([
      agent("host0000", { paneId: "pane0000", name: "subagents", state: "done" }),
      worker("w1000000", "host0000", "Find the callers", { detail: "Reading tracker.ts" }),
      worker("w2000000", "w1000000", "Check the tests", { state: "done", lastMessage: "All 12 pass.\nNothing to fix." }),
      worker("w3000000", "host0000", "Build the UI", { state: "failed", detail: "API Error: 529", spawn: { source: "claude-subagent", agentType: "general-purpose" }, git: worktree, cwd: "/src/cmd-ui" }),
    ]);
    expect(lines).toEqual([
      "host0000 claude subagents [done] pane pane0000",
      "  w1000000 Find the callers (Explore) [working]  — Reading tracker.ts",
      "    w2000000 Check the tests (Explore) [done]  — All 12 pass. Nothing to fix.",
      "  w3000000 Build the UI (general-purpose) [failed]  on ui  — API Error: 529",
    ]);
  });

  it("a worker without a name goes by its type", () => {
    expect(print([agent("host0000", { paneId: "p" }), worker("w1000000", "host0000", "", { name: null, detail: null })])[1]).toBe("  w1000000 Explore [working]");
  });
});
