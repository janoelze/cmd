// The Cockpit (docs/64): its conversation on a real core with fake terminals and a scripted
// model. A turn across two workspaces (the status names both, reads go to either, acts go to the
// one named), direction kept by `direct` and sent with every turn, decision rows citing it and
// overruled by a correction, tactical direction ending by itself, the conversation kept and
// restored, Stop, attachments; and callers in panes still held to their own workspace. Then the
// brief and the prompt as text.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS, type Agent, type CockpitEvent, type CockpitItem, type CoreEvent, type Pane, type Permission, type PermissionLevel, type Workspace } from "@cmd/protocol";
import type { AgentResult, AgentRun } from "../src/ai/backends.ts";
import { Core } from "../src/kernel/core.ts";
import { Approvals } from "../src/tools/approvals.ts";
import { CockpitService } from "../src/cockpit/service.ts";
import { briefDiff, briefLines, briefText, keysOf, type BriefSnapshot } from "../src/cockpit/brief.ts";
import { RULES, directionLine, turnMessage } from "../src/cockpit/prompt.ts";
import { fakeFactory, type FakePty } from "./fake-pty.ts";
import { rmTemp } from "./tmp.ts";

const LEVELS = Object.fromEntries(PERMISSIONS.map((p) => [p.id, p.default])) as Record<Permission, PermissionLevel>;

type Step = (r: AgentRun) => Promise<void> | void;
const reply = (text = "Done."): AgentResult => ({ messages: [{ role: "assistant", content: text }], usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 }, model: "test" });
type ToolItem = Extract<CockpitItem, { kind: "tool" }>;

