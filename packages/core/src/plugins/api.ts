// The plugin API (@cmd/api's PluginContext) over the core's services: the one place that
// maps one onto the other, so the core can change underneath without plugins noticing.
// The rest of the core takes only API_VERSION from @cmd/api (the loader also maps plugins'
// imports of it). Each namespace is a thin call into a service or into a method as the core
// calls it (CoreContext.call), and every shape a plugin sees
// (Window, Agent, Terminal, Workspace) is made here from the protocol's (the to* functions).
//
// Plugin code runs through the runtime's guard (listeners: a throw turns the plugin off) or
// answer (handlers with a caller: a throw goes back to that caller). Everything a plugin
// registers goes into its Scope, undone when it stops.

import { API_VERSION, APP_EVENTS, APP_SETTINGS, type Agent, type AppEvents, type AppEventType, type Caller, type Change, type Json, type Plugin, type PluginContext, type Terminal, type Window, type WindowTypeProvider, type Workspace, type OpenTarget as ApiOpenTarget } from "@cmd/api";
import { isSettingKey, pluginCommandId, pluginKind, pluginSettingKey, workspaceBranch, type Agent as CoreAgent, type AgentKind, type AppWindow, type DataEvent, type Pane, type PluginManifest, type Workspace as CoreWorkspace } from "@cmd/protocol";
import { logger } from "@cmd/protocol/node";
import type { CoreContext } from "../kernel/context.ts";
import { terminalWindow } from "../windows/manager.ts";
import type { OpenTarget } from "../windows/types.ts";
import type { Disposable, Scope } from "./scope.ts";
import type { PluginStorage } from "./state.ts";
import type { WidgetSecrets } from "../widgets/secrets.ts";

export { API_VERSION };
export type { Caller, Plugin, PluginContext, WindowTypeProvider };

type Fn = (...args: never[]) => unknown;

/** What the host gives the API for one activation of one plugin. */
export interface PluginRuntime {
  manifest: PluginManifest;
  dir: string;
  scope: Scope;
  /** Command handlers, rpc handlers and window type providers it registered, by name. */
  commands: Map<string, (...args: Json[]) => unknown>;
  handlers: Map<string, (params: Json, caller: Caller) => unknown>;
  providers: Map<string, WindowTypeProvider>;
  /** Its window types' kinds, by name (plugin:<id>/<name>, or a built-in plugin's legacyKind). */
  kinds: Map<string, string>;
  /** Run plugin code nobody waits on (a listener): a throw or rejection turns the plugin off. */
  guard(what: string, fn: () => unknown): void;
  /** Run any plugin command, by its app id. */
  execute(id: string, args: Json[]): Promise<unknown>;
}

export interface ApiDeps {
  core: CoreContext;
  hub: EventHub;
  storage: PluginStorage;
  secrets: WidgetSecrets;
}

// ── the model, as plugins see it ─────────────────────────

const json = (v: unknown) => v as Record<string, Json>;

export const toWindow = (w: AppWindow): Window => ({ id: w.id, kind: w.kind, title: w.title, workspace: w.workspaceId, state: json(w.state) });

export const toAgent = (a: CoreAgent): Agent => ({
  id: a.id,
  kind: a.kind,
  name: a.name,
  state: a.state,
  since: a.stateSince,
  workspace: a.workspaceId,
  cwd: a.cwd,
  terminal: a.paneId,
  parent: a.parentId,
  lastMessage: a.lastMessage,
});

export const toTerminal = (p: Pane): Terminal => ({ id: p.id, workspace: p.workspaceId, title: p.title, cwd: p.cwd, foreground: p.foreground, agent: p.agentId, exitCode: p.exitCode });

/** A workspace as plugins see it; its branch from its terminals, as the view half's (workspaceBranch). */
export const toWorkspace = (w: CoreWorkspace, panes: Iterable<Pane>): Workspace => ({ id: w.id, name: w.name, root: w.root, home: w.home, open: w.closedAt === null, branch: workspaceBranch(w, panes) });

export const toOpenTarget = (t: OpenTarget): ApiOpenTarget => (t.type === "path" ? { type: "path", path: t.path, isDir: t.isDir, ext: t.ext } : { type: "url", url: t.url, scheme: t.scheme });

/** The workspace you were last in. */
function currentWorkspace(core: Pick<CoreContext, "workspaces">): CoreWorkspace {
  return core.workspaces.list().reduce<CoreWorkspace | null>((best, w) => (!best || w.lastActiveAt > best.lastActiveAt ? w : best), null) ?? core.workspaces.home();
}

