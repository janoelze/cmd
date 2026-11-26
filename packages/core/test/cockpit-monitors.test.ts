// The Cockpit's monitors (docs/64, Monitors): each trigger on its own with a fake clock and
// events (a time, every with and without something new, an agent's state, a command ending,
// output, an event in the log, what it started reporting back), fires gathered into one batch,
// kept across a restart, cancelled, and the budget (wake-ups an hour, tokens a day, told once,
// resumed). Then on a real core with a scripted model: `watch` sets one, it fires into a row and
// a turn carrying its note, and a hold keeps the news for the person's next message.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS, type Agent, type CockpitMonitor, type CockpitMonitors, type DataEvent, type Pane, type Permission, type PermissionLevel, type Workspace } from "@cmd/protocol";
import type { AgentResult, AgentRun } from "../src/ai/backends.ts";
import { Core } from "../src/kernel/core.ts";
import { Approvals } from "../src/tools/approvals.ts";
import { CockpitService } from "../src/cockpit/service.ts";
import { Monitors, type Fire, type MonitorDeps } from "../src/cockpit/monitors.ts";
import { fakeFactory } from "./fake-pty.ts";
import { rmTemp } from "./tmp.ts";

const MIN = 60_000;
const T0 = new Date(2026, 10, 26, 12, 0, 0).getTime();

const agentOf = (o: Partial<Agent>): Agent => ({ id: "a1", kind: "claude", paneId: "p1", workspaceId: "w1", name: "Parser", state: "working", stateSince: 0, detail: null, lastMessage: null, seenAt: null, createdAt: 0, parentId: null, ...o }) as Agent;
const event = (o: Partial<DataEvent>): DataEvent => ({ seq: 1, id: "e1", at: T0, type: "command", source: "osc", workspaceId: "w1", text: "pnpm test", data: { exitCode: 1 }, ...o }) as DataEvent;

