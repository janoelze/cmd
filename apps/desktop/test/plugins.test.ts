// @vitest-environment happy-dom
// Plugins in the app (renderer/src/plugins, main/plugins.ts), against a fake app: the import map
// and its CSP hash, the shim modules, which files cmd-plugin:// serves, the test plugin's manifest
// and build, and its view half loaded and activated over the ViewContext adapter (api.ts): its
// windows drawn, its command run, its setting followed, rpc, and everything taken back when it
// stops; one that throws is reported and leaves the others alone.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { parsePluginManifest, pluginKind, type AppWindow, type PluginInfo, type PluginManifest } from "@cmd/protocol";
import type { WindowViewProvider } from "@cmd/api/view";
import type { AppHost, HandleController, HostCommand, HostState } from "../src/renderer/src/plugins/api.ts";
import { createViewContext } from "../src/renderer/src/plugins/api.ts";
import { importMap, shimSource, HOST_GLOBAL } from "../src/renderer/src/plugins/modules.ts";
import { parseTheme } from "../src/renderer/src/plugins/themes.ts";
import type { WindowView } from "../src/renderer/src/windows/registry.ts";

vi.mock("electron", () => ({ ipcMain: { handle: () => {} }, protocol: { handle: () => {} } }));

const FIXTURE = path.join(import.meta.dirname, "fixtures/plugins/hello");
const html = fs.readFileSync(path.join(import.meta.dirname, "../src/renderer/index.html"), "utf8");

