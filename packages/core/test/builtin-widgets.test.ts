// The built-in widgets' core parts (docs/16-widgets.md): the command log behind
// Commands, the notification log behind Notifications, and the Visualizer's state.
// (The Timer is a built-in plugin: plugins/timer, builtin-plugins.test.ts.)

import fs from "node:fs";
import os from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commandRunOf, notificationOf } from "@cmd/protocol";
import { Core } from "../src/kernel/core.ts";
import { visualizerType } from "../src/windows/builtin.ts";
import { fakeFactory, type FakePty } from "./fake-pty.ts";

let core: Core;
let ptys: FakePty[];

beforeEach(() => {
  const f = fakeFactory();
  ptys = f.ptys;
  core = new Core({ socketPath: "/tmp/cmd-test-widgets.sock", dbPath: null, settingsPath: null, terminals: f.factory, pollMs: 0 });
});

afterEach(async () => {
  vi.useRealTimers();
  await core.close();
});

/** What the Commands and Notifications widgets subscribe to, newest first. */
const runs = (workspaceId?: string) => core.data.query({ types: ["command"], workspaceId, by: "time", order: "desc", limit: 300 }).map(commandRunOf);
const notifications = () => core.data.query({ types: ["notification"], by: "time", order: "desc", limit: 300 }).map(notificationOf);

describe("command log", () => {
  it("records a command from C, its line from exec, and its status from D", async () => {
    const pane = core.panes.create();
    const pty = ptys[0]!;
    const token = pty.opts.env.CMD_PANE_TOKEN;
    pty.output(`\x1b]133;C\x07\x1b]777;cmd;${token};exec;make test\x07`);
    let [run] = runs();
    expect(run).toMatchObject({ paneId: pane.id, workspaceId: pane.workspaceId, command: "make test", endedAt: null, exitCode: null });

    pty.output("\x1b]133;D;2\x07\x1b]133;A\x07");
    [run] = runs();
    expect(run).toMatchObject({ command: "make test", exitCode: 2 });
    expect(run!.endedAt).toBeGreaterThanOrEqual(run!.startedAt);
  });

  it("lists newest first, by workspace, and ignores forged lines", async () => {
    const pane = core.panes.create();
    const pty = ptys[0]!;
    const token = pty.opts.env.CMD_PANE_TOKEN;
    for (const line of ["ls", "pwd"]) pty.output(`\x1b]133;C\x07\x1b]777;cmd;${token};exec;${line}\x07\x1b]133;D;0\x07`);
    pty.output(`\x1b]133;C\x07\x1b]777;cmd;forged;exec;rm -rf ~\x07\x1b]133;D;0\x07`);
    const list = runs(pane.workspaceId);
    expect(list.map((r) => r.command)).toEqual([null, "pwd", "ls"]);
    expect(runs("elsewhere")).toEqual([]);
  });

  it("keeps what a command printed, without escape sequences, as the event's content", async () => {
    core.panes.create();
    const pty = ptys[0]!;
    const token = pty.opts.env.CMD_PANE_TOKEN;
    pty.output(`\x1b]133;C\x07\x1b]777;cmd;${token};exec;pnpm test\x07`);
    pty.output("\x1b[32m✓\x1b[0m 12 passed\r\n");
    pty.output("\x1b]133;D;0\x07\x1b]133;A\x07");
    const [e] = core.data.query({ types: ["command"] });
    expect(e).toMatchObject({ text: "pnpm test", until: expect.any(Number), data: { command: "pnpm test", exitCode: 0, output: { chars: 11, cut: false } } });
    expect(core.data.store.blob(e!.blob!)!.toString()).toBe("✓ 12 passed");
    expect(runs().map((r) => r.command)).toEqual(["pnpm test"]);
  });

  it("ends a run whose shell came back without D, or whose terminal closed", async () => {
    core.panes.create();
    const pty = ptys[0]!;
    pty.output("\x1b]133;C\x07\x1b]133;A\x07");
    expect((runs())[0]).toMatchObject({ exitCode: null });
    expect((runs())[0]!.endedAt).not.toBeNull();
    pty.output("\x1b]133;C\x07");
    pty.exit(0);
    expect((runs())[0]!.endedAt).not.toBeNull();
  });

  it("leaves out terminals cmd started an agent in", async () => {
    const agent = await core.call("agent.spawn", { kind: "claude" });
    expect(agent.paneId).toBeTruthy();
    ptys.at(-1)!.output("\x1b]133;C\x07\x1b]133;D;0\x07");
    expect(runs()).toEqual([]);
  });
});

describe("notification log", () => {
  it("records what was sent with its time, and Clear as a marker that keeps them", async () => {
    core.notifications.info("First", "one");
    core.notifications.info("Second", "two");
    expect(notifications().map((n) => n.title)).toEqual(["Second", "First"]);
    expect(notifications()[0]!.at).toBeGreaterThan(0);
    await core.call("notify.clear", {});
    expect(core.data.query({ types: ["notification.clear"] })).toHaveLength(1);
    expect(notifications()).toHaveLength(2);
  });

  it("keeps the workspace of the terminal it is about, even after the terminal is gone", async () => {
    const workspace = core.workspaces.open(fs.realpathSync(os.tmpdir())).workspace;
    const pane = await core.call("pane.create", { workspaceId: workspace.id });
    core.notifications.send(pane.id, "From a terminal", "hi");
    core.notifications.info("About nothing", "");
    await core.call("pane.kill", { paneId: pane.id });
    expect(notifications().map((n) => [n.title, n.workspaceId])).toEqual([["About nothing", null], ["From a terminal", workspace.id]]);
  });
});

describe("visualizer", () => {
  it("starts on a random preset, silent, changing every 30 s", () => {
    expect(visualizerType.create({})).toEqual({ state: { preset: null, source: "none", cycle: 30 }, title: "Visualizer" });
  });

  it("keeps its preset, source and cycle through the core", async () => {
    const w = await core.call("window.open", { kind: "visualizer", input: {} });
    await core.call("window.update", { id: w.id, state: { preset: "Flexi - mindblob", source: "mic", cycle: 9999 } });
    expect(core.windows.list().find((x) => x.id === w.id)!.state).toEqual({ preset: "Flexi - mindblob", source: "mic", cycle: 3600 });
    await core.call("window.update", { id: w.id, state: { preset: null, cycle: -1 } });
    expect(core.windows.list().find((x) => x.id === w.id)!.state).toEqual({ preset: null, source: "mic", cycle: 0 });
  });
});
