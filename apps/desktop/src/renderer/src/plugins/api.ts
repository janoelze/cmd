// The view half's API (@cmd/api/view's ViewContext) over the app: the one place that knows both
// sides. It maps the app's model (protocol's AppWindow, Pane, Agent, Workspace) to the API's
// small stable shapes, a plugin's window views onto the window registry, its commands onto the
// plugin command list, rpc onto plugins.call and plugins.event, and keeps everything a plugin
// registered so the host takes it all back when the plugin stops, also what the plugin forgot.
// What the app gives it (AppHost) is plain functions over the store and the bridge (host wiring:
// app.ts), so a test hands it a fake one.

import type { Agent as ApiAgent, Disposable, Json, OpenOptions, Terminal as ApiTerminal, Window as ApiWindow, Workspace as ApiWorkspace } from "@cmd/api";
import type { Command as ApiCommand, CommandContext as ApiCommandContext, MenuEntry as ApiMenuEntry, Placement, ToastOptions, ViewContext, WindowHandle, WindowStatus as ApiWindowStatus, WindowViewProvider } from "@cmd/api/view";
import { API_VERSION } from "@cmd/api/view";
import { APP_SETTINGS } from "@cmd/api";
import { pluginCommandId, pluginSettingKey, windowKindOf, type Agent, type AppWindow, type Method, type Pane, type Params, type PluginInfo, type Result, type Settings, type Workspace, type WorkspaceId } from "@cmd/protocol";
import { isIconName } from "@cmd/ui";
import type { MenuEntry } from "../lib/context.ts";
import type { WindowStatus } from "../lib/windowActions.ts";
import type { CommandContext } from "../shell/commands/registry.ts";
import type { WindowView } from "../windows/registry.ts";

/** What the app is to a plugin's view half: its state, and what it can do. */
export interface HostState {
  windows: Map<string, AppWindow>;
  panes: Map<string, Pane>;
  agents: Map<string, Agent>;
  workspaces: Map<WorkspaceId, Workspace>;
  workspaceId: WorkspaceId;
  settings: { settings: Settings };
}

/** A view half's command as the app runs it (plugins/commands.ts). */
export interface HostCommand {
  run(c: CommandContext): void;
  when?(c: CommandContext): boolean;
  checked?(c: CommandContext): boolean;
}

/** The app's side, as plain functions (plugins/app.ts wires the real ones). */
export interface AppHost {
  state(): HostState;
  onState(fn: () => void): () => void;
  call<M extends Method>(method: M, params: Params<M>): Promise<Result<M>>;
  /** A core half's rpc.emit (plugins.event). */
  onPluginEvent(fn: (plugin: string, event: string, data: unknown) => void): () => void;
  registerView(view: WindowView): () => void;
  registerCommand(id: string, plugin: string, command: HostCommand): () => void;
  setStatus(id: string, status: WindowStatus | null): void;
  select(id: string): void;
  /** The selected window: what a window opened from a plugin goes beside. */
  selected(): string | null;
  toast(message: string, options: ToastOptions): void;
  /** The host component that draws a plugin's window (PluginView.tsx), given how to make its handle. */
  windowComponent(plugin: PluginInfo, provider: WindowViewProvider, handle: (win: AppWindow) => HandleController): WindowView["View"];
}

// ── the model, as the API has it ─────────────────────────

const json = (v: unknown): Record<string, Json> => (v && typeof v === "object" ? (v as Record<string, Json>) : {});

export function apiWindow(w: AppWindow): ApiWindow {
  return { id: w.id, kind: w.kind, title: w.title, workspace: w.workspaceId, state: json(w.state) };
}

/** A terminal as a window: its id, kind "terminal", its folder in its state. */
export function terminalWindow(p: Pane): ApiWindow {
  return { id: p.id, kind: "terminal", title: cleanTitle(p.title), workspace: p.workspaceId, state: { cwd: p.cwd } };
}

export function apiAgent(a: Agent): ApiAgent {
  return { id: a.id, kind: a.kind, name: a.name, state: a.state, since: a.stateSince, workspace: a.workspaceId, cwd: a.cwd, terminal: a.paneId, parent: a.parentId, lastMessage: a.lastMessage };
}

