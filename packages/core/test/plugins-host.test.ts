// The plugin host (plugins/host.ts): where plugins are found and whether each runs, what they
// contribute before any of their code runs and that it all goes again, safe mode, reloading
// and linking, and that a plugin's mistakes stop the plugin, never the core.
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pluginKind, PLUGINS_INDEX_URL } from "@cmd/protocol";
import type { CoreContext } from "../src/kernel/context.ts";
import { pluginsFeature } from "../src/plugins/feature.ts";
import { rig, startPlugins, tempDir, tick, writePlugin, type Rig } from "./plugin-fixtures.ts";

let r: Rig;
afterEach(async () => {
  await r?.core.close();
});

const byId = (rr: Rig) => Object.fromEntries(rr.core.plugins.list().map((p) => [p.id, p]));
const g = globalThis as unknown as { pluginLog?: string[] };

/** A core half that records its life in globalThis.pluginLog and answers "version". */
const lifecycle = (tag: string) => `
const log = (globalThis.pluginLog ??= []);
export default {
  activate(cmd) {
    log.push("activate ${tag}");
    cmd.subscriptions.push({ dispose: () => log.push("subscription ${tag}") });
    cmd.rpc.handle("version", () => "${tag}");
  },
  deactivate() { log.push("deactivate ${tag}"); },
};`;