describe("the import map", () => {
  it("is what modules.ts says, and the page's CSP lets it run", () => {
    const text = /<script type="importmap">(.*?)<\/script>/s.exec(html)?.[1];
    expect(text && JSON.parse(text)).toEqual(importMap());
    const hash = `'sha256-${createHash("sha256").update(text!).digest("base64")}'`;
    const csp = /Content-Security-Policy"\s+content="([^"]+)"/.exec(html)![1]!;
    expect(csp.split(";").find((d) => d.trim().startsWith("script-src"))).toContain(hash);
    for (const d of ["script-src", "style-src", "img-src", "connect-src"]) expect(csp.split(";").find((x) => x.trim().startsWith(d)), d).toContain("cmd-plugin:");
    // Before any module script, as browsers require.
    expect(html.indexOf('type="importmap"')).toBeLessThan(html.indexOf('type="module"'));
  });

  it("shims re-export the app's module: its names and its default", async () => {
    const react = { default: { createElement: 1 }, createElement: 1, useState: 2, "not-a-name": 3, __esModule: true };
    const ui = { Button: "B", View: "V" };
    (globalThis as Record<string, unknown>)[HOST_GLOBAL] = { react, "@cmd/api/ui": ui };
    const load = (spec: string, names: string[]) => import(`data:text/javascript,${encodeURIComponent(shimSource(spec, names))}`);
    const r = await load("react", Object.keys(react));
    expect(r.useState).toBe(2);
    expect(r.default).toBe(react.default);
    const u = await load("@cmd/api/ui", Object.keys(ui));
    expect(u.Button).toBe("B");
    expect(u.default).toBe(ui);
    await expect(load("react-dom", [])).rejects.toThrow(/react-dom isn't available/);
  });
});

describe("cmd-plugin:// files", () => {
  it("serves files inside the folder, of types a page uses, and nothing else", async () => {
    const { pluginFile } = await import("../src/main/plugins.ts");
    expect(pluginFile("/p", "/dist/view.js")).toBe("/p/dist/view.js");
    expect(pluginFile("/p", "/themes/a%20b.json")).toBe("/p/themes/a b.json");
    for (const bad of ["/../x.js", "/dist/../../x.js", "/%2e%2e/x.js", "/.env.js", "/dist/.hidden.css", "//x.js", "/package.json/", "/main.ts", "/x.html", "/a%2F..%2F..%2Fx.js", "/%zz.js"]) expect(pluginFile("/p", bad), bad).toBeNull();
  });
});

describe("cmd-plugin:// folders", () => {
  it("asks the core at most once a second, and once more for an id the list in hand lacks", async () => {
    const { pluginFolders } = await import("../src/main/plugins.ts");
    let t = 0;
    let lists = 0;
    let have: [string, string][] = [["a.one", "/p/one"]];
    const folderOf = pluginFolders(async () => (lists++, new Map(have)), () => t);
    expect(await folderOf("a.one")).toBe("/p/one");
    expect(await folderOf("a.one")).toBe("/p/one");
    expect(lists).toBe(1);
    // Installed a moment ago: not in the list in hand, so asked about again.
    have = [...have, ["a.two", "/p/two"]];
    expect(await folderOf("a.two")).toBe("/p/two");
    expect(lists).toBe(2);
    expect(await folderOf("a.nope")).toBeUndefined();
    expect(lists).toBe(3);
    t += 2000;
    expect(await folderOf("a.two")).toBe("/p/two");
    expect(lists).toBe(4);
  });
});

describe("keybindings.json", () => {
  it("keeps a plugin command's keys (it may not be installed yet) and takes them from app commands", async () => {
    const { resolveKeybindings, DEFAULT_KEYBINDINGS } = await import("../src/shared/commands.ts");
    const r = resolveKeybindings({ "plugin:test.hello.greet": "Cmd+T", "nope.nothing": "Cmd+Y" });
    expect(r.bindings["plugin:test.hello.greet"]).toEqual(["Cmd+T"]);
    expect(DEFAULT_KEYBINDINGS["file.newTerminal"]).toContain("Cmd+T");
    expect(r.bindings["file.newTerminal"]).not.toContain("Cmd+T");
    expect(r.errors).toEqual(['unknown command "nope.nothing"']);
  });
});

describe("the test plugin", () => {
  const manifest = (): PluginManifest => {
    const r = parsePluginManifest(JSON.parse(fs.readFileSync(path.join(FIXTURE, "package.json"), "utf8")));
    if (!r.ok) throw new Error(r.errors.join("\n"));
    return r.value;
  };

  it("has a manifest cmd takes", () => {
    const m = manifest();
    expect(m.id).toBe("test.hello");
    expect(m.contributes.windows.map((w) => w.name)).toEqual(["hello", "panel"]);
  });

  it("is built with the template's esbuild configs (dist/ is current: node build.mjs)", async () => {
    const { build } = createRequire(path.join(import.meta.dirname, "../../relay/package.json"))("esbuild") as typeof import("esbuild");
    const configs = await import(pathToFileURL(path.join(FIXTURE, "build.mjs")).href);
    for (const half of ["main", "view"] as const) {
      const out = await build({ ...configs[half], absWorkingDir: FIXTURE, write: false });
      expect(out.outputFiles[0]!.text, `dist/${half}.js`).toBe(fs.readFileSync(path.join(FIXTURE, `dist/${half}.js`), "utf8"));
    }
    expect(fs.readFileSync(path.join(FIXTURE, "dist/view.css"), "utf8")).toBe(fs.readFileSync(path.join(FIXTURE, "src/view.css"), "utf8"));
  });

  it("has a theme cmd takes", () => {
    const m = manifest();
    const t = parseTheme(JSON.parse(fs.readFileSync(path.join(FIXTURE, "themes/sunrise.json"), "utf8")), m.id, m.contributes.themes[0]!);
    expect(t).toMatchObject({ id: "plugin:test.hello/sunrise", title: "Sunrise", appearance: "light" });
    expect(parseTheme({ appearance: "dim" }, m.id, m.contributes.themes[0]!)).toEqual({ error: expect.stringContaining("appearance") });
  });
});

// ── the view half, over a fake app ───────────────────────

const win = (id: string, kind: string, state: Record<string, unknown> = {}): AppWindow => ({ id, kind, title: "Hi", workspaceId: "w1", createdAt: 0, updatedAt: 0, state });

function fakeApp(info: PluginInfo) {
  let state: HostState = {
    windows: new Map([["x1", win("x1", pluginKind(info.id, "hello"))]]),
    panes: new Map(),
    agents: new Map(),
    workspaces: new Map([["w1", { id: "w1", name: "blog", root: "/src/blog", home: false, icon: null, order: 0, closedAt: null, createdAt: 0, lastActiveAt: 0, view: {} }]]),
    workspaceId: "w1",
    settings: { settings: {} as HostState["settings"]["settings"] },
  };
  const listeners = new Set<() => void>();
  const events = new Set<(plugin: string, event: string, data: unknown) => void>();
  const views = new Map<string, { view: WindowView; provider: WindowViewProvider; handle: (w: AppWindow) => HandleController }>();
  const commands = new Map<string, HostCommand>();
  const calls: [string, unknown][] = [];
  const toasts: string[] = [];
  const statuses = new Map<string, string | null>();
  let pending: { provider: WindowViewProvider; handle: (w: AppWindow) => HandleController } | null = null;
  const host: AppHost = {
    state: () => state,
    onState: (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
    call: (async (method: string, params: unknown) => {
      calls.push([method, params]);
      if (method === "plugins.call") return { pong: (params as { params: unknown }).params };
      if (method === "window.open") return win("x9", (params as { kind: string }).kind);
      return null;
    }) as AppHost["call"],
    onPluginEvent: (fn) => (events.add(fn), () => void events.delete(fn)),
    registerView: (view) => {
      views.set(view.kind, { view, ...pending! });
      return () => void views.delete(view.kind);
    },
    registerCommand: (id, _plugin, c) => (commands.set(id, c), () => void commands.delete(id)),
    setStatus: (id, s) => statuses.set(id, s?.label ?? null),
    select: () => {},
    selected: () => null,
    toast: (m) => void toasts.push(m),
    windowComponent: (_info, provider, handle) => ((pending = { provider, handle }), () => null),
  };
  return {
    host,
    views,
    commands,
    calls,
    toasts,
    statuses,
    listeners,
    emit: (plugin: string, event: string, data: unknown) => events.forEach((fn) => fn(plugin, event, data)),
    setState: (next: Partial<HostState>) => ((state = { ...state, ...next }), listeners.forEach((fn) => fn())),
  };
}

let info: PluginInfo;
beforeAll(() => {
  const r = parsePluginManifest(JSON.parse(fs.readFileSync(path.join(FIXTURE, "package.json"), "utf8")));
  if (!r.ok) throw new Error(r.errors.join("\n"));
  const m = r.value;
  info = { id: m.id, title: m.title, version: m.version, icon: m.icon, source: "linked", path: FIXTURE, enabled: true, state: "active", api: m.api, permissions: [], contributes: m.contributes, view: { url: "cmd-plugin://test.hello/dist/view.js", styles: "cmd-plugin://test.hello/dist/view.css" } };
});

/** The loader with the fake app: cmd-plugin:// URLs import the fixture's files. */
async function loader(app: ReturnType<typeof fakeApp>, failing?: string) {
  let fail = failing;
  const l = await import("../src/renderer/src/plugins/loader.ts");
  const styles: string[] = [];
  const deps = {
    host: app.host,
    installHost: async () => {},
    importModule: async (url: string) => {
      if (fail && url.includes(fail)) throw new Error("SyntaxError: Unexpected token");
      const u = new URL(url);
      return import(pathToFileURL(path.join(FIXTURE, u.pathname)).href);
    },
    addStyle: (url: string) => (styles.push(url), () => void styles.splice(styles.indexOf(url), 1)),
  };
  return { ...l, deps, styles, fixed: () => (fail = undefined) };
}

describe("a plugin's view half", () => {
  let stop: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await stop?.();
    document.body.replaceChildren();
  });

  it("loads, draws its windows, runs its command, follows its setting, and is taken back when it stops", async () => {
    const app = fakeApp(info);
    const l = await loader(app);
    stop = l.stopAll;
    await l.syncViews([info], l.deps);
    expect(l.viewStatus("test.hello")).toEqual({ state: "active" });
    expect(l.styles).toEqual(["cmd-plugin://test.hello/dist/view.css"]);
    expect([...app.views.keys()]).toEqual([pluginKind("test.hello", "hello"), pluginKind("test.hello", "panel")]);
    expect([...app.commands.keys()]).toEqual(["plugin:test.hello.greet"]);

    // The plain DOM window: drawn into the container, following its setting and its window.
    const hello = app.views.get(pluginKind("test.hello", "hello"))!;
    const c = hello.handle(app.host.state().windows.get("x1")!);
    const el = document.createElement("div");
    const undo = hello.provider.mount(el, c.handle);
    expect(el.textContent).toBe("Hello from Hi (not selected)");
    expect(app.statuses.get("x1")).toBe("Plain DOM");
    app.setState({ settings: { settings: { "plugins.test.hello.greeting": "Moin" } as never } });
    expect(el.textContent).toBe("Moin from Hi (not selected)");
    c.update({ win: app.host.state().windows.get("x1")!, focused: true, placement: "board" });
    expect(el.textContent).toBe("Moin from Hi (selected)");
    // Its menu, through the app's menu entries.
    const menu = hello.view.menu!(app.host.state().windows.get("x1")!);
    (menu[0] as { run: () => void }).run();
    expect(app.toasts).toEqual(["Moin!"]);
    if (typeof undo === "function") undo();
    expect(el.textContent).toBe("");

    // The React window: cmd's kit and the API's hooks, the app's React.
    const panel = app.views.get(pluginKind("test.hello", "panel"))!;
    expect(panel.view.describe!(win("x2", pluginKind("test.hello", "panel")))).toEqual({ name: undefined, place: undefined, kind: null, icon: undefined });
    const pc = panel.handle(win("x2", pluginKind("test.hello", "panel"), { count: 2 }));
    const box = document.createElement("div");
    document.body.append(box);
    const { act } = await import("react");
    let unmount: ReturnType<WindowViewProvider["mount"]>;
    await act(async () => void (unmount = panel.provider.mount(box, pc.handle)));
    expect(box.textContent).toContain("Moin, blog");
    expect(box.textContent).toContain("Clicked 2 times");
    await act(async () => box.querySelector("button")!.click());
    expect(app.calls).toContainEqual(["window.update", { id: "x2", state: { count: 3 } }]);
    await act(async () => (typeof unmount === "function" ? unmount() : undefined));
    // Unmounted after the commit that took its window away (a root inside another may not unmount during it).
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(box.textContent).toBe("");

    // Its command, with the API's context.
    app.commands.get("plugin:test.hello.greet")!.run({ workspace: app.host.state().workspaces.get("w1"), state: app.host.state(), editing: false, folder: "/src/blog" } as never);
    expect(app.toasts.at(-1)).toBe("Moin from blog");

    // Turned off: everything it registered is gone, its stylesheet too.
    await l.syncViews([{ ...info, state: "disabled", enabled: false }], l.deps);
    expect(app.views.size).toBe(0);
    expect(app.commands.size).toBe(0);
    expect(l.styles).toEqual([]);
    expect(l.viewStatus("test.hello")).toBeUndefined();
    expect(app.listeners.size).toBe(0);
  });

  it("reports a view half that doesn't load, and keeps the others", async () => {
    const app = fakeApp(info);
    const l = await loader(app, "other.broken");
    stop = l.stopAll;
    const broken: PluginInfo = { ...info, id: "other.broken", view: { url: "cmd-plugin://other.broken/dist/view.js" } };
    await l.syncViews([broken, info], l.deps);
    expect(l.viewStatus("other.broken")).toEqual({ state: "failed", error: "SyntaxError: Unexpected token" });
    expect(l.viewStatus("test.hello")).toEqual({ state: "active" });
    // Tried again with the next list from the core: still failing, then loading.
    await l.syncViews([broken, info], l.deps);
    expect(l.viewStatus("other.broken")?.state).toBe("failed");
    l.fixed();
    await l.syncViews([broken, info], l.deps);
    expect(l.viewStatus("other.broken")).toEqual({ state: "active" });
  });
});

describe("the ViewContext", () => {
  it("talks to its core half, follows its events, and refuses what its manifest doesn't declare", async () => {
    const app = fakeApp(info);
    const { ctx, dispose } = createViewContext(info, app.host);
    expect(ctx.api.version).toMatch(/^1\./);
    expect(ctx.api.has("windows.registerView")).toBe(true);
    expect(ctx.api.has("windows.teleport")).toBe(false);
    await expect(ctx.rpc.call("ping", { n: 1 })).resolves.toEqual({ pong: { n: 1 } });
    expect(app.calls).toContainEqual(["plugins.call", { plugin: "test.hello", method: "ping", params: { n: 1 } }]);
    const got: unknown[] = [];
    ctx.rpc.on("tick", (d) => void got.push(d));
    app.emit("test.hello", "tick", 1);
    app.emit("someone.else", "tick", 2);
    app.emit("test.hello", "tock", 3);
    expect(got).toEqual([1]);
    expect(() => ctx.windows.registerView("nope", { mount: () => {} })).toThrow(/contributes\.windows/);
    expect(() => ctx.commands.register("nope", { run: () => {} })).toThrow(/contributes\.commands/);
    expect(ctx.settings.get("greeting")).toBe("Hello");
    expect(ctx.workspaces.current()).toEqual({ id: "w1", name: "blog", root: "/src/blog", home: false, open: true, branch: null });
    expect(ctx.windows.list()).toEqual([{ id: "x1", kind: pluginKind("test.hello", "hello"), title: "Hi", workspace: "w1", state: {} }]);
    // registerView draws a window under the kind the core gave its type (a built-in plugin's legacyKind too).
    const legacy = createViewContext({ ...info, id: "cmd.old", contributes: { ...info.contributes, windows: [{ ...info.contributes.windows[0]!, kind: "old" }] } }, app.host);
    legacy.ctx.windows.registerView("hello", { mount: () => {} });
    expect(app.views.has("old")).toBe(true);
    legacy.dispose();
    expect(app.views.has("old")).toBe(false);
    // windows.open takes its own windows by their short name, as the core half does, and cmd's kinds as they are.
    expect((await ctx.windows.open({ kind: "panel" })).kind).toBe(pluginKind("test.hello", "panel"));
    expect((await ctx.windows.open({ kind: "browser" })).kind).toBe("browser");
    // Only cmd's settings that are API.
    app.setState({ settings: { settings: { "theme.appearance": "light" } as never } });
    expect(ctx.settings.getApp("theme.appearance")).toBe("light");
    expect(() => ctx.settings.getApp("remote.access" as never)).toThrow(/isn't one of cmd's settings plugins read/);
    // A listener that throws is the plugin's problem, not the app's.
    ctx.windows.onDidChange(() => {
      throw new Error("plugin bug");
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => app.setState({ windows: new Map() })).not.toThrow();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
    dispose();
    expect(app.listeners.size).toBe(0);
  });
});