export function apiTerminal(p: Pane): ApiTerminal {
  return { id: p.id, workspace: p.workspaceId, title: cleanTitle(p.title), cwd: p.cwd, foreground: p.foreground, agent: p.agentId, exitCode: p.exitCode };
}

export function apiWorkspace(w: Workspace, panes: Iterable<Pane> = []): ApiWorkspace {
  // A workspace knows its repository, not its branch: a terminal at its top says which.
  let branch: string | null = null;
  for (const p of panes)
    if (w.git && p.workspaceId === w.id && p.git?.top === w.git.top) {
      branch = p.git.branch;
      break;
    }
  return { id: w.id, name: w.name, root: w.root, home: w.home, open: w.closedAt === null, branch };
}

/** Agents animate a spinner in front of their title: what the board shows is without it (lib/model.ts cleanTitle). */
const cleanTitle = (t: string | undefined) => (t ?? "").replace(/^[\s✳✻✽✶✢·•*◐◑◒◓⠀-⣿]+/u, "").trim();

function apiCommandContext(c: CommandContext): ApiCommandContext {
  const window = c.window ? apiWindow(c.window) : c.pane ? terminalWindow(c.pane) : undefined;
  return { workspace: c.workspace && apiWorkspace(c.workspace, c.state.panes.values()), window, folder: c.folder, editing: c.editing };
}

// ── a window's handle ────────────────────────────────────

/** A window's handle and how the host keeps it current (PluginView.tsx). */
export interface HandleController {
  handle: WindowHandle;
  update(next: { win: AppWindow; focused: boolean; placement: Placement }): void;
  /** The window's view is gone: listeners dropped, its status cleared. */
  close(): void;
}

// ── the context ──────────────────────────────────────────

/** What the API answers `api.has` with: every member this host implements. */
export const MEMBERS: ReadonlySet<string> = new Set([
  "windows.registerView", "windows.list", "windows.onDidChange", "windows.open", "windows.close", "windows.select", "windows.setState", "windows.setStatus",
  "workspaces.current", "workspaces.list", "workspaces.onDidChange",
  "agents.list", "agents.get", "agents.onDidChange",
  "terminals.list", "terminals.onDidChange",
  "commands.register",
  "settings.get", "settings.onDidChange", "settings.getApp",
  "rpc.call", "rpc.on",
  "ui.toast",
]);

/** A view half's context, and how to take back everything it registered. */
export interface PluginContext {
  ctx: ViewContext;
  /** Dispose its subscriptions (calling deactivate is the loader's), then everything the host still tracks. */
  dispose(): void;
}

const once = (fn: () => void): Disposable => {
  let done = false;
  return { dispose: () => void (done || ((done = true), fn())) };
};

/** Run a plugin's code; what it throws is logged under its id, never thrown into the app. */
function guard<A extends unknown[], R>(plugin: string, what: string, fn: (...a: A) => R, fallback: R): (...a: A) => R {
  return (...a) => {
    try {
      return fn(...a);
    } catch (err) {
      console.error(`cmd: plugin ${plugin}: ${what} failed`, err);
      return fallback;
    }
  };
}

/** The API's menu entries as the app's: a plugin's handler runs guarded. */
function appMenu(plugin: string, entries: ApiMenuEntry[] | undefined): MenuEntry[] {
  return (entries ?? []).map((e): MenuEntry => {
    if (e === "-") return "-";
    if ("submenu" in e) return { label: e.label, enabled: e.enabled, submenu: appMenu(plugin, e.submenu) };
    return { label: e.label, enabled: e.enabled, checked: e.checked, run: guard(plugin, `menu "${e.label}"`, e.run, undefined) };
  });
}

function appStatus(plugin: string, s: ApiWindowStatus | null): WindowStatus | null {
  if (!s) return null;
  return { label: s.label, key: s.key, ...(s.action ? { action: { title: s.action.title, run: guard(plugin, "status action", s.action.run, undefined) } } : {}) };
}