describe("monitors", () => {
  let clock: number;
  let fired: Fire[][];
  let held: string[];
  let resumed: number;
  let changes: CockpitMonitors[];
  let agents: Map<string, Agent>;
  let screens: Map<string, string>;
  let limits: { wakeups: number; tokens: number };
  let db: DatabaseSync;
  let m: Monitors;

  const deps = (o: Partial<MonitorDeps> = {}): MonitorDeps => ({
    db,
    now: () => clock,
    limits: () => limits,
    agent: (id) => agents.get(id) ?? null,
    pane: (id) => ({ id, title: "tests", agentId: null }) as unknown as Pane,
    screen: async (id) => screens.get(id) ?? "",
    workspaceName: (id) => (id === "w1" ? "cmd-tours" : "other"),
    textMatches: () => false,
    fire: (f) => void fired.push(f),
    held: (t) => void held.push(t),
    resume: () => void resumed++,
    changed: (x) => void changes.push(x),
    waiting: () => 2,
    gatherMs: 0,
    ...o,
  });
  const add = (trigger: CockpitMonitor["trigger"], o: Partial<CockpitMonitor> = {}) =>
    m.add({ trigger, label: "x", note: "check it", workspaceId: null, at: clock, until: clock + 24 * 60 * MIN, times: 1, next: null, ...o });
  const flat = () => fired.flat().map((f) => `${f.monitor.id}: ${f.fired}`);

  beforeEach(() => {
    clock = T0;
    fired = [];
    held = [];
    resumed = 0;
    changes = [];
    agents = new Map();
    screens = new Map();
    limits = { wakeups: 12, tokens: 2_000_000 };
    db = new DatabaseSync(":memory:");
    m = new Monitors(deps());
  });
  afterEach(() => m.dispose());

  it("after: fires once its time came, then ends", () => {
    add({ kind: "timer", after: 15 * MIN }, { next: clock + 15 * MIN });
    clock += 14 * MIN;
    m.tick();
    expect(fired).toEqual([]);
    clock += 2 * MIN;
    m.tick();
    expect(flat()).toEqual(["m1: 15 min passed"]);
    expect(fired[0]![0]!.detail).toBe("its time came");
    expect(m.list().monitors).toEqual([]);
  });

  it("every: always without a workspace; with one, only when something happened there since", () => {
    add({ kind: "timer", every: 10 * MIN }, { next: clock + 10 * MIN, times: null });
    add({ kind: "timer", every: 10 * MIN, workspaceId: "w1" }, { next: clock + 10 * MIN, times: null, workspaceId: "w1" });
    clock += 10 * MIN;
    m.tick();
    expect(flat()).toEqual(["m1: every 10 min"]);
    // Something in another workspace, and the Cockpit's own steps, are nothing new for m2.
    m.event(event({ workspaceId: "w2" }));
    m.event(event({ type: "cockpit.turn" }));
    m.event(event({ type: "tool.call", data: { caller: "Cockpit" } }));
    clock += 10 * MIN;
    m.tick();
    expect(flat()).toEqual(["m1: every 10 min", "m1: every 10 min"]);
    m.event(event({ type: "git.commit", text: "Fix the parser" }));
    clock += 10 * MIN;
    m.tick();
    expect(flat().slice(2)).toEqual(["m1: every 10 min", "m2: every 10 min"]);
    expect(m.list().monitors.map((x) => [x.id, x.fired, x.next])).toEqual([["m1", 3, T0 + 40 * MIN], ["m2", 1, T0 + 40 * MIN]]);
  });

  it("an agent: a change into one of its states fires; exiting always fires and ends it", () => {
    agents.set("a1", agentOf({ state: "working" }));
    add({ kind: "agent", agentId: "a1", states: ["done", "needs_input"] }, { times: 5 });
    m.agentChanged(agentOf({ state: "working", detail: "Reading" }));
    m.agentChanged(agentOf({ state: "idle" }));
    m.agentChanged(agentOf({ state: "needs_input", detail: "Skip shard 2?" }));
    m.agentChanged(agentOf({ state: "needs_input", detail: "Skip shard 2?" }));
    expect(flat()).toEqual(["m1: Claude “Parser” is needs input"]);
    expect(fired[0]![0]!.detail).toBe("Claude “Parser” is needs_input: Skip shard 2?");
    m.agentChanged(agentOf({ state: "exited" }));
    expect(flat()[1]).toBe("m1: Claude “Parser” ended");
    expect(m.list().monitors).toEqual([]);
  });

  it("a command ending, with its status", () => {
    add({ kind: "command", paneId: "p1" });
    m.commandEnded("p2", 0);
    m.commandEnded("p1", 2);
    expect(flat()).toEqual(["m1: The command in the terminal “tests” failed (status 2)"]);
  });

  it("output: across chunks, or already on the screen; a closed terminal fires and ends it", async () => {
    add({ kind: "output", paneId: "p1", text: "ready in" }, { times: null });
    m.output("p1", "\x1b[32mVITE\x1b[0m rea");
    m.output("p1", "dy in 300 ms");
    expect(flat()).toEqual(["m1: the terminal “tests” printed “ready in”"]);
    screens.set("p2", "Local: http://localhost:5173/");
    add({ kind: "output", paneId: "p2", text: "localhost:5173" });
    await vi.waitFor(() => expect(flat()).toHaveLength(2));
    m.paneRemoved("p1");
    expect(flat()[2]).toBe("m1: Its terminal closed");
    expect(m.list().monitors).toEqual([]);
  });

  it("an event: matched as data.subscribe matches; failed commands only when asked", () => {
    add({ kind: "event", query: { types: ["command"], workspaceId: "w1" }, failed: true }, { times: null });
    add({ kind: "event", query: { types: ["git."] } });
    m.event(event({ data: { exitCode: 0 } }));
    m.event(event({ workspaceId: "w2" }));
    m.event(event({ text: "pnpm e2e" }));
    m.event(event({ type: "git.commit", text: "Merge cockpit", workspaceId: "w2" }));
    expect(flat()).toEqual(["m1: command in cmd-tours: pnpm e2e", "m2: git.commit in other: Merge cockpit"]);
  });

  it("reports: what it started reporting back is taken with the note", () => {
    expect(m.reported("p1", "Claude “Docs” is done.", "w2: claude done")).toBe(false);
    add({ kind: "reports", paneId: "p1" });
    expect(m.reported("p9", "x.", "x")).toBe(false);
    expect(m.reported("p1", "Claude “Docs” is done.", "w2: claude done")).toBe(true);
    expect(flat()).toEqual(["m1: Claude “Docs” is done"]);
  });

  it("fires that come together go as one batch", async () => {
    m = new Monitors(deps({ gatherMs: 20 }));
    add({ kind: "command", paneId: "p1" });
    add({ kind: "command", paneId: "p2" });
    m.commandEnded("p1", 0);
    m.commandEnded("p2", 0);
    expect(fired).toEqual([]);
    await vi.waitFor(() => expect(fired).toHaveLength(1));
    expect(fired[0]!.map((f) => f.monitor.id)).toEqual(["m1", "m2"]);
  });

  it("are kept across a restart and cancelled for good", () => {
    add({ kind: "timer", every: 10 * MIN }, { next: clock + 10 * MIN, times: null, note: "standup if anything changed" });
    add({ kind: "command", paneId: "p1" });
    m.dispose();
    m = new Monitors(deps());
    m.load();
    expect(m.list().monitors.map((x) => [x.id, x.note])).toEqual([["m1", "standup if anything changed"], ["m2", "check it"]]);
    expect(m.cancel("m2")).toBe(true);
    expect(m.cancel("m2")).toBe(false);
    m = new Monitors(deps());
    m.load();
    expect(m.list().monitors.map((x) => x.id)).toEqual(["m1"]);
    // Ids go on from there.
    expect(add({ kind: "command", paneId: "p3" }).id).toBe("m3");
    // Past its end it goes quietly.
    clock += 25 * 60 * MIN;
    m.tick();
    expect(m.list().monitors).toEqual([]);
  });

  it("budget: so many wake-ups an hour, told once, resumed when the hour allows", () => {
    limits.wakeups = 2;
    expect(m.wake()).toBe(true);
    clock += 10 * MIN;
    expect(m.wake()).toBe(true);
    expect(m.wake()).toBe(false);
    expect(m.wake()).toBe(false);
    expect(held).toEqual(["Monitors wait: 2 wake-ups this hour already. What they bring goes at 13:00, or with your next message."]);
    expect(m.list()).toMatchObject({ wakeups: { used: 2, limit: 2 }, hold: { why: "wakeups", until: T0 + 60 * MIN }, waiting: 2 });
    clock = T0 + 61 * MIN;
    m.tick();
    expect(resumed).toBe(1);
    expect(m.list().hold).toBeNull();
  });

  it("budget: no wake-ups once the day's tokens are used, counting the day's turns read back", () => {
    limits.tokens = 100_000;
    m = new Monitors(deps({ spent: () => [{ at: T0 - 60 * MIN, tokens: 60_000, woke: true }] }));
    m.load();
    expect(m.list()).toMatchObject({ tokens: { used: 60_000, limit: 100_000 }, wakeups: { used: 0 } });
    expect(m.wake()).toBe(true);
    m.spend({ at: clock, tokens: 50_000, woke: false });
    expect(m.wake()).toBe(false);
    expect(held[0]).toMatch(/^Monitors wait: today's 100,000 tokens are used\./);
    expect(m.list().hold).toMatchObject({ why: "tokens" });
    // Raised in Settings: it goes on.
    limits.tokens = 1_000_000;
    m.tick();
    expect(resumed).toBe(1);
  });
});

// ── on a real core ───────────────────────────────────────

const LEVELS = Object.fromEntries(PERMISSIONS.map((p) => [p.id, p.default])) as Record<Permission, PermissionLevel>;
const reply = (): AgentResult => ({ messages: [{ role: "assistant", content: "Done." }], usage: { input: 1000, output: 500, cacheRead: 0, cacheWrite: 0 }, model: "test" });

describe("watch, on a real core", () => {
  let dir: string;
  let core: Core;
  let ws: Workspace;
  let runs: AgentRun[];
  let turns: ((r: AgentRun) => Promise<void> | void)[];
  let limits: { wakeups: number; tokens: number };
  let cp: CockpitService;
  let monitors: Monitors;

  beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cmd-monitors-")));
    core = new Core({ socketPath: "", dbPath: null, settingsPath: null, terminals: fakeFactory().factory, pollMs: 0 });
    ws = (core.handlers["workspace.open"]({ path: dir }) as { workspace: Workspace }).workspace;
    runs = [];
    turns = [];
    limits = { wakeups: 12, tokens: 2_000_000 };
    const db = new DatabaseSync(":memory:");
    // As the feature wires them (cockpit/feature.ts).
    monitors = new Monitors({
      db,
      now: () => Date.now(),
      limits: () => limits,
      agent: (id) => core.agents.get(id) ?? null,
      pane: (id) => core.panes.get(id) ?? null,
      screen: (id) => core.panes.read(id, 200),
      workspaceName: (id) => core.workspaces.get(id)?.name ?? "?",
      textMatches: () => false,
      fire: (x) => cp.fire(x),
      held: (t) => cp.held(t),
      resume: () => cp.resume(),
      changed: () => {},
      waiting: () => cp.waiting(),
      gatherMs: 0,
    });
    core.agents.on("updated", (a) => monitors.agentChanged(a));
    core.panes.on("osc", (id, ev) => ev.type === "prompt" && ev.mark === "D" && monitors.commandEnded(id, ev.exitCode ?? null));
    cp = new CockpitService({
      workspaces: () => core.workspaces.list().filter((w) => w.closedAt === null),
      call: (m, p) => core.call(m, p as never),
      agent: async (r) => {
        runs.push(r);
        await turns.shift()?.(r);
        return reply();
      },
      broadcast: () => {},
      db,
      approvals: new Approvals(db, () => LEVELS),
      wake: () => monitors.wake(),
      spent: (s) => monitors.spend(s),
      report: (p, l, t) => monitors.reported(p, l, t),
      watch: async (i, b) => {
        const { monitorOf } = await import("../src/cockpit/monitors.ts");
        return `Watching as ${monitors.add(await monitorOf(i, b, Date.now())).id}.`;
      },
    });
  });
  afterEach(async () => {
    cp.dispose();
    monitors.dispose();
    await core.close();
    rmTemp(dir);
  });

  const idle = () => vi.waitFor(() => expect(cp.get().busy).toBe(false));
  const exec = (r: AgentRun, name: string, input: Record<string, unknown>) => r.exec({ id: `${name}-${Math.random()}`, name, input: { why: `doing ${name}`, ...input } });
  const claude = async () => {
    const w = await core.call("window.open", { kind: "terminal", input: { cwd: dir }, workspaceId: ws.id });
    const pane = core.panes.get(w!.id)!;
    core.agents.ingestHook(pane.id, "claude", "SessionStart", { cwd: dir });
    core.agents.ingestHook(pane.id, "claude", "UserPromptSubmit", { cwd: dir, prompt: "parse it" });
    core.agents.rename(core.panes.get(pane.id)!.agentId!, "Parser");
    return pane;
  };

  it("sets a monitor on an agent by name; its fire is a row and a turn with the note", async () => {
    await claude();
    const outs: { output: string; isError?: boolean }[] = [];
    turns.push(async (r) => {
      outs.push(await exec(r, "watch", { agent: "Parser", note: "if tests pass, tell Docs to merge", workspace: ws.name }));
      outs.push(await exec(r, "watch", { every: 1, note: "standup" }));
      outs.push(await exec(r, "watch", { note: "x" }));
      outs.push(await exec(r, "watch", { after: 5, ends: "w9", note: "x" }));
    });
    cp.send("tell me when Parser is done");
    await idle();
    expect(outs[0]!.output).toBe("Watching as m1.");
    // Every is at least 5 minutes; one trigger, and a note.
    expect(monitors.list().monitors.find((x) => x.id === "m2")).toMatchObject({ label: "Every 5 min", times: null });
    expect(outs[2]).toMatchObject({ isError: true, output: expect.stringMatching(/^say what to wait for/) });
    expect(outs[3]).toMatchObject({ isError: true });
    expect(monitors.list().monitors.find((x) => x.id === "m1")).toMatchObject({ label: "Claude “Parser” done or needs input or failed", workspaceId: ws.id, times: 1 });
    turns.push(() => {});
    const pane = core.panes.list()[0]!;
    core.agents.ingestHook(pane.id, "claude", "Stop", { cwd: dir });
    await vi.waitFor(() => expect(runs).toHaveLength(2));
    await idle();
    expect(cp.get().items.find((i) => i.kind === "monitor-fire")).toMatchObject({ monitorId: "m1", text: "Claude “Parser” is done → if tests pass, tell Docs to merge", note: "if tests pass, tell Docs to merge", workspaceId: ws.id });
    expect(String(runs[1]!.messages.at(-1)!.content)).toMatch(/<news>\n- Monitor m1 \(Claude “Parser” done or needs input or failed\) fired: Claude “Parser” is done.*Your note for it: if tests pass, tell Docs to merge/s);
    expect(monitors.list().monitors.map((x) => x.id)).toEqual(["m2"]);
  });

  it("held by the budget: no turn, the person told once, the news goes with their next message", async () => {
    limits.wakeups = 0;
    const pane = await claude();
    monitors.add({ trigger: { kind: "command", paneId: pane.id }, label: "x", note: "read the output", workspaceId: ws.id, at: Date.now(), until: Date.now() + 60 * MIN, times: null, next: null });
    monitors.commandEnded(pane.id, 1);
    monitors.commandEnded(pane.id, 0);
    expect(runs).toEqual([]);
    expect(cp.get().items.filter((i) => i.kind === "event").map((i) => i.kind === "event" && i.text)).toEqual(["Monitors wait: 0 wake-ups this hour already. What they bring goes at " + new Date((monitors.list().hold?.until ?? 0)).toTimeString().slice(0, 5) + ", or with your next message."]);
    expect(cp.get().items.filter((i) => i.kind === "monitor-fire")).toHaveLength(2);
    cp.send("anything?");
    await idle();
    expect(String(runs[0]!.messages.at(-1)!.content)).toMatch(/^anything\?[\s\S]*<news>\n- Monitor m1 \(x\) fired: the command failed \(status 1\)/);
    expect(String(runs[0]!.messages.at(-1)!.content).match(/Monitor m1/g)).toHaveLength(2);
  });
});