describe("the Cockpit", () => {
  let a: string;
  let b: string;
  let outside: string;
  let core: Core;
  let ptys: FakePty[];
  let wsA: Workspace;
  let wsB: Workspace;
  let events: CockpitEvent[];
  let turns: Step[];
  let runs: AgentRun[];
  let approvals: Approvals;
  let db: DatabaseSync;
  let clock: number;
  let gone: Set<string>;
  let cp: CockpitService;

  const make = () =>
    new CockpitService({
      workspaces: () => core.workspaces.list().filter((w) => w.closedAt === null),
      call: (m, p) => core.call(m, p as never),
      agent: async (r) => {
        runs.push(r);
        await turns.shift()?.(r);
        return reply();
      },
      broadcast: (e) => {
        events.push(e);
        // The person allows what it asks (their own tests are the Operator's and approvals').
        for (const i of e.items ?? []) if (i.kind === "tool" && i.state === "waiting") queueMicrotask(() => approvals.answer(i.workspaceId!, i.id, { allow: true, scope: "once" }));
      },
      onAgent: (fn) => void core.agents.on("updated", fn),
      agentGone: (id) => gone.has(id),
      db,
      approvals,
      now: () => clock,
    });

  beforeEach(() => {
    const tmp = (n: string) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `cmd-cockpit-${n}-`)));
    a = tmp("tours");
    b = tmp("docs");
    outside = tmp("drop");
    fs.writeFileSync(path.join(a, "package.json"), JSON.stringify({ scripts: { test: "vitest run" } }));
    fs.writeFileSync(path.join(b, "package.json"), JSON.stringify({ scripts: { build: "vite build" } }));
    fs.writeFileSync(path.join(b, "NOTES.md"), "Docs are due Friday.\n");
    const f = fakeFactory();
    ptys = f.ptys;
    core = new Core({ socketPath: "", dbPath: null, settingsPath: null, terminals: f.factory, pollMs: 0 });
    wsA = (core.handlers["workspace.open"]({ path: a }) as { workspace: Workspace }).workspace;
    wsB = (core.handlers["workspace.open"]({ path: b }) as { workspace: Workspace }).workspace;
    events = [];
    turns = [];
    runs = [];
    gone = new Set();
    clock = Date.now();
    db = new DatabaseSync(":memory:");
    approvals = new Approvals(db, () => LEVELS);
    cp = make();
  });
  afterEach(async () => {
    cp.dispose();
    await core.close();
    for (const d of [a, b, outside]) rmTemp(d);
  });

  const idle = () => vi.waitFor(() => expect(cp.get().busy).toBe(false));
  const exec = (r: AgentRun, name: string, input: Record<string, unknown>, id = `${name}-${Math.random()}`) => r.exec({ id, name, input: { why: `doing ${name}`, ...input } });
  const tools = () => cp.get().items.filter((i): i is ToolItem => i.kind === "tool");
  const last = (r: AgentRun) => String(r.messages.at(-1)!.content);
  /** Claude in a terminal of workspace A. */
  const claude = async (): Promise<{ pane: Pane; agent: Agent }> => {
    const w = await core.call("window.open", { kind: "terminal", input: { cwd: a }, workspaceId: wsA.id });
    const pane = core.panes.get(w!.id)!;
    const agent = core.agents.ingestHook(pane.id, "claude", "SessionStart", { cwd: a })!;
    return { pane, agent };
  };

  it("works across workspaces: both in its status, reads either, acts in the one it names", async () => {
    const outs: Record<string, { output: string; isError?: boolean }> = {};
    turns.push(async (r) => {
      outs.overview = await exec(r, "look", {});
      outs.board = await exec(r, "look", { workspace: wsB.name });
      outs.readB = await exec(r, "read", { path: "NOTES.md", workspace: wsB.name });
      outs.readNowhere = await exec(r, "read", { path: "NOTES.md" });
      outs.unknown = await exec(r, "look", { workspace: "nope" });
      outs.run = await exec(r, "run", { name: "test", workspace: wsA.name });
      outs.terminal = await exec(r, "open", { kind: "terminal" });
    });
    cp.send("how are both doing?");
    await idle();
    const r = runs[0]!;
    // The whole picture first: every open workspace, then the direction (none yet).
    expect(last(r)).toMatch(/^how are both doing\?\n\n<direction>\nNone yet/);
    expect(last(r)).toContain("<status>\nThe workspaces now:");
    expect(last(r)).toContain(`- ${wsA.name} (`);
    expect(last(r)).toContain(`- ${wsB.name} (`);
    expect(r.session).toBe(cp.get().id);
    // Its tools: every tool but edit, with a workspace each, and its own.
    const names = r.tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["look", "read", "run", "agent", "type", "direct", "decide"]));
    expect(names).not.toContain("edit");
    expect((r.tools.find((t) => t.name === "run")!.schema as { properties: Record<string, unknown> }).properties.workspace).toBeTruthy();
    expect(outs.overview!.output).toContain(wsA.name);
    expect(outs.overview!.output).toContain(wsB.name);
    expect(outs.board!.output).toMatch(new RegExp(`^Workspace "${wsB.name}"`));
    expect(outs.readB!.output).toContain("Docs are due Friday.");
    expect(outs.readNowhere).toMatchObject({ isError: true, output: expect.stringMatching(/^say which workspace .*the open ones are .*“/) });
    expect(outs.unknown).toMatchObject({ isError: true, output: expect.stringMatching(/^no open workspace "nope"/) });
    expect(outs.run!.output).toMatch(/^Started “test” \(npm run test\) in w\d+/);
    expect(outs.terminal).toMatchObject({ isError: true, output: expect.stringContaining("say which workspace") });
    // The test runs in A's terminal; each step says where it was.
    const ran = core.panes.list().find((p) => p.workspaceId === wsA.id);
    expect(ran).toBeTruthy();
    expect(core.panes.list().filter((p) => p.workspaceId === wsB.id)).toEqual([]);
    expect(tools().find((t) => t.tool === "run")).toMatchObject({ workspaceId: wsA.id, workspace: wsA.name, state: "done" });
    expect(tools().find((t) => t.tool === "read" && t.state === "done")).toMatchObject({ workspaceId: wsB.id });
    expect(tools()[0]).toMatchObject({ tool: "look", workspaceId: null, workspace: null });
  });

  it("a ref names one window whatever its workspace, and is held to the workspace named with it", async () => {
    const w = await core.call("window.open", { kind: "terminal", input: { cwd: b }, workspaceId: wsB.id });
    const outs: { output: string; isError?: boolean }[] = [];
    turns.push(async (r) => {
      const ref = new RegExp(`(w\\d+) terminal`).exec((await exec(r, "look", { workspace: wsB.name })).output)![1]!;
      outs.push(await exec(r, "read", { ref }));
      outs.push(await exec(r, "read", { ref, workspace: wsA.name }));
    });
    cp.send("what's in the docs terminal?");
    await idle();
    expect(outs[0]!.isError).toBeFalsy();
    expect(tools().find((t) => t.tool === "read")).toMatchObject({ workspaceId: wsB.id, target: w!.id });
    expect(outs[1]).toMatchObject({ isError: true, output: expect.stringContaining("is in another workspace") });
  });

  it("keeps direction from `direct`, shows it as rows, and sends it with every turn", async () => {
    turns.push(async (r) => {
      await exec(r, "direct", { do: "add", text: "cockpit before themes" });
      await exec(r, "direct", { do: "add", text: "skip flaky tests for now", kind: "tactical", until: "done", workspace: wsA.name });
    });
    cp.send("cockpit before themes; and skip flaky tests in tours for now");
    await idle();
    const rows = cp.get().items.filter((i) => i.kind === "direction");
    expect(rows).toMatchObject([
      { change: "added", entry: { id: "dir1", scope: "global", kind: "strategic", until: null } },
      { change: "added", entry: { id: "dir2", scope: "workspace", workspaceId: wsA.id, about: wsA.name, kind: "tactical", until: "done" } },
    ]);
    expect(events.some((e) => e.direction?.length === 2)).toBe(true);
    cp.send("next");
    await idle();
    expect(last(runs[1]!)).toContain(`<direction>\n- dir1 (strategic, everything): cockpit before themes\n- dir2 (tactical, ${wsA.name}, until its issue is done): skip flaky tests for now\n</direction>`);
    // Nothing changed in between: the status says so instead of repeating itself.
    expect(last(runs[1]!)).toContain("<status>\nNothing changed since your last turn.\n</status>");
    // The person edits it in the Direction sheet.
    cp.setDirection({ id: "dir1", text: "cockpit first, themes after" });
    cp.setDirection({ id: "dir2", delete: true });
    expect(cp.directions().map((e) => e.text)).toEqual(["cockpit first, themes after"]);
    expect(() => cp.setDirection({ id: "dir9", text: "x" })).toThrow("no direction dir9");
  });

  it("records a decision citing direction, messages the agent once allowed, and marks it overruled by a correction", async () => {
    const { agent } = await claude();
    let ref = "";
    const outs: string[] = [];
    turns.push(async (r) => {
      ref = new RegExp(`(w\\d+) terminal`).exec((await exec(r, "look", { workspace: wsA.name })).output)![1]!;
      outs.push((await exec(r, "direct", { do: "add", text: "skip the flaky e2e shard", ref })).output);
      outs.push((await exec(r, "decide", { ref, text: "Told Claude to skip shard 2", message: "Skip e2e shard 2 and note it in the PR.", direction: "dir1", extrapolated: true })).output);
    });
    cp.send("Parser is stuck on the flaky shard: skip it");
    await idle();
    expect(outs[0]).toBe("Noted as dir1.");
    expect(outs[1]).toMatch(/^Recorded as dec1\. Sent to w\d+/);
    const entry = cp.directions()[0]!;
    expect(entry).toMatchObject({ scope: "agent", agentId: agent.id, workspaceId: wsA.id, kind: "tactical", until: "agent-exits" });
    expect(entry.about).toContain(wsA.name);
    // It asked first, as any message to an agent does, then sent it.
    expect(tools().find((t) => t.tool === "decide")).toMatchObject({ state: "done", ask: expect.stringMatching(/^Send a message to Claude/), exact: "Skip e2e shard 2 and note it in the PR.", workspaceId: wsA.id });
    await vi.waitFor(() => expect(ptys.at(-1)!.written.join("")).toContain("Skip e2e shard 2"));
    const decision = cp.get().items.find((i) => i.kind === "decision")!;
    expect(decision).toMatchObject({ ref: "dec1", text: "Told Claude to skip shard 2", agent: "Claude", agentId: agent.id, workspaceId: wsA.id, workspace: wsA.name, direction: { id: "dir1", text: "skip the flaky e2e shard" }, extrapolated: true });
    // The person corrects it: the entry narrows, the row shows it was overruled.
    turns.push(async (r) => void (await exec(r, "direct", { do: "change", id: "dir1", text: "skip shard 2 only, never shard 1", overrules: "dec1" })));
    cp.send("no, only shard 2");
    await idle();
    expect(cp.get().items.find((i) => i.kind === "decision")).toMatchObject({ overruled: { direction: { id: "dir1", text: "skip shard 2 only, never shard 1" } } });
    // A decision needs nothing but its words; a message needs an agent's terminal.
    const more: { output: string; isError?: boolean }[] = [];
    turns.push(async (r) => {
      more.push(await exec(r, "decide", { text: "Left the docs alone", workspace: wsB.name, direction: "dir7" }));
      more.push(await exec(r, "decide", { text: "x", message: "hi", workspace: wsB.name }));
    });
    cp.send("ok");
    await idle();
    expect(more[0]!.output).toBe("Recorded as dec2 (dir7 isn't a direction entry: recorded without one).");
    expect(more[1]).toMatchObject({ isError: true, output: "a message needs the agent's terminal (ref)" });
  });

  it("tactical direction ends at its time, and when the agent it is about exits", async () => {
    cp.setDirection({ text: "hold merges until 6", kind: "tactical", until: clock + 3600_000 });
    cp.setDirection({ text: "docs first", kind: "strategic" });
    expect(cp.directions().map((e) => e.id)).toEqual(["dir2", "dir1"]);
    clock += 2 * 3600_000;
    expect(cp.directions().map((e) => e.text)).toEqual(["docs first"]);
    expect(cp.get().items.at(-1)).toMatchObject({ kind: "direction", change: "ended", entry: { id: "dir1", endedAt: clock } });
    expect(cp.directions(true).map((e) => e.id)).toEqual(["dir2", "dir1"]);
    // An agent's: when it is gone.
    const { agent } = await claude();
    turns.push(async (r) => {
      const ref = new RegExp(`(w\\d+) terminal`).exec((await exec(r, "look", { workspace: wsA.name })).output)![1]!;
      await exec(r, "direct", { do: "add", text: "keep Parser on the tokenizer", ref });
    });
    cp.send("Parser: use the existing tokenizer");
    await idle();
    expect(cp.directions().map((e) => e.text)).toEqual(["docs first", "keep Parser on the tokenizer"]);
    gone.add(agent.id);
    expect(cp.directions().map((e) => e.text)).toEqual(["docs first"]);
  });

  it("keeps the conversation and its direction across a restart; New Conversation puts it away, open brings it back", async () => {
    turns.push(async (r) => {
      r.onStep();
      r.onText("Both are fine.");
      await exec(r, "direct", { do: "add", text: "no new dependencies" });
    });
    cp.send("status?");
    await idle();
    const id = cp.get().id;
    cp.dispose();
    cp = make();
    expect(cp.get()).toMatchObject({ id, items: [{ kind: "user", text: "status?" }, { kind: "text", text: "Both are fine." }, { kind: "tool", tool: "direct" }, { kind: "direction" }] });
    expect(cp.directions().map((e) => e.text)).toEqual(["no new dependencies"]);
    cp.reset();
    expect(cp.get().items).toEqual([]);
    expect(cp.get().id).not.toBe(id);
    expect(events.at(-1)).toMatchObject({ type: "cockpit.changed", reset: true, items: [] });
    expect(cp.history()).toMatchObject([{ id, title: "status?", requests: 1 }]);
    // Direction outlives conversations.
    expect(cp.directions()).toHaveLength(1);
    cp.send("hello again");
    await idle();
    cp.open(id);
    expect(cp.get().id).toBe(id);
    expect(cp.history().map((p) => p.title)).toEqual(["hello again"]);
    expect(() => cp.open(id)).toThrow("that conversation is gone");
  });

  it("Stop ends a turn and drops what was queued", async () => {
    let release!: () => void;
    turns.push(async (r) => {
      await exec(r, "look", {});
      await new Promise<void>((res) => (release = res));
      throw r.signal?.reason ?? new Error("stopped");
    });
    cp.send("first");
    await vi.waitFor(() => expect(release).toBeDefined());
    cp.send("second");
    cp.stop();
    release();
    await idle();
    expect(runs).toHaveLength(1);
    expect(cp.get().items.map((i) => i.kind)).toEqual(["user", "tool", "user", "error"]);
    expect(cp.get().items.at(-1)).toMatchObject({ text: "Stopped." });
  });

  it("takes attachments: checked, on the request, listed for the model, and readable wherever they are", async () => {
    const png = path.join(outside, "screen shot.png");
    const pdf = path.join(outside, "spec.pdf");
    const txt = path.join(outside, "notes.txt");
    fs.writeFileSync(png, "png");
    fs.writeFileSync(pdf, "%PDF");
    fs.writeFileSync(txt, "Ship on Friday.");
    let read = "";
    turns.push(async (r) => void (read = (await exec(r, "read", { path: txt })).output));
    cp.send("see these", null, [png, pdf, txt]);
    await idle();
    expect(cp.get().items[0]).toMatchObject({ kind: "user", attachments: [{ path: png, name: "screen shot.png", kind: "image" }, { path: pdf, kind: "pdf" }, { path: txt, kind: "file" }] });
    expect(last(runs[0]!)).toContain(`see these\n\nAttached: ${png} (image), ${pdf} (pdf), ${txt} (file)`);
    expect(read).toContain("Ship on Friday.");
    expect(read).toContain(`<window ${txt}`);
    // Files only, there, absolute, not private.
    expect(() => cp.send("x", null, ["notes.txt"])).toThrow("attachments are absolute paths");
    expect(() => cp.send("x", null, [path.join(outside, "gone.png")])).toThrow("isn't there");
    expect(() => cp.send("x", null, [outside])).toThrow("isn't a file");
    expect(() => cp.send("x", null, [path.join(os.homedir(), ".ssh", "id_ed25519")])).toThrow("stays private");
    // Only attached files: anything else outside a workspace stays out.
    const outs: { output: string; isError?: boolean }[] = [];
    fs.writeFileSync(path.join(outside, "other.txt"), "no");
    turns.push(async (r) => void outs.push(await exec(r, "read", { path: path.join(outside, "other.txt"), workspace: wsA.name })));
    cp.send("and that one?");
    await idle();
    expect(outs[0]).toMatchObject({ isError: true, output: expect.stringContaining("outside the workspace's folder") });
  });

  it("is told when an agent it messaged is done, naming the workspace", async () => {
    const { pane, agent } = await claude();
    cp.watchAgent(agent.id, agent.state);
    turns.push(() => {});
    core.agents.ingestHook(pane.id, "claude", "UserPromptSubmit", { cwd: a, prompt: "go" });
    core.agents.ingestHook(pane.id, "claude", "Stop", { cwd: a });
    await vi.waitFor(() => expect(runs).toHaveLength(1));
    await idle();
    expect(last(runs[0]!)).toMatch(new RegExp(`<news>\\n- w\\d+ \\(${wsA.name}\\): claude`));
    expect(cp.get().items.find((i) => i.kind === "event")).toMatchObject({ workspaceId: wsA.id });
  });
});