describe("discovery and states", () => {
  it("finds built-in, installed and linked plugins and says why one doesn't run", async () => {
    r = rig();
    writePlugin(r.builtin, "cmd.builtin");
    writePlugin(r.home, "jan.installed");
    writePlugin(r.home, "jan.future", { pkg: { engines: { cmd: "^2.0.0" } } });
    writePlugin(r.home, "jan.broken", { cmd: { main: "../escape.js" } });
    fs.mkdirSync(path.join(r.home, "not-json"));
    fs.writeFileSync(path.join(r.home, "not-json", "package.json"), "{ nope");
    // The same id installed and built in: the built-in one wins (nothing installed hides a part of cmd).
    writePlugin(r.builtin, "jan.both", { folder: "both-builtin" });
    writePlugin(r.home, "jan.both");
    const linked = writePlugin(tempDir("linked"), "jan.linked");
    await startPlugins(r);
    await r.core.call("plugins.link", { path: linked });

    const all = byId(r);
    expect(all["cmd.builtin"]).toMatchObject({ source: "builtin", state: "active", enabled: true, icon: { type: "generated" } });
    expect(all["jan.installed"]).toMatchObject({ source: "installed", state: "active", path: path.join(r.home, "jan.installed") });
    expect(all["jan.linked"]).toMatchObject({ source: "linked", state: "active", path: linked });
    expect(all["jan.both"]).toMatchObject({ source: "builtin", path: path.join(r.builtin, "both-builtin") });
    expect(all["jan.future"]).toMatchObject({ state: "incompatible", error: "Needs plugin API ^2.0.0; this cmd has 1.0.0" });
    expect(all["jan.broken"]!.state).toBe("failed");
    expect(all["jan.broken"]!.error).toMatch(/^Its package\.json has problems: cmd\.main/);
    expect(all["not-json"]).toMatchObject({ state: "failed", title: "not-json" });

    const list = await r.core.call("plugins.list", {});
    expect(list).toMatchObject({ api: "1.0.0", enabled: true });
    expect((await r.core.call("core.hello", {})).api).toBe("1.0.0");

    // Turned off: kept per instance.
    expect(await r.core.call("plugins.setEnabled", { id: "jan.installed", enabled: false })).toMatchObject({ state: "disabled", enabled: false });
    expect(JSON.parse(fs.readFileSync(path.join(r.state, "plugins.json"), "utf8"))).toEqual({ disabled: ["jan.installed"], links: [linked] });
    expect(await r.core.call("plugins.setEnabled", { id: "jan.installed", enabled: true })).toMatchObject({ state: "active", enabled: true });

    // Unlinked: gone (its folder stays).
    await r.core.call("plugins.unlink", { id: "jan.linked" });
    expect(byId(r)["jan.linked"]).toBeUndefined();
    expect(fs.existsSync(linked)).toBe(true);
    await expect(r.core.call("plugins.unlink", { id: "cmd.builtin" })).rejects.toThrow("cmd.builtin isn't linked");
    await expect(r.core.call("plugins.link", { path: r.home })).rejects.toThrow(/isn't a plugin/);
  });

  it("safe mode stops installed and linked plugins, not built-in ones, and lets them run again", async () => {
    r = rig();
    writePlugin(r.builtin, "cmd.builtin", { cmd: { main: "main.js" }, files: { "main.js": lifecycle("b") } });
    writePlugin(r.home, "jan.installed", { cmd: { main: "main.js" }, files: { "main.js": lifecycle("i") } });
    await startPlugins(r);
    r.core.settings.set("plugins.enabled", false);
    await expect.poll(() => byId(r)["jan.installed"]!.state).toBe("disabled");
    expect(byId(r)["jan.installed"]!.enabled).toBe(true);
    expect(byId(r)["cmd.builtin"]!.state).toBe("active");
    expect((await r.core.call("plugins.list", {})).enabled).toBe(false);
    await expect(r.core.call("plugins.call", { plugin: "jan.installed", method: "version" })).rejects.toThrow("Plugin jan.installed is off");

    r.core.settings.set("plugins.enabled", true);
    await expect.poll(() => byId(r)["jan.installed"]!.state).toBe("active");
    expect(await r.core.call("plugins.call", { plugin: "jan.installed", method: "version" })).toBe("i");
  });

  it("CMD_NO_PLUGINS=1 is safe mode for one launch", async () => {
    process.env.CMD_NO_PLUGINS = "1";
    try {
      r = rig();
      writePlugin(r.builtin, "cmd.builtin");
      writePlugin(r.home, "jan.installed");
      await startPlugins(r);
      expect(byId(r)["jan.installed"]!.state).toBe("disabled");
      expect(byId(r)["cmd.builtin"]!.state).toBe("active");
      expect((await r.core.call("plugins.list", {})).enabled).toBe(false);
    } finally {
      delete process.env.CMD_NO_PLUGINS;
    }
  });

  it("stops blocked plugins and marks updates the store reports", async () => {
    r = rig();
    writePlugin(r.home, "jan.bad");
    await startPlugins(r);
    await r.core.plugins.setBlocked([{ id: "jan.bad", versions: "^1.0.0", reason: "It sends your terminals somewhere." }]);
    expect(byId(r)["jan.bad"]).toMatchObject({ state: "blocked", error: "It sends your terminals somewhere." });
    await r.core.plugins.setBlocked([]);
    expect(byId(r)["jan.bad"]!.state).toBe("active");
    r.core.plugins.setUpdates({ "jan.bad": { version: "1.1.0", permissions: ["network"] } });
    expect(byId(r)["jan.bad"]!.update).toEqual({ version: "1.1.0", permissions: ["network"] });
  });

  it("rescan picks up a plugin folder added or removed (what installing does)", async () => {
    r = rig();
    await startPlugins(r);
    expect(r.core.plugins.list()).toEqual([]);
    const dir = writePlugin(r.home, "jan.new");
    await r.core.plugins.rescan();
    expect(byId(r)["jan.new"]!.state).toBe("active");
    fs.rmSync(dir, { recursive: true });
    await r.core.plugins.rescan();
    expect(byId(r)["jan.new"]).toBeUndefined();
  });
});

const timer = {
  view: "view.js",
  icon: "timer",
  contributes: {
    windows: [{ name: "timer", title: "Pomodoro", role: "widget", description: "Work in blocks.", opens: { extensions: ["pomo"] } }],
    commands: [{ name: "start", title: "Start Pomodoro", keys: "CmdOrCtrl+Alt+P" }],
    settings: [{ key: "minutes", title: "Block length", type: "number", default: 25, min: 1, max: 120, description: "Minutes per block." }],
  },
};

describe("plugin windows in the library", () => {
  it("lists a role: window plugin type and lets widget.add open it", async () => {
    r = rig();
    const plain = { ...timer, contributes: { ...timer.contributes, windows: [{ name: "timer", title: "Plain", role: "window", opens: {} }] } };
    writePlugin(r.home, "jan.plain", { cmd: plain, files: { "view.js": "" } });
    await startPlugins(r);
    const kind = pluginKind("jan.plain", "timer");
    expect(r.core.windowTypes.get(kind)?.role).toBe("window");
    expect(r.core.library.entries().find((e) => e.kind === kind)).toMatchObject({ ref: `type:${kind}`, source: "plugin", plugin: "jan.plain", title: "Plain" });
    expect((await r.core.call("widget.add", { ref: `type:${kind}` })).kind).toBe(kind);
  });
});

describe("declarative contributions", () => {
  it("are there before any plugin code runs, and gone when it is turned off", async () => {
    r = rig();
    writePlugin(r.home, "jan.pomodoro", { cmd: timer, files: { "view.js": "" } });
    await startPlugins(r);
    const kind = pluginKind("jan.pomodoro", "timer");
    const info = byId(r)["jan.pomodoro"]!;
    expect(info.view).toEqual({ url: expect.stringMatching(/^cmd-plugin:\/\/jan\.pomodoro\/view\.js\?v=\d+$/) });
    expect(info.contributes.commands).toEqual([{ name: "start", title: "Start Pomodoro", keys: ["CmdOrCtrl+Alt+P"] }]);

    // The window type, from the manifest.
    expect(r.core.windowTypes.info().find((t) => t.kind === kind)).toEqual({ kind, title: "Pomodoro", icon: "timer", opens: { extensions: ["pomo"] }, role: "widget", description: "Work in blocks." });
    await tick();
    expect(r.events.some((e) => e.type === "window.typesChanged" && (e.types as { kind: string }[]).some((t) => t.kind === kind))).toBe(true);
    expect(r.core.library.entries().find((e) => e.kind === kind)).toMatchObject({ ref: `type:${kind}`, source: "plugin", plugin: "jan.pomodoro", title: "Pomodoro" });
    // No provider yet: the state is what it was opened with.
    const w = await r.core.call("window.open", { kind, input: { minutes: 5 } });
    expect(w).toMatchObject({ kind, title: "Pomodoro", state: { minutes: 5 } });
    const added = await r.core.call("widget.add", { ref: `type:${kind}` });
    expect(added.kind).toBe(kind);
    // `opens` routes to it.
    const file = path.join(tempDir("pomo"), "today.pomo");
    fs.writeFileSync(file, "");
    expect(await r.core.call("window.openTarget", { target: file })).toMatchObject({ kind, state: { path: file } });

    // The setting, with its default; set and reset like cmd's own.
    const key = "plugins.jan.pomodoro.minutes";
    expect((r.core.settings.settings as Record<string, unknown>)[key]).toBe(25);
    expect((await r.core.call("settings.set", { key, value: 50 })).settings).toMatchObject({ [key]: 50 });
    expect(r.core.settings.snapshot().overrides).toContain(key);
    await expect(r.core.call("settings.set", { key, value: 500 })).rejects.toThrow(`${key}: must be ≤ 120`);
    await expect(r.core.call("settings.set", { key, value: "ten" })).rejects.toThrow("expected a number");
    expect((await r.core.call("settings.reset", { key })).settings).toMatchObject({ [key]: 25 });
    await r.core.call("settings.set", { key, value: 40 });

    // Off: the type and the setting go; its windows stay and still update and close.
    await r.core.call("plugins.setEnabled", { id: "jan.pomodoro", enabled: false });
    expect(r.core.windowTypes.get(kind)).toBeUndefined();
    expect(key in r.core.settings.settings).toBe(false);
    expect(r.core.library.entries().some((e) => e.kind === kind)).toBe(false);
    expect((await r.core.call("window.update", { id: w.id, state: { minutes: 6 } })).state).toEqual({ minutes: 6, cwd: expect.any(String) });
    await r.core.call("window.close", { id: added.id });
    expect(r.core.windows.list().some((x) => x.id === added.id)).toBe(false);
    // On again: the value set before is back.
    await r.core.call("plugins.setEnabled", { id: "jan.pomodoro", enabled: true });
    expect((r.core.settings.settings as Record<string, unknown>)[key]).toBe(40);
  });
});

describe("activation", () => {
  it("runs the core half after the contributions, deactivates it on reload, and reload gets new code", async () => {
    r = rig();
    g.pluginLog = [];
    const dir = writePlugin(r.home, "jan.live", { cmd: { main: "main.js" }, files: { "main.js": lifecycle("one") } });
    await startPlugins(r);
    expect(await r.core.call("plugins.call", { plugin: "jan.live", method: "version" })).toBe("one");
    fs.writeFileSync(path.join(dir, "main.js"), lifecycle("two"));
    expect(await r.core.call("plugins.reload", { id: "jan.live" })).toMatchObject({ state: "active" });
    expect(await r.core.call("plugins.call", { plugin: "jan.live", method: "version" })).toBe("two");
    expect(g.pluginLog).toEqual(["activate one", "subscription one", "deactivate one", "activate two"]);
    // A TypeScript core half (Node strips its types).
    writePlugin(r.home, "jan.typed", { cmd: { main: "main.ts" }, files: { "main.ts": `const n: number = 2;\nexport default { activate(cmd: { rpc: { handle(m: string, f: () => number): void } }) { cmd.rpc.handle("n", () => n); } };` } });
    await r.core.plugins.rescan();
    expect(await r.core.call("plugins.call", { plugin: "jan.typed", method: "n" })).toBe(2);
  });

  it("a linked plugin reloads when its files change", async () => {
    r = rig();
    r.core.plugins.watchLinked = true;
    const dir = writePlugin(tempDir("dev"), "jan.dev", { cmd: { main: "main.js" }, files: { "main.js": lifecycle("a") } });
    await startPlugins(r);
    await r.core.call("plugins.link", { path: dir });
    expect(await r.core.call("plugins.call", { plugin: "jan.dev", method: "version" })).toBe("a");
    await new Promise((res) => setTimeout(res, 200)); // the watch is live
    fs.writeFileSync(path.join(dir, "main.js"), lifecycle("b"));
    await expect.poll(() => r.core.call("plugins.call", { plugin: "jan.dev", method: "version" }).catch(() => null), { timeout: 5000 }).toBe("b");
  });
});

describe("one change to a plugin at a time", () => {
  /** A core half whose deactivate takes a while (a reload asked again meanwhile). */
  const slow = (tag: string) => `
const log = (globalThis.pluginLog ??= []);
export default {
  activate(cmd) { log.push("activate ${tag}"); cmd.rpc.handle("v", () => "${tag}"); },
  deactivate() { log.push("deactivate ${tag}"); return new Promise((r) => setTimeout(r, 100)); },
};`;
  const slowPlugin = (rr: Rig) => writePlugin(rr.home, "jan.slow", { cmd: { main: "main.js", view: "v.js", contributes: { windows: [{ name: "w", title: "W" }] } }, files: { "main.js": slow("a"), "v.js": "" } });

  it("overlapping reloads run one after the other: one copy runs, its window type registered once", async () => {
    r = rig();
    g.pluginLog = [];
    slowPlugin(r);
    await startPlugins(r);
    await Promise.all([r.core.plugins.reload("jan.slow"), r.core.plugins.reload("jan.slow"), r.core.plugins.setEnabled("jan.slow", true)]);
    expect(await r.core.plugins.reload("jan.slow")).toMatchObject({ state: "active" });
    expect(byId(r)["jan.slow"]).toMatchObject({ state: "active" });
    expect(r.core.windowTypes.get(pluginKind("jan.slow", "w"))).toBeDefined();
    expect(g.pluginLog.filter((l) => l.startsWith("activate")).length - g.pluginLog.filter((l) => l.startsWith("deactivate")).length).toBe(1);
  });

  it("a rescan (an install) while a reload is stopping the plugin waits for it", async () => {
    r = rig();
    g.pluginLog = [];
    const dir = slowPlugin(r);
    await startPlugins(r);
    const reloading = r.core.plugins.reload("jan.slow");
    fs.writeFileSync(path.join(dir, "package.json"), fs.readFileSync(path.join(dir, "package.json"), "utf8").replace('"1.0.0"', '"1.0.1"'));
    await Promise.all([reloading, r.core.plugins.rescan(), r.core.plugins.setEnabled("jan.slow", false), r.core.plugins.setEnabled("jan.slow", true)]);
    expect(byId(r)["jan.slow"]).toMatchObject({ state: "active", version: "1.0.1" });
    expect(g.pluginLog.filter((l) => l.startsWith("activate")).length - g.pluginLog.filter((l) => l.startsWith("deactivate")).length).toBe(1);
    expect(await r.core.call("plugins.call", { plugin: "jan.slow", method: "v" })).toBe("a");
  });
});

describe("startup", () => {
  it("the community index read last time blocks a plugin before any plugin code runs", async () => {
    r = rig();
    g.pluginLog = [];
    const home = tempDir("plugins-instance");
    r.core.plugins.configure({ state: path.join(home, "plugins") });
    writePlugin(r.home, "jan.bad", { cmd: { main: "main.js" }, files: { "main.js": lifecycle("bad") } });
    const index = { version: 1, plugins: [], blocked: [{ id: "jan.bad", reason: "It sends your terminals somewhere." }] };
    fs.mkdirSync(path.join(home, "plugins"), { recursive: true });
    fs.writeFileSync(path.join(home, "plugins", "registry.json"), JSON.stringify({ url: PLUGINS_INDEX_URL, fetchedAt: Date.now(), index }));
    await pluginsFeature.startup.run(r.core as unknown as CoreContext);
    await r.core.plugins.settled();
    expect(byId(r)["jan.bad"]).toMatchObject({ state: "blocked" });
    expect(g.pluginLog).toEqual([]);
  });

  it("doesn't wait for slow activations (the startup jobs after it go on)", async () => {
    r = rig();
    writePlugin(r.home, "jan.sleepy", { cmd: { main: "main.js" }, files: { "main.js": "export default { activate: () => new Promise((r) => setTimeout(r, 1500)) };" } });
    const t = Date.now();
    await pluginsFeature.startup.run(r.core as unknown as CoreContext);
    expect(Date.now() - t).toBeLessThan(500);
    expect(byId(r)["jan.sleepy"]!.state).toBe("active");
  });
});

describe("error isolation", () => {
  const failing = (body: string) => `export default { activate(cmd) { ${body} } };`;

  it("a throwing activate marks the plugin failed and leaves nothing registered", async () => {
    r = rig();
    writePlugin(r.home, "jan.throws", { cmd: { ...timer, main: "main.js" }, files: { "view.js": "", "main.js": failing(`cmd.rpc.handle("x", () => 1); throw new Error("boom");`) } });
    writePlugin(r.home, "jan.rejects", { cmd: { main: "main.js" }, files: { "main.js": `export default { async activate() { await null; throw new Error("later"); } };` } });
    writePlugin(r.home, "jan.nothing", { cmd: { main: "main.js" }, files: { "main.js": "export const x = 1;" } });
    await startPlugins(r);
    const all = byId(r);
    expect(all["jan.throws"]).toMatchObject({ state: "failed", error: "Couldn't start: boom" });
    expect(all["jan.rejects"]).toMatchObject({ state: "failed", error: "Couldn't start: later" });
    expect(all["jan.nothing"]!.error).toMatch(/^Couldn't start: main\.js doesn't export a plugin/);
    expect(r.core.windowTypes.get(pluginKind("jan.throws", "timer"))).toBeUndefined();
    expect("plugins.jan.throws.minutes" in r.core.settings.settings).toBe(false);
    await expect(r.core.call("plugins.call", { plugin: "jan.throws", method: "x" })).rejects.toThrow("isn't running: Couldn't start: boom");
    await tick();
    expect(r.events.filter((e) => e.type === "plugins.changed").at(-1)).toMatchObject({ plugins: expect.arrayContaining([expect.objectContaining({ id: "jan.throws", state: "failed" })]) });
    // Turned on again: it tries again.
    expect(await r.core.call("plugins.reload", { id: "jan.throws" })).toMatchObject({ state: "failed" });
  });

  it("a throwing handler answers its caller; a throwing or rejecting listener stops the plugin", async () => {
    r = rig();
    writePlugin(r.home, "jan.flaky", {
      cmd: { main: "main.js" },
      files: {
        "main.js": failing(`
          cmd.rpc.handle("bad", () => { throw new Error("no such thing"); });
          cmd.rpc.handle("later", async () => { throw new Error("not now"); });
          cmd.rpc.handle("ok", (p) => ({ got: p }));
          cmd.events.on("window.opened", (e) => { if (e.window.kind === "browser") throw new Error("listener broke"); });
        `),
      },
    });
    writePlugin(r.home, "jan.async", { cmd: { main: "main.js" }, files: { "main.js": failing(`cmd.windows.onDidChange(async () => { throw new Error("async listener broke"); });`) } });
    await startPlugins(r);
    await expect(r.core.call("plugins.call", { plugin: "jan.flaky", method: "bad" })).rejects.toThrow("no such thing");
    await expect(r.core.call("plugins.call", { plugin: "jan.flaky", method: "later" })).rejects.toThrow("not now");
    await expect(r.core.call("plugins.call", { plugin: "jan.flaky", method: "nope" })).rejects.toThrow('Plugin jan.flaky has no method "nope"');
    expect(byId(r)["jan.flaky"]!.state).toBe("active");

    await r.core.call("window.open", { kind: "browser", input: { url: "https://example.com" } });
    await tick();
    expect(byId(r)["jan.flaky"]).toMatchObject({ state: "failed", error: "Stopped after an error in events.on(window.opened): listener broke" });
    expect(byId(r)["jan.async"]).toMatchObject({ state: "failed", error: "Stopped after an error in windows.onDidChange: async listener broke" });
    await expect(r.core.call("plugins.call", { plugin: "jan.flaky", method: "ok" })).rejects.toThrow(/isn't running/);
  });

  it("an uncaught error from a plugin's code is claimed: that plugin stops, the core carries on", async () => {
    r = rig();
    const dir = writePlugin(r.home, "jan.timer", { cmd: { main: "main.js" }, files: { "main.js": failing(`cmd.rpc.handle("make", () => new Error("from a timer"));`) } });
    await startPlugins(r);
    const err = (await r.core.call("plugins.call", { plugin: "jan.timer", method: "make" })) as Error;
    expect(err.stack).toContain(dir);
    expect(r.core.plugins.claim(new Error("the core's own"))).toBe(false);
    expect(r.core.plugins.claim(err)).toBe(true);
    expect(byId(r)["jan.timer"]).toMatchObject({ state: "failed", error: "Stopped after an error in its code: from a timer" });
  });

  it("a stopped or removed plugin's leftover code is still claimed (logged), and only by its stack frames", async () => {
    r = rig();
    const dir = writePlugin(r.home, "jan.left", { cmd: { main: "main.js" }, files: { "main.js": `export default { activate(cmd) { cmd.rpc.handle("make", () => new Error("late timer")); } };` } });
    await startPlugins(r);
    const err = (await r.core.call("plugins.call", { plugin: "jan.left", method: "make" })) as Error;
    await r.core.plugins.setEnabled("jan.left", false);
    expect(r.core.plugins.claim(err)).toBe(true);
    expect(byId(r)["jan.left"]).toMatchObject({ state: "disabled" });
    fs.rmSync(dir, { recursive: true });
    await r.core.plugins.rescan();
    expect(r.core.plugins.claim(err)).toBe(true);
    // A core error whose message names a plugin's file isn't the plugin's.
    const own = writePlugin(r.home, "jan.other");
    let enoent: unknown;
    try {
      fs.readFileSync(path.join(own, "missing.json"));
    } catch (e) {
      enoent = e;
    }
    expect(String(enoent)).toContain(own);
    expect(r.core.plugins.claim(enoent)).toBe(false);
  });
});

describe("the publisher cmd is cmd's", () => {
  it("an installed plugin never takes a built-in one's place, and safe mode still runs the built-in", async () => {
    r = rig();
    writePlugin(r.builtin, "cmd.thing", { folder: "thing" });
    writePlugin(r.home, "cmd.thing");
    writePlugin(r.home, "cmd.other");
    await startPlugins(r);
    expect(r.core.plugins.list().map((p) => [p.id, p.source, p.state])).toEqual([["cmd.thing", "builtin", "active"]]);
    r.core.settings.set("plugins.enabled", false);
    await tick();
    expect(r.core.plugins.list().map((p) => [p.id, p.source, p.state])).toEqual([["cmd.thing", "builtin", "active"]]);
  });

  it("a linked folder stands in for a built-in plugin (developing it)", async () => {
    r = rig();
    writePlugin(r.builtin, "cmd.thing", { folder: "thing" });
    const dev = writePlugin(tempDir("dev"), "cmd.thing");
    await startPlugins(r);
    expect(await r.core.call("plugins.link", { path: dev })).toMatchObject({ source: "linked", path: dev });
    await r.core.call("plugins.unlink", { id: "cmd.thing" });
    expect(byId(r)["cmd.thing"]).toMatchObject({ source: "builtin" });
  });

  it("the community index's blocklist doesn't apply to built-in plugins", async () => {
    r = rig();
    writePlugin(r.builtin, "cmd.thing", { folder: "thing" });
    writePlugin(r.home, "jan.bad");
    await startPlugins(r);
    await r.core.plugins.setBlocked([{ id: "cmd.thing", reason: "no" }, { id: "jan.bad", reason: "no" }]);
    expect(byId(r)["cmd.thing"]!.state).toBe("active");
    expect(byId(r)["jan.bad"]!.state).toBe("blocked");
  });
});