// ── the app's events, as plugins see them ────────────────

interface Channels extends AppEvents {
  windows: Change<Window>;
  agents: Change<Agent>;
  terminals: Change<Terminal>;
  workspaces: Change<Workspace>;
}

/**
 * The core's emitters, listened to once for every plugin and mapped to the API's events
 * (onDidChange and events.on). Attached when the first plugin listens.
 */
type HubCore = Pick<CoreContext, "agents" | "windows" | "panes" | "workspaces" | "data">;

export class EventHub {
  #core: HubCore;
  #listeners = new Map<keyof Channels, Set<(e: never) => void>>();
  #detach: (() => void)[] = [];

  constructor(core: HubCore) {
    this.#core = core;
  }

  on<C extends keyof Channels>(channel: C, fn: (e: Channels[C]) => void): () => void {
    if (!this.#detach.length) this.#attach();
    let set = this.#listeners.get(channel);
    if (!set) this.#listeners.set(channel, (set = new Set()));
    set.add(fn as (e: never) => void);
    return () => void set.delete(fn as (e: never) => void);
  }

  #emit<C extends keyof Channels>(channel: C, e: Channels[C]): void {
    const set = this.#listeners.get(channel);
    if (set?.size) for (const fn of [...set]) (fn as (e: Channels[C]) => void)(e);
  }