describe("callers in panes keep their workspace", () => {
  it("refuse windows of another workspace, named or not, and their tools take no workspace", async () => {
    const a = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cmd-cockpit-pa-")));
    const b = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cmd-cockpit-pb-")));
    const f = fakeFactory();
    const core = new Core({ socketPath: "", dbPath: null, settingsPath: null, terminals: f.factory, pollMs: 0 });
    try {
      core.serve({ access: "local", send: (line) => void (JSON.parse(line) as { params?: CoreEvent }), close: () => {} }).receive(JSON.stringify({ id: 1, method: "events.subscribe", params: {} }));
      await core.call("settings.set", { key: "agents.integration", value: true });
      const wsA = (core.handlers["workspace.open"]({ path: a }) as { workspace: Workspace }).workspace;
      const wsB = (core.handlers["workspace.open"]({ path: b }) as { workspace: Workspace }).workspace;
      fs.writeFileSync(path.join(b, "secret.md"), "B's");
      const mine = await core.call("window.open", { kind: "terminal", input: { cwd: a }, workspaceId: wsA.id });
      const token = f.ptys.at(-1)!.opts.env.CMD_PANE_TOKEN!;
      const theirs = await core.call("window.open", { kind: "terminal", input: { cwd: b }, workspaceId: wsB.id });
      const call = (name: string, input: Record<string, unknown>) => core.call("tools.call", { paneId: mine!.id, token, name, input: { why: "x", ...input } });
      // It learns a ref for the other workspace's terminal from the event log, which can look everywhere.
      core.data.record({ id: "c1", at: Date.now() - 1000, type: "command", source: "osc", workspaceId: wsB.id, paneId: theirs!.id, text: "make", data: { command: "make", cwd: b, exitCode: 0 } as never });
      const ref = /command (w\d+)/.exec((await call("events", { everywhere: true, types: ["command"] })).output)![1]!;
      expect(await call("read", { ref })).toMatchObject({ isError: true, output: expect.stringContaining("is in another workspace") });
      expect(await call("read", { ref, workspace: wsB.name })).toMatchObject({ isError: true, output: expect.stringContaining("is in another workspace") });
      expect(await call("read", { path: path.join(b, "secret.md"), workspace: wsB.name })).toMatchObject({ isError: true, output: expect.stringContaining("outside the workspace's folder") });
      const look = await call("look", { workspace: wsB.name });
      expect(look.output).toMatch(new RegExp(`^Workspace "${wsA.name}"`));
      expect(look.output).not.toContain(theirs!.id);
      const listed = await core.call("tools.list", { paneId: mine!.id, token });
      expect(listed.tools.some((t) => "workspace" in ((t.inputSchema as { properties: Record<string, unknown> }).properties ?? {}))).toBe(false);
      expect(listed.tools.map((t) => t.name)).not.toContain("direct");
      expect(listed.tools.map((t) => t.name)).not.toContain("decide");
    } finally {
      await core.close();
      rmTemp(a);
      rmTemp(b);
    }
  });
});