/** A plugin's view half's context over the app. */
export function createViewContext(info: PluginInfo, host: AppHost): PluginContext {
  const id = info.id;
  const tracked = new Set<Disposable>();
  /** Keep it to take back on stop; disposing it early forgets it. */
  const track = (undo: () => void): Disposable => {
    const d = once(() => (tracked.delete(d), undo()));
    tracked.add(d);
    return d;
  };
  const subscriptions: Disposable[] = [];

  /** A listener on the store that calls `listener` with `value()` when one of `deps` changes (by identity). */
  const follow = <T>(deps: () => unknown[], value: () => T, listener: (v: T) => void, what: string): Disposable => {
    let last = deps();
    const fn = guard(id, what, listener, undefined);
    return track(
      host.onState(() => {
        const now = deps();
        if (now.every((d, i) => d === last[i])) return;
        last = now;
        fn(value());
      }),
    );
  };

  const windowsList = (): ApiWindow[] => {
    const s = host.state();
    return [...[...s.panes.values()].map(terminalWindow), ...[...s.windows.values()].map(apiWindow)];
  };
  const current = (): ApiWorkspace => {
    const s = host.state();
    const w = s.workspaces.get(s.workspaceId);
    return w ? apiWorkspace(w, s.panes.values()) : { id: s.workspaceId, name: "", root: "", home: false, open: true, branch: null };
  };
  /** A window kind: one of this plugin's windows by its short name, else as given ("browser"), as the core half's. */
  const kindOf = (kind: string) => {
    const w = info.contributes.windows.find((x) => x.name === kind);
    return w ? windowKindOf(id, w) : kind;
  };
  const settingDef = (key: string) => info.contributes.settings.find((d) => d.key === key);
  const settingValue = (key: string): Json => {
    const v = (host.state().settings.settings as unknown as Record<string, unknown>)[pluginSettingKey(id, key)];
    return (v === undefined ? (settingDef(key)?.default ?? null) : v) as Json;
  };

  const ctx: ViewContext = {
    api: { version: API_VERSION, has: (member) => MEMBERS.has(member) },
    plugin: { id, version: info.version },
    subscriptions,

    windows: {
      registerView(name, provider) {
        const contributed = info.contributes.windows.find((w) => w.name === name);
        if (!contributed) throw new Error(`registerView: "${name}" isn't in contributes.windows of ${id}'s package.json`);
        const kind = windowKindOf(id, contributed);
        const view: WindowView = {
          kind,
          View: host.windowComponent(info, provider, (win) => windowHandle(win)),
          describe: provider.describe
            ? (w) => {
                const d = guard(id, "describe", provider.describe!, {})(apiWindow(w));
                return { name: d.name, place: d.place, kind: d.kind, icon: isIconName(d.icon) ? d.icon : undefined };
              }
            : undefined,
          menu: provider.menu && ((w) => appMenu(id, guard(id, "menu", provider.menu!, [])(apiWindow(w)))),
          actions: provider.actions && ((w) => appMenu(id, guard(id, "actions", provider.actions!, [])(apiWindow(w)))),
          titleMenu: provider.titleMenu
            ? (w) => {
                const t = guard(id, "titleMenu", provider.titleMenu!, { label: "", entries: [] })(apiWindow(w));
                return { label: t.label, entries: appMenu(id, t.entries) };
              }
            : undefined,
        };
        return track(host.registerView(view));
      },
      list: windowsList,
      onDidChange: (fn) => follow(() => [host.state().windows, host.state().panes], windowsList, fn, "windows.onDidChange"),
      async open(o: OpenOptions) {
        const placement = { workspaceId: o.workspace, openerId: host.selected() ?? undefined };
        const w = "kind" in o ? await host.call("window.open", { ...placement, kind: kindOf(o.kind), input: o.input }) : await host.call("window.openTarget", { ...placement, target: "path" in o ? o.path : o.url });
        if (!w) throw new Error(`Nothing opens ${"path" in o ? o.path : "url" in o ? o.url : "that"}`);
        host.select(w.id);
        return apiWindow(w);
      },
      async close(windowId) {
        await host.call("window.close", { id: windowId });
      },
      select: (windowId) => host.select(windowId),
      async setState(windowId, patch) {
        await host.call("window.update", { id: windowId, state: patch });
      },
      setStatus: (windowId, status) => host.setStatus(windowId, appStatus(id, status)),
    },

    workspaces: {
      current,
      list: () => {
        const s = host.state();
        return [...s.workspaces.values()].filter((w) => w.closedAt === null).sort((a, b) => a.order - b.order).map((w) => apiWorkspace(w, s.panes.values()));
      },
      onDidChange: (fn) => follow(() => [host.state().workspaceId, host.state().workspaces], current, fn, "workspaces.onDidChange"),
    },

    agents: {
      list: () => [...host.state().agents.values()].map(apiAgent),
      get: (agentId) => {
        const a = host.state().agents.get(agentId);
        return a && apiAgent(a);
      },
      onDidChange: (fn) => follow(() => [host.state().agents], () => [...host.state().agents.values()].map(apiAgent), fn, "agents.onDidChange"),
    },

    terminals: {
      list: () => [...host.state().panes.values()].map(apiTerminal),
      onDidChange: (fn) => follow(() => [host.state().panes], () => [...host.state().panes.values()].map(apiTerminal), fn, "terminals.onDidChange"),
    },

    commands: {
      register(name, command: ApiCommand) {
        if (!info.contributes.commands.some((c) => c.name === name)) throw new Error(`commands.register: "${name}" isn't in contributes.commands of ${id}'s package.json`);
        return track(
          host.registerCommand(pluginCommandId(id, name), id, {
            run: (c) => guard(id, `command ${name}`, command.run, undefined)(apiCommandContext(c)),
            when: command.when && ((c) => guard(id, `command ${name} (when)`, command.when!, false)(apiCommandContext(c))),
            checked: command.checked && ((c) => guard(id, `command ${name} (checked)`, command.checked!, false)(apiCommandContext(c))),
          }),
        );
      },
    },

    settings: {
      get: <T extends Json>(key: string) => settingValue(key) as T,
      onDidChange: (key, fn) => {
        let last = JSON.stringify(settingValue(key));
        const listener = guard(id, `settings.onDidChange(${key})`, fn, undefined);
        return track(
          host.onState(() => {
            const v = settingValue(key);
            const text = JSON.stringify(v);
            if (text !== last) (last = text), listener(v);
          }),
        );
      },
      getApp: (key) => {
        if (!APP_SETTINGS.includes(key)) throw new Error(`"${key}" isn't one of cmd's settings plugins read (${APP_SETTINGS.join(", ")})`);
        return (host.state().settings.settings as unknown as Record<string, unknown>)[key] as never;
      },
    },

    rpc: {
      call: <T>(method: string, params?: Json) => host.call("plugins.call", { plugin: id, method, params }) as Promise<T>,
      on: (event, fn) => {
        const listener = guard(id, `rpc.on(${event})`, fn, undefined);
        return track(host.onPluginEvent((plugin, e, data) => plugin === id && e === event && listener(data as Json)));
      },
    },

    ui: {
      toast: (message, options = {}) => host.toast(message, { ...options, action: options.action && { label: options.action.label, run: guard(id, "toast action", options.action.run, undefined) } }),
    },
  };

  /** A window's handle: its fields read the latest the host gave it. */
  function windowHandle(first: AppWindow): HandleController {
    let now = { win: first, focused: false, placement: "board" as Placement };
    const listeners = new Set<(h: WindowHandle) => void>();
    let closed = false;
    const handle: WindowHandle = {
      get id() {
        return now.win.id;
      },
      get kind() {
        return now.win.kind;
      },
      get title() {
        return now.win.title;
      },
      get state() {
        return json(now.win.state);
      },
      get focused() {
        return now.focused;
      },
      get placement() {
        return now.placement;
      },
      context: ctx,
      onDidChange: (fn) => {
        const listener = guard(id, "window onDidChange", fn, undefined);
        listeners.add(listener);
        return track(() => listeners.delete(listener));
      },
      setState: (patch) => ctx.windows.setState(now.win.id, patch),
      setStatus: (status) => ctx.windows.setStatus(now.win.id, status),
    };
    return {
      handle,
      update(next) {
        if (closed || (next.win === now.win && next.focused === now.focused && next.placement === now.placement)) return;
        now = next;
        for (const fn of [...listeners]) fn(handle);
      },
      close() {
        closed = true;
        listeners.clear();
        host.setStatus(now.win.id, null);
      },
    };
  }

  return {
    ctx,
    dispose() {
      for (const d of subscriptions.splice(0)) guard(id, "a subscription's dispose", () => d.dispose(), undefined)();
      for (const d of [...tracked]) d.dispose();
    },
  };
}