  #attach(): void {
    const { agents, windows, panes, workspaces, data } = this.#core;
    const sub = <E extends { on: Fn; off: Fn }>(emitter: E, event: string, fn: Fn) => {
      (emitter.on as (e: string, f: Fn) => void)(event, fn);
      this.#detach.push(() => (emitter.off as (e: string, f: Fn) => void)(event, fn));
    };
    // Agents: what changed since the last time each was seen.
    const states = new Map(agents.list().map((a) => [a.id, a.state]));
    const restored = new Set<string>();
    sub(agents, "restored", (a: CoreAgent) => restored.add(a.id));
    sub(agents, "updated", (a: CoreAgent) => {
      const prev = states.get(a.id);
      states.set(a.id, a.state);
      const agent = toAgent(a);
      this.#emit("agents", { type: "updated", value: agent });
      if (prev === undefined && !restored.delete(a.id)) this.#emit("agent.started", { agent });
      if (a.state === "exited" && prev !== undefined && prev !== "exited") this.#emit("agent.stopped", { agent });
      if (a.state === "needs_input" && prev !== "needs_input") this.#emit("agent.waiting", { agent });
    });
    sub(agents, "removed", (id: string) => (states.delete(id), this.#emit("agents", { type: "removed", id })));
    // Windows: the type-made ones, and terminals coming and going.
    const known = new Set(windows.list().map((w) => w.id));
    const opened = (w: AppWindow) => {
      if (known.has(w.id)) return;
      known.add(w.id);
      this.#emit("window.opened", { window: toWindow(w) });
    };
    sub(windows, "updated", (w: AppWindow) => (opened(w), this.#emit("windows", { type: "updated", value: toWindow(w) })));
    sub(windows, "removed", (id: string, w: AppWindow) => {
      known.delete(id);
      this.#emit("windows", { type: "removed", id });
      this.#emit("window.closed", { id, kind: w.kind, workspace: w.workspaceId });
    });
    sub(panes, "updated", (p: Pane) => {
      if (!known.has(p.id)) (opened(terminalWindow(p)), this.#emit("windows", { type: "updated", value: toWindow(terminalWindow(p)) }));
      this.#emit("terminals", { type: "updated", value: toTerminal(p) });
    });
    sub(panes, "removed", (id: string, last: { pane: Pane }) => {
      known.delete(id);
      this.#emit("terminals", { type: "removed", id });
      this.#emit("windows", { type: "removed", id });
      this.#emit("window.closed", { id, kind: "terminal", workspace: last.pane.workspaceId });
    });
    // Workspaces: a change of the one you were last in is "you went to another".
    let current = currentWorkspace(this.#core).id;
    sub(workspaces, "updated", (w: CoreWorkspace) => {
      this.#emit("workspaces", { type: "updated", value: toWorkspace(w, panes.list()) });
      const now = currentWorkspace(this.#core);
      if (now.id !== current) (current = now.id), this.#emit("workspace.changed", { workspace: toWorkspace(now, panes.list()) });
    });
    sub(workspaces, "removed", (id: string) => this.#emit("workspaces", { type: "removed", id }));
    // Commands: their run in the log, once it ended (shell integration).
    sub(data, "recorded", (e: DataEvent) => {
      if (e.type !== "command" || e.until === null || e.until === undefined || !e.paneId) return;
      const d = e.data as { command?: string | null; cwd?: string; exitCode?: number | null };
      this.#emit("command.finished", { terminal: e.paneId, command: d.command ?? null, cwd: d.cwd ?? "", exitCode: d.exitCode ?? null, startedAt: e.at, endedAt: e.until });
    });
  }

  dispose(): void {
    for (const d of this.#detach) d();
    this.#detach = [];
    this.#listeners.clear();
  }
}

// ── the context ──────────────────────────────────────────

const str = (v: unknown, what: string): string => {
  if (typeof v !== "string" || !v) throw new Error(`${what} must be a non-empty string`);
  return v;
};

/** activate(cmd)'s argument for one activation of a plugin. */
export function createPluginContext(rt: PluginRuntime, deps: ApiDeps, log = logger(`plugin:${rt.manifest.id}`)): PluginContext {
  const { core, hub, storage, secrets } = deps;
  const m = rt.manifest;
  const id = m.id;
  const scope = rt.scope;
  const listen = <C extends keyof Channels>(channel: C, what: string, fn: (e: Channels[C]) => void): Disposable =>
    scope.add(hub.on(channel, (e) => rt.guard(what, () => fn(e))));
  const declared = (list: { name: string }[], name: string, where: string) => {
    if (!list.some((x) => x.name === name)) throw new Error(`"${name}" isn't in ${where} of ${id}'s package.json`);
  };
  /** A window kind: one of this plugin's windows by its name, else as given ("browser"). */
  const kindOf = (kind: string) => {
    const w = m.contributes.windows.find((x) => x.name === kind);
    return w ? (rt.kinds.get(w.name) ?? pluginKind(id, kind)) : kind;
  };
  const workspaceOf = (ws: string | undefined) => ws ?? currentWorkspace(core).id;
  const window = async (wid: string) => {
    const w = core.windows.list().find((x) => x.id === wid);
    if (!w) throw new Error(`No window ${wid}`);
    return w;
  };

  const ctx: PluginContext = {
    api: { version: API_VERSION, has: (member: string) => member.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), ctx) !== undefined },
    plugin: { id, version: m.version, path: rt.dir },
    subscriptions: [],
    log,

    commands: {
      register(name, handler) {
        declared(m.contributes.commands, name, "contributes.commands");
        if (rt.commands.has(name)) throw new Error(`${pluginCommandId(id, name)} already has a handler`);
        rt.commands.set(name, handler);
        return scope.add(() => rt.commands.get(name) === handler && rt.commands.delete(name));
      },
      execute: (cid, ...args) => rt.execute(cid.startsWith("plugin:") ? cid : pluginCommandId(id, cid), args),
    },

    windows: {
      registerType(name, provider) {
        declared(m.contributes.windows, name, "contributes.windows");
        if (typeof provider?.create !== "function") throw new Error(`windows.registerType("${name}"): the provider needs a create function`);
        if (rt.providers.has(name)) throw new Error(`${kindOf(name)} already has a provider`);
        const p = provider as unknown as WindowTypeProvider;
        rt.providers.set(name, p);
        return scope.add(() => rt.providers.get(name) === p && rt.providers.delete(name));
      },
      list: async () => core.windows.list().map(toWindow),
      get: async (wid) => {
        const w = core.windows.list().find((x) => x.id === wid);
        return w && toWindow(w);
      },
      open: async (o) => {
        const workspaceId = workspaceOf(o.workspace);
        if ("kind" in o) return toWindow(await core.call("window.open", { kind: kindOf(o.kind), input: o.input ?? {}, workspaceId }));
        const target = "path" in o ? o.path : o.url;
        const w = await core.call("window.openTarget", { target, workspaceId });
        if (!w) throw new Error(`Nothing in cmd opens ${target}`);
        return toWindow(w);
      },
      update: async (wid, patch) => {
        await window(wid);
        return toWindow(await core.call("window.update", { id: wid, state: patch }));
      },
      close: async (wid) => {
        await window(wid);
        await core.call("window.close", { id: wid });
      },
      onDidChange: (fn) => listen("windows", "windows.onDidChange", fn),
    },

    workspaces: {
      list: async () => core.workspaces.list().map((w) => toWorkspace(w, core.panes.list())),
      current: async () => toWorkspace(currentWorkspace(core), core.panes.list()),
      onDidChange: (fn) => listen("workspaces", "workspaces.onDidChange", fn),
    },

    agents: {
      list: async () => core.agents.list().map(toAgent),
      onDidChange: (fn) => listen("agents", "agents.onDidChange", fn),
      start: async (o) => toAgent(await core.call("agent.spawn", { kind: str(o.kind, "agents.start: kind") as AgentKind, prompt: o.prompt, cwd: o.cwd, name: o.name, workspaceId: workspaceOf(o.workspace) })),
      send: async (aid, text, o) => void (await core.call("agent.send", { agentId: aid, text, submit: o?.submit ?? true })),
    },

    terminals: {
      list: async () => core.panes.list().map(toTerminal),
      read: async (tid, o) => (await core.call("pane.read", { paneId: tid, lines: o?.lines })).text,
      open: async (o = {}) => toTerminal(await core.call("pane.create", { cwd: o.cwd, command: o.command, workspaceId: workspaceOf(o.workspace) })),
      type: async (tid, text) => void (await core.call("pane.write", { paneId: tid, data: text })),
      onDidChange: (fn) => listen("terminals", "terminals.onDidChange", fn),
    },

    settings: {
      get: async <T extends Json>(key: string) => {
        const full = pluginSettingKey(id, key);
        if (!core.settings.contributed(full)) throw new Error(`"${key}" isn't in contributes.settings of ${id}'s package.json`);
        return (core.settings.settings as Record<string, unknown>)[full] as T;
      },
      onDidChange(key, fn) {
        const full = pluginSettingKey(id, key);
        if (!m.contributes.settings.some((s) => s.key === key)) throw new Error(`"${key}" isn't in contributes.settings of ${id}'s package.json`);
        // bind runs it once now; onDidChange is for changes only.
        let ready = false;
        const off = core.settings.bind([full as `plugins.${string}`], (s) => ready && rt.guard(`settings.onDidChange(${key})`, () => fn((s as Record<string, unknown>)[full] as Json)));
        ready = true;
        return scope.add(off);
      },
      getApp: async (key) => {
        if (!APP_SETTINGS.includes(key) || !isSettingKey(key)) throw new Error(`"${key}" isn't one of cmd's settings plugins read (${APP_SETTINGS.join(", ")})`);
        return core.settings.settings[key] as never;
      },
    },

    notifications: {
      notify: async (o) => {
        if (o.window) await window(o.window);
        if (o.alarm) core.notifications.alarm(o.window ?? null, o.title, o.body);
        else if (o.window) core.notifications.widget({ windowId: o.window, title: o.title, body: o.body, urgent: false, muted: false });
        else core.notifications.info(o.title, o.body);
      },
    },

    storage: {
      get: async <T extends Json>(key: string) => storage.get(id, str(key, "storage key")) as T | undefined,
      set: async (key, value) => storage.set(id, str(key, "storage key"), value),
      delete: async (key) => storage.delete(id, str(key, "storage key")),
      keys: async () => storage.keys(id),
      secrets: {
        get: async (key) => secrets.get(id)[str(key, "secret key")],
        set: async (key, value) => secrets.set(id, str(key, "secret key"), str(value, "secret value")),
        delete: async (key) => secrets.set(id, str(key, "secret key"), null),
      },
    },

    rpc: {
      handle(method, handler) {
        str(method, "rpc method");
        if (rt.handlers.has(method)) throw new Error(`${id} already handles "${method}"`);
        rt.handlers.set(method, handler);
        return scope.add(() => rt.handlers.get(method) === handler && rt.handlers.delete(method));
      },
      emit: (event, data) => {
        if (scope.closed) return;
        core.broadcast({ type: "plugins.event", plugin: id, event: str(event, "rpc event"), data: data ?? null });
      },
    },

    events: {
      on<E extends AppEventType>(type: E, fn: (e: AppEvents[E]) => void) {
        if (!APP_EVENTS.includes(type)) throw new Error(`"${type}" isn't an app event (${APP_EVENTS.join(", ")})`);
        return listen(type, `events.on(${type})`, fn as (e: Channels[E]) => void);
      },
    },
  };
  return ctx;
}
