// The Cockpit and the agents it starts (from Jan's first session with it): agent integration in
// its status (on, off and where to turn it on), a question on an agent's screen answered through
// an approval that says the answer in words, its `wait` without `reports`, and Home: no agents in
// the home folder itself, a scratch folder for throwaway tasks.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS, type CockpitItem, type Permission, type PermissionLevel, type Workspace } from "@cmd/protocol";
import type { AgentResult, AgentRun } from "../src/ai/backends.ts";
import { Core } from "../src/kernel/core.ts";
import { Approvals } from "../src/tools/approvals.ts";
import { homeFolder } from "../src/tools/agents.ts";
import { picked, questionHint, screenQuestion } from "../src/tools/questions.ts";
import { CockpitService } from "../src/cockpit/service.ts";
import { RULES } from "../src/cockpit/prompt.ts";
import { fakeFactory, type FakePty } from "./fake-pty.ts";
import { rmTemp } from "./tmp.ts";

const LEVELS = Object.fromEntries(PERMISSIONS.map((p) => [p.id, p.default])) as Record<Permission, PermissionLevel>;
const reply = (): AgentResult => ({ messages: [{ role: "assistant", content: "Done." }], usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 }, model: "test" });
type ToolItem = Extract<CockpitItem, { kind: "tool" }>;

/** Claude's folder check, as it draws it under a long echoed command. */
const TRUST = [
  "~ $ claude --session-id fd3ce758 'Task: try out working with Wikipedia. Use Wikipedia'\\''s p",
  "ublic REST API (https://en.wikipedia.org/api/rest_v1/page/summary/<title>) via curl.'",
  "╭──────────────────────────────────────────────────────────╮",
  "│ Do you trust the files in this folder?                   │",
  "│                                                          │",
  "│ /Users/jan                                               │",
  "│                                                          │",
  "│ Claude Code may read, write, or execute files contained  │",
  "│ in this directory.                                       │",
  "│                                                          │",
  "│ ❯ 1. Yes, I trust this folder                            │",
  "│   2. No, exit                                            │",
  "╰──────────────────────────────────────────────────────────╯",
  "  Enter to confirm · Esc to exit",
].join("\n");

describe("a question on an agent's screen", () => {
  it("is read from the bottom of the screen, framed or not", () => {
    const q = screenQuestion(TRUST)!;
    expect(q).toEqual({ question: "Do you trust the files in this folder?", options: ["Yes, I trust this folder", "No, exit"], selected: 0 });
    expect(picked(q, ["enter"])).toBe("Yes, I trust this folder");
    expect(picked(q, ["down", "enter"])).toBe("No, exit");
    expect(picked(q, ["down"])).toBeNull();
    expect(questionHint(q)).toMatch(/^It stopped at a question on its screen: “Do you trust the files in this folder\?” \(1\. Yes, I trust this folder \(marked\) \/ 2\. No, exit\)\. Answer it with type and keys/);
    expect(screenQuestion("~ $ ls\n1. a file\n2. another")).toBeNull(); // nothing marked: not a menu
  });
});

