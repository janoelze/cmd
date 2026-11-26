// What the core tells about Claude's workers (docs/66) outside the tracker: the end of a
// worker's own transcript (transcript.tail, its detail sheet) and the workers under their
// host's terminal in the tools' `look`.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Agent, AppWindow, Pane, Workspace } from "@cmd/protocol";
import { transcriptTail } from "../src/search/tail.ts";
import { look, Refs } from "../src/tools/board.ts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-worker-tail-"));
const line = (o: object) => JSON.stringify({ isSidechain: true, agentId: "a1", timestamp: "2026-11-26T03:00:00.000Z", ...o });
const agent = (a: Partial<Agent> = {}): Agent =>
  ({ id: "w", kind: "claude", workspaceId: "ws", state: "working", stateSince: Date.now(), parentId: "host", paneId: null, cwd: "/src/cmd", name: "Find the callers", detail: null, lastMessage: null, spawn: { source: "claude-subagent", agentType: "Explore" }, native: {}, ...a }) as Agent;

describe("transcript.tail", () => {
  const file = path.join(dir, "agent-a1.jsonl");
  fs.writeFileSync(
    file,
    [
      line({ type: "user", message: { role: "user", content: "Find every caller of the tracker" } }),
      line({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Looking." }, { type: "tool_use", name: "Grep", input: { pattern: "tracker" } }] } }),
      line({ type: "user", message: { role: "user", content: [{ type: "tool_result", content: "a.ts\nb.ts" }] } }),
      line({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Two callers: a.ts and b.ts." }] } }),
    ].join("\n") + "\n",
  );

  it("reads a worker's own (sidechain) transcript as its steps", async () => {
    const entries = await transcriptTail(agent({ native: { transcriptPath: file } }));
    expect(entries.map((e) => e.role)).toEqual(["user", "assistant", "tool", "assistant"]);
    expect(entries[0]!.text).toBe("Find every caller of the tracker");
    expect(entries[2]!.text).toMatch(/^Grep: .*tracker/);
    expect(entries.at(-1)!.text).toBe("Two callers: a.ts and b.ts.");
  });

  it("keeps the last ones, and only whole lines of the file's end", async () => {
    expect((await transcriptTail(agent({ native: { transcriptPath: file } }), 1)).map((e) => e.text)).toEqual(["Two callers: a.ts and b.ts."]);
    const size = fs.statSync(file).size;
    const lastLine = fs.readFileSync(file, "utf8").trimEnd().split("\n").at(-1)!.length;
    // Starting inside the last-but-one line: that half line is dropped, not misread.
    expect((await transcriptTail(agent({ native: { transcriptPath: file } }), 40, lastLine + 20)).map((e) => e.text)).toEqual(["Two callers: a.ts and b.ts."]);
    expect(size).toBeGreaterThan(lastLine + 20);
  });

  it("nothing without a transcript of its own, or before it is written", async () => {
    expect(await transcriptTail(agent())).toEqual([]);
    expect(await transcriptTail(agent({ native: { transcriptPath: path.join(dir, "missing.jsonl") } }))).toEqual([]);
    expect(await transcriptTail(null)).toEqual([]);
  });
});

describe("look", () => {
  it("lists a terminal's workers under it, by name and type, nested", () => {
    const workspace = { id: "ws", name: "cmd", root: "/src/cmd", git: null, view: {} } as unknown as Workspace;
    const term = { id: "p1", workspaceId: "ws", kind: "terminal", title: "claude", createdAt: 0, updatedAt: 0, state: {} } as AppWindow;
    const pane = { id: "p1", cwd: "/src/cmd", git: null, agentId: "host", foreground: "claude", exitCode: null, attention: null } as unknown as Pane;
    const host = agent({ id: "host", parentId: null, paneId: "p1", name: "subagents", spawn: { source: "user" }, state: "done" });
    const w1 = agent({ id: "w1", detail: "Reading tracker.ts" });
    const w2 = agent({ id: "w2", parentId: "w1", name: "Check the tests", state: "done", lastMessage: "All pass." });
    const text = look({ workspace, windows: [term], panes: [pane], agents: [host, w1, w2], self: null }, new Refs());
    const lines = text.split("\n");
    expect(lines[1]).toMatch(/^w1 terminal "claude" · agent claude "subagents": done for /);
    expect(lines[2]).toMatch(/^ {2}worker "Find the callers" \(Explore\): working for \d+s · Reading tracker\.ts$/);
    expect(lines[3]).toMatch(/^ {4}worker "Check the tests" \(Explore\): done for \d+s · All pass\.$/);
  });
});