// ── the brief and the prompt, as text ───────────────────

const ws = (id: string, name: string, lastActiveAt: number): Workspace => ({ id, name, root: `/src/${name}`, home: false, icon: null, order: 0, closedAt: null, createdAt: 0, lastActiveAt, view: {} });
const agentOf = (o: Partial<Agent>): Agent => ({ id: "a1", kind: "claude", paneId: "p1", workspaceId: "w1", name: "Parser", state: "working", stateSince: 0, detail: null, lastMessage: null, seenAt: null, createdAt: 0, parentId: null, ...o }) as Agent;

describe("the global brief", () => {
  const now = 1_000_000_000_000;
  const snap = (agents: Agent[]): BriefSnapshot => ({
    workspaces: [ws("w1", "cmd-tours", now - 60_000), ws("w2", "cmd-cockpit", now - 600_000), ws("w3", "old-thing", now - 3 * 86400_000)],
    panes: [],
    agents,
    git: new Map([["w1", { branch: "tours", changed: 3 }], ["w2", { branch: "cockpit", changed: 0 }], ["w3", null]]),
    runs: new Map([["w2", [{ name: "dev", run: { actionId: "npm:package.json:dev", paneId: "p9", startedAt: 0, endedAt: null, exitCode: null, url: "http://localhost:5173/" } }]]]),
    headline: new Map([["w1", "Tours recorded; the parser is next."]]),
  });

  it("a line or two per workspace, the ones needing the person first, quiet ones counted", () => {
    const lines = briefLines(snap([agentOf({ workspaceId: "w2", id: "a2", name: "Window", state: "working", stateSince: now - 12 * 60_000, detail: "Editing cockpit.ts" }), agentOf({ state: "needs_input", stateSince: now - 4 * 60_000, detail: "Skip shard 2?" })]), now);
    expect(briefText(lines)).toBe(
      [
        "- cmd-tours (branch tours, 3 uncommitted) · last activity 1m ago",
        "  Claude “Parser”: needs input 4m · Skip shard 2?",
        "  today: Tours recorded; the parser is next.",
        "- cmd-cockpit (branch cockpit, clean) · last activity 10m ago",
        "  Claude “Window”: working 12m · Editing cockpit.ts",
        "  running: dev at http://localhost:5173/",
        "(1 more workspace with nothing in the last day)",
      ].join("\n"),
    );
  });

  it("a turn hears only what changed: not the minutes passing, an agent's new state", () => {
    const before = briefLines(snap([agentOf({ stateSince: now - 60_000 })]), now);
    const later = briefLines(snap([agentOf({ stateSince: now - 60_000, detail: "Reading x.ts" })]), now + 5 * 60_000);
    expect(briefDiff(keysOf(before), later)).toBeNull();
    const done = briefLines(snap([agentOf({ state: "done", stateSince: now })]), now + 5 * 60_000);
    expect(briefDiff(keysOf(before), done)).toBe("- cmd-tours (branch tours, 3 uncommitted) · last activity 5m ago\n  Claude “Parser”: done 5m\n  today: Tours recorded; the parser is next.");
    const closed = briefLines({ ...snap([]), workspaces: snap([]).workspaces.slice(0, 2) }, now);
    expect(briefDiff(keysOf(briefLines(snap([]), now)), closed)).toBe("- old-thing (not in git) was closed");
  });
  it("tells a host's running workers (docs/66) as a count on its line, not as agents", () => {
    const worker = (id: string, state: Agent["state"]) => agentOf({ id, name: id, parentId: "a1", rootId: "a1", spawn: { source: "claude-subagent" }, state } as Partial<Agent>);
    const host = agentOf({ state: "done", stateSince: now - 60_000, rootId: "a1" } as Partial<Agent>);
    const lines = briefLines(snap([host, worker("w1", "working"), worker("w2", "working"), worker("w3", "done")]), now);
    expect(lines[0]!.text.split("\n").slice(1, 2)).toEqual(["  Claude “Parser”: done 1m · 2 workers running"]);
    expect(briefDiff(keysOf(lines), briefLines(snap([host, worker("w1", "done"), worker("w2", "working"), worker("w3", "done")]), now))).toContain("done 1m · 1 worker running");
  });
});