describe("Home", () => {
  it("takes no agent in the home folder itself; a scratch folder is made", () => {
    const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cmd-home-")));
    try {
      const b = { workspace: () => ({ home: true, root: home }) as Workspace };
      expect(() => homeFolder(b, home)).toThrow(/^this is the Home workspace: the person's home folder, not a project/);
      expect(() => homeFolder(b, path.join(home, "Documents"))).toThrow(/cmd-scratch/);
      homeFolder(b, path.join(home, "cmd-scratch", "wikipedia"));
      expect(fs.statSync(path.join(home, "cmd-scratch", "wikipedia")).isDirectory()).toBe(true);
    } finally {
      rmTemp(home);
    }
  });

  it("is in the prompt with the other rules from that session", () => {
    expect(RULES).toContain("Home is the person's home folder, not a project.");
    expect(RULES).toContain("answer it with `type` and `keys`");
    expect(RULES).toContain("Agents in cmd's terminals can use cmd's tools themselves");
    expect(RULES).toContain("Settings → AI & Agents → Setup");
  });
});

describe("the Cockpit with agents", () => {
  let dir: string;
  let core: Core;
  let ptys: FakePty[];
  let ws: Workspace;
  let turns: ((r: AgentRun) => Promise<void> | void)[];
  let runs: AgentRun[];
  let approvals: Approvals;
  let integration: boolean;
  let cp: CockpitService;

  beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cmd-cockpit-agents-")));
    const f = fakeFactory();
    ptys = f.ptys;
    core = new Core({ socketPath: "", dbPath: null, settingsPath: null, terminals: f.factory, pollMs: 0 });
    ws = (core.handlers["workspace.open"]({ path: dir }) as { workspace: Workspace }).workspace;
    turns = [];
    runs = [];
    integration = false;
    approvals = new Approvals(null, () => LEVELS);
    cp = new CockpitService({
      workspaces: () => core.workspaces.list().filter((w) => w.closedAt === null),
      call: (m, p) => core.call(m, p as never),
      agent: async (r) => {
        runs.push(r);
        await turns.shift()?.(r);
        return reply();
      },
      broadcast: () => {},
      integration: () => integration,
      db: null,
      approvals,
    });
  });
  afterEach(async () => {
    cp.dispose();
    await core.close();
    rmTemp(dir);
  });

  const idle = () => vi.waitFor(() => expect(cp.get().busy).toBe(false));
  const exec = (r: AgentRun, name: string, input: Record<string, unknown>, id = `${name}-${Math.random()}`) => r.exec({ id, name, input: { why: `doing ${name}`, ...input } });
  const tool = (id: string) => cp.get().items.find((i): i is ToolItem => i.kind === "tool" && i.id === id)!;

  it("says in its status whether agents have cmd's tools, and when that changes", async () => {
    cp.send("what's going on?");
    await idle();
    expect(String(runs[0]!.messages.at(-1)!.content)).toContain("The workspaces now:\n- Agent integration is off: agents in cmd's terminals can't use cmd's windows or tools (no browser pages, no reading other terminals). The person turns it on in Settings → AI & Agents → Setup; you can't change settings.");
    integration = true;
    cp.send("and now?");
    await idle();
    expect(String(runs[1]!.messages.at(-1)!.content)).toContain("Changed since your last turn:\n- Agent integration is on: agents in cmd's terminals have cmd's tools (the \"cmd\" MCP server: look, read, open, page, wait…)");
  });

  it("answers a question on an agent's screen through an approval that says the answer", async () => {
    const w = await core.call("window.open", { kind: "terminal", input: { cwd: dir }, workspaceId: ws.id });
    core.agents.ingestHook(w!.id, "claude", "SessionStart", { cwd: dir });
    ptys.at(-1)!.output(TRUST.replace(/\n/g, "\r\n"));
    turns.push(async (r) => {
      const ref = /(w\d+) terminal/.exec((await exec(r, "look", { workspace: ws.name })).output)![1]!;
      const typed = exec(r, "type", { ref, keys: ["enter"] }, "q1");
      await vi.waitFor(() => expect(tool("q1").state).toBe("waiting"));
      approvals.answer(ws.id, "q1", { allow: true, scope: "once" });
      await typed;
    });
    cp.send("it's stuck at the trust check: yes");
    await idle();
    expect(tool("q1")).toMatchObject({ state: "done", ask: "Answer Claude's question: Yes, I trust this folder", exact: "Do you trust the files in this folder?\n→ Yes, I trust this folder  (⏎)" });
    await vi.waitFor(() => expect(ptys.at(-1)!.written.join("")).toContain("\r"));
  });

  it("offers wait without reports (its news come by themselves), and starts no agent in Home itself", async () => {
    const home = core.workspaces.home();
    const outs: { output: string; isError?: boolean }[] = [];
    turns.push(async (r) => void outs.push(await exec(r, "agent", { do: "start", prompt: "summarise Wikipedia", workspace: home.name })));
    cp.send("start an agent on Wikipedia");
    await idle();
    const wait = runs[0]!.tools.find((t) => t.name === "wait")!;
    const until = (wait.schema as { properties: { until: { enum: string[] } } }).properties.until.enum;
    expect(until).toEqual(["done", "prompt", "text"]);
    expect(wait.description).not.toContain("`reports`");
    expect(outs[0]).toMatchObject({ isError: true, output: expect.stringMatching(/^this is the Home workspace/) });
    expect(core.agents.list()).toEqual([]);
  });
});
