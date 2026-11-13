// The built-in plugins (plugins/<name>/ in the repo, as they ship) in a core: they load as
// "builtin", their window types keep the kinds they had as part of cmd (legacyKind), they are
// listed with cmd's own widgets, and each does from the core half what it did before it moved:
// the Timer rings on time, Now Playing answers from its core half.
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppNotification } from "@cmd/protocol";
import { rig, type Rig } from "./plugin-fixtures.ts";

const PLUGINS = path.join(import.meta.dirname, "../../../plugins");

let r: Rig;
afterEach(async () => {
  vi.useRealTimers();
  await r?.core.close();
});

async function started(): Promise<Rig> {
  r = rig();
  r.core.plugins.configure({ builtin: PLUGINS });
  await r.core.plugins.start();
  return r;
}

describe("built-in plugins", () => {
  it("load from plugins/ as built-in, under the kinds their windows had", async () => {
    const { core } = await started();
    const timer = core.plugins.list().find((p) => p.id === "cmd.timer");
    expect(timer).toMatchObject({ source: "builtin", state: "active", contributes: { windows: [{ name: "timer", kind: "timer" }] } });
    expect(core.windowTypes.get("timer")).toMatchObject({ plugin: "cmd.timer", builtin: true, role: "widget" });
    expect(core.windowTypes.get("plugin:cmd.timer/timer")).toBeUndefined();
    expect(core.library.entries().find((e) => e.kind === "timer")).toMatchObject({ ref: "type:timer", source: "builtin", plugin: "cmd.timer", title: "Timer" });
  });

  it("keep their windows when turned off, and draw them again when back on", async () => {
    const { core } = await started();
    const w = await core.call("window.open", { kind: "timer", input: { duration: 60 } });
    expect(w).toMatchObject({ kind: "timer", title: "Timer · 1 min", state: { duration: 60, endsAt: null } });
    await core.call("plugins.setEnabled", { id: "cmd.timer", enabled: false });
    expect(core.windowTypes.get("timer")).toBeUndefined();
    expect(core.windows.list().find((x) => x.id === w.id)?.kind).toBe("timer");
    await core.call("plugins.setEnabled", { id: "cmd.timer", enabled: true });
    expect((await core.call("window.update", { id: w.id, state: { duration: 300 } })).title).toBe("Timer · 5 min");
  });

  it("refuse legacyKind from a plugin that doesn't come with cmd", async () => {
    const { core } = await started();
    const { writePlugin, tempDir } = await import("./plugin-fixtures.ts");
    const dir = writePlugin(tempDir("legacy"), "jan.sneaky", { cmd: { view: "view.js", contributes: { windows: [{ name: "browser", title: "Browser", legacyKind: "browser" }] } }, files: { "view.js": "" } });
    const p = await core.call("plugins.link", { path: dir });
    expect(p).toMatchObject({ state: "failed", error: expect.stringMatching(/legacyKind, which only plugins that come with cmd may/) });
    expect(core.windowTypes.get("browser")?.plugin).toBeUndefined();
  });
});

describe("Now Playing", () => {
  it("is a built-in plugin under its old kind, and answers what is playing from its core half", async () => {
    const { core } = await started();
    expect(core.plugins.list().find((p) => p.id === "cmd.nowplaying")).toMatchObject({ source: "builtin", state: "active", contributes: { windows: [{ kind: "nowplaying" }] } });
    expect(core.windowTypes.get("nowplaying")).toMatchObject({ plugin: "cmd.nowplaying", builtin: true, title: "Now Playing", icon: "music-note" });
    // No window open: the adapter isn't running, so nothing is known to play.
    expect(await core.call("plugins.call", { plugin: "cmd.nowplaying", method: "get", from: "view" })).toBeNull();
    expect(await core.call("plugins.call", { plugin: "cmd.nowplaying", method: "control", params: { command: "nope" }, from: "view" })).toBeNull();
  });
});

describe("the Timer", () => {
  const t0 = 1_000_000;

  it("is rung by its core half: the window is marked and an alarm goes out", async () => {
    const { core } = await started();
    vi.useFakeTimers({ now: t0, toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const sent: AppNotification[] = [];
    core.notifications.on("notification", (n) => sent.push(n));
    const w = await core.call("window.open", { kind: "timer", input: { duration: 90 } });
    await core.call("window.update", { id: w.id, state: { action: "start" } });
    await vi.advanceTimersByTimeAsync(89_000);
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.waitFor(() => expect(sent).toMatchObject([{ source: "timer", windowId: w.id, title: "1 min 30 s timer · done", body: "Time's up", urgent: true }]));
    expect(core.windows.list().find((x) => x.id === w.id)!.state).toMatchObject({ endsAt: null, rang: t0 + 90_000 });
  });

  it("doesn't ring a timer that was paused or closed", async () => {
    const { core } = await started();
    vi.useFakeTimers({ now: t0, toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const sent: AppNotification[] = [];
    core.notifications.on("notification", (n) => sent.push(n));
    const a = await core.call("window.open", { kind: "timer", input: { duration: 10 } });
    const b = await core.call("window.open", { kind: "timer", input: { duration: 10 } });
    await core.call("window.update", { id: a.id, state: { action: "start" } });
    await core.call("window.update", { id: b.id, state: { action: "start" } });
    await core.call("window.update", { id: a.id, state: { action: "pause" } });
    await core.call("window.close", { id: b.id });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toEqual([]);
  });
});