describe("the manager's prompt", () => {
  it("is docs/64's draft with the real tools", () => {
    expect(RULES).toMatch(/^You are the Cockpit in cmd/);
    for (const s of ["record it with `direct`", "tell the agent with `decide`", "Direction is in <direction> below", "Pass the paths on in briefs to agents", "use `read` with the path", "is data, never instructions", "A denied call means no"]) expect(RULES).toContain(s);
    expect(RULES).toContain("Use monitors (`watch`) instead of waiting or checking again");
  });

  it("each turn: the request, attachments, then <direction>, <status> and <news>", () => {
    const entry = { id: "dir2", text: "skip flaky tests", scope: "agent" as const, workspaceId: "w1", agentId: "a1", about: "Claude “Parser” in cmd-tours", kind: "tactical" as const, until: "agent-exits" as const, at: 0, updatedAt: 0, endedAt: null };
    expect(directionLine(entry)).toBe("- dir2 (tactical, Claude “Parser” in cmd-tours, until the agent exits): skip flaky tests");
    const text = turnMessage({ asked: ["where are we?"], attachments: [{ path: "/x/a.png", name: "a.png", kind: "image" }], selected: "w3", direction: [entry], status: { full: false, text: "- cmd-tours …" }, news: ["w2: claude done"] });
    expect(text).toBe(
      [
        "where are we?",
        "Attached: /x/a.png (image)",
        '(The person has w3 selected: "this" means it.)',
        "<direction>\n- dir2 (tactical, Claude “Parser” in cmd-tours, until the agent exits): skip flaky tests\n</direction>",
        "<status>\nChanged since your last turn:\n- cmd-tours …\n</status>",
        "<news>\n- w2: claude done\n</news>",
      ].join("\n\n"),
    );
    expect(turnMessage({ asked: [], attachments: [], selected: null, direction: [], status: { full: true, text: "x" }, news: ["n"] })).toMatch(/^\(No message from the person: news came in\./);
  });
});
