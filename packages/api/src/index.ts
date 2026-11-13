// @cmd/api: the plugin API, core half. A plugin's `main` module default-exports
// definePlugin({ activate(cmd) { … } }); the core imports it and calls activate with a
// PluginContext. The API speaks the product's words (workspaces, windows, agents,
// terminals, commands, settings) and owns its types: they are small, stable shapes the
// host maps from the core's own model, never the protocol's types themselves.
//
// Rules of the surface: everything registered returns a Disposable, disposed with the
// plugin (the host also takes back whatever a plugin forgot); calls into the app are
// async, so the core half could move to a process of its own without an API change.
// Within major 1 the surface only grows; every member says when it came (@since).

export { API_VERSION } from "./version.ts";

// ── basics ───────────────────────────────────────────────

/**
 * Something to undo: a registration, a listener. Push it onto `cmd.subscriptions`
 * and it is disposed when the plugin deactivates.
 * @since 1.0.0
 */
export interface Disposable {
  /** Undo it. Calling it twice does nothing. @since 1.0.0 */
  dispose(): void;
}

/**
 * Listen for changes: returns the Disposable that stops listening.
 * @since 1.0.0
 */
export type Listen<T> = (listener: (e: T) => void) => Disposable;

/** JSON values: what crosses between the halves, the CLI and storage. @since 1.0.0 */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/** A plugin's log, in cmd's logs under the scope `plugin:<id>`. @since 1.0.0 */
export interface Log {
  /** @since 1.0.0 */
  debug(message: string, ...extra: unknown[]): void;
  /** @since 1.0.0 */
  info(message: string, ...extra: unknown[]): void;
  /** @since 1.0.0 */
  warn(message: string, ...extra: unknown[]): void;
  /** @since 1.0.0 */
  error(message: string, ...extra: unknown[]): void;
}

// ── the model ────────────────────────────────────────────

/** Ids are opaque strings. @since 1.0.0 */
export type WorkspaceId = string;
/** A window's id; a terminal window's id is its terminal's. @since 1.0.0 */
export type WindowId = string;
/** @since 1.0.0 */
export type AgentId = string;
/** @since 1.0.0 */
export type TerminalId = string;

/**
 * A folder you work in, with everything opened for it.
 * @since 1.0.0
 */
export interface Workspace {
  /** @since 1.0.0 */
  id: WorkspaceId;
  /** @since 1.0.0 */
  name: string;
  /** Its folder (absolute, canonical). @since 1.0.0 */
  root: string;
  /** The home workspace (the home folder). @since 1.0.0 */
  home: boolean;
  /** Open in the switcher; false: closed and kept as a recent one. @since 1.0.0 */
  open: boolean;
  /** The branch checked out at its repository's top, as its terminals there say; null outside a repository, when detached, or while none of its terminals is there. @since 1.0.0 */
  branch: string | null;
}

/**
 * A window: a terminal, a browser, a file, a widget. `state` belongs to its type.
 * @since 1.0.0
 */
export interface Window {
  /** @since 1.0.0 */
  id: WindowId;
  /**
   * Its type, an opaque string: compare it, don't parse it. The kinds that are API are
   * WINDOW_KINDS ("terminal", "browser", "files", "text") and your own windows' (what
   * windows.open takes by your window's short name); any other is cmd's to change.
   * @since 1.0.0
   */
  kind: string;
  /** @since 1.0.0 */
  title: string;
  /** @since 1.0.0 */
  workspace: WorkspaceId;
  /** The type's state (JSON). For your own types, what your `create` and `update` returned. @since 1.0.0 */
  state: Record<string, Json>;
}

/**
 * What an agent is doing. "needs_input": it waits for you (a question, a permission);
 * "done": it finished its turn; "exited": its process ended; "failed": it stopped with an error.
 * @since 1.0.0
 */
export type AgentState = "starting" | "working" | "idle" | "needs_input" | "done" | "exited" | "failed";

/**
 * A coding agent (Claude Code, Codex, …) running in a terminal.
 * @since 1.0.0
 */
export interface Agent {
  /** @since 1.0.0 */
  id: AgentId;
  /** "claude", "codex", "gemini", … @since 1.0.0 */
  kind: string;
  /** Its name, given by you or the AI; null until it has one. @since 1.0.0 */
  name: string | null;
  /** @since 1.0.0 */
  state: AgentState;
  /** When it entered `state` (epoch ms). @since 1.0.0 */
  since: number;
  /** @since 1.0.0 */
  workspace: WorkspaceId;
  /** Its working folder. @since 1.0.0 */
  cwd: string;
  /** The terminal it runs in; null once that is gone. @since 1.0.0 */
  terminal: TerminalId | null;
  /** The agent that started it (a subagent's or a spawned agent's parent); null for one you started. @since 1.0.0 */
  parent: AgentId | null;
  /** The last thing it said, short; null if nothing yet. @since 1.0.0 */
  lastMessage: string | null;
}

/**
 * A terminal session (a shell, or the program it was opened with).
 * @since 1.0.0
 */
export interface Terminal {
  /** Also the id of the window that shows it. @since 1.0.0 */
  id: TerminalId;
  /** @since 1.0.0 */
  workspace: WorkspaceId;
  /** @since 1.0.0 */
  title: string;
  /** Its current folder. @since 1.0.0 */
  cwd: string;
  /** The program in the foreground ("zsh", "claude", "vim"). @since 1.0.0 */
  foreground: string;
  /** The agent running in it, if any. @since 1.0.0 */
  agent: AgentId | null;
  /** null while it runs; its exit code once it ended. @since 1.0.0 */
  exitCode: number | null;
}

/**
 * A change to a list: what was added or changed (its new value), or removed (its id).
 * @since 1.0.0
 */
export type Change<T, Id = string> = { type: "updated"; value: T } | { type: "removed"; id: Id };

// ── window types ─────────────────────────────────────────

/**
 * Something `open` was asked to open and routed to your type (by the `opens` rules in
 * your manifest).
 * @since 1.0.0
 */
export type OpenTarget = { type: "path"; path: string; isDir: boolean; ext: string } | { type: "url"; url: string; scheme: string };

/**
 * The core half of a window type: its state. Title, icon, role and what it opens come
 * from the manifest's `contributes.windows`; how it looks from the view half (registerView).
 * @since 1.0.0
 */
export interface WindowTypeProvider<S extends Record<string, Json> = Record<string, Json>> {
  /** The first state and title, from what it was opened with; throw to refuse the input. @since 1.0.0 */
  create(input: Record<string, Json>): { state: S; title: string };
  /** Apply a patch (from your view half's setState or windows.update); the new state, and a new title if it changed. @since 1.0.0 */
  update?(state: S, patch: Record<string, Json>): { state: S; title?: string };
  /** Turn an `open` target into the input for `create`. @since 1.0.0 */
  fromTarget?(target: OpenTarget): Record<string, Json>;
  /** What a paired phone may see of the state; nothing unless given. @since 1.0.0 */
  remoteState?(state: S): Record<string, Json>;
}

/**
 * cmd's own window kinds that are API (Window.kind): a terminal, a browser, a file browser, a
 * text editor. Other kinds of cmd's own windows aren't, and may change.
 * @since 1.0.0
 */
export type WindowKind = "terminal" | "browser" | "files" | "text";

/** The WindowKinds, for code that checks one at run time. @since 1.0.0 */
export const WINDOW_KINDS: readonly WindowKind[] = ["terminal", "browser", "files", "text"];

/**
 * What to open: a window of a kind (with its input), a path or a URL (routed like `open`).
 * `kind`: one of your windows by its short name (`contributes.windows[].name`), or a WindowKind.
 * `workspace`: where (default: the one you were last in).
 * @since 1.0.0
 */
export type OpenOptions = ({ kind: string; input?: Record<string, Json> } | { path: string } | { url: string }) & { workspace?: WorkspaceId };

/**
 * cmd's own settings a plugin may read (settings.getApp): how cmd looks. No other setting is API.
 * @since 1.0.0
 */
export interface AppSettings {
  /** "auto" (follow the system), "dark" or "light". @since 1.0.0 */
  "theme.appearance": "auto" | "dark" | "light";
  /** The theme's id in dark appearance. @since 1.0.0 */
  "theme.dark": string;
  /** The theme's id in light appearance. @since 1.0.0 */
  "theme.light": string;
  /** The code font, a CSS font-family list. @since 1.0.0 */
  "font.code": string;
  /** The code font's size, px. @since 1.0.0 */
  "font.codeSize": number;
  /** The reading font, a CSS font-family list ("": the system font). @since 1.0.0 */
  "font.text": string;
  /** The reading font's size, px. @since 1.0.0 */
  "font.textSize": number;
}

/** The names of AppSettings, for code that checks one at run time. @since 1.0.0 */
export const APP_SETTINGS: readonly (keyof AppSettings)[] = ["theme.appearance", "theme.dark", "theme.light", "font.code", "font.codeSize", "font.text", "font.textSize"];

// ── app events ───────────────────────────────────────────

/**
 * The app events a plugin can follow with `cmd.events.on`. The set is open: a minor version of
 * the API may add events (never remove or change one), so a plugin that handles events by
 * name, from AppEventType or APP_EVENTS, must ignore names it doesn't know.
 * @since 1.0.0
 */
export interface AppEvents {
  /** An agent started. @since 1.0.0 */
  "agent.started": { agent: Agent };
  /** An agent's process ended. @since 1.0.0 */
  "agent.stopped": { agent: Agent };
  /** An agent waits for you (needs_input). @since 1.0.0 */
  "agent.waiting": { agent: Agent };
  /** A command run in a terminal finished (shell integration). @since 1.0.0 */
  "command.finished": { terminal: TerminalId; command: string | null; cwd: string; exitCode: number | null; startedAt: number; endedAt: number };
  /** A window opened. @since 1.0.0 */
  "window.opened": { window: Window };
  /** A window closed. @since 1.0.0 */
  "window.closed": { id: WindowId; kind: string; workspace: WorkspaceId };
  /** You went to another workspace. @since 1.0.0 */
  "workspace.changed": { workspace: Workspace };
}

/** An app event's name. More may come in a minor version: ignore the ones you don't know. @since 1.0.0 */
export type AppEventType = keyof AppEvents;

/** The names of AppEvents, for code that checks one at run time (it grows in minor versions). @since 1.0.0 */
export const APP_EVENTS: readonly AppEventType[] = ["agent.started", "agent.stopped", "agent.waiting", "command.finished", "window.opened", "window.closed", "workspace.changed"];

// ── the context ──────────────────────────────────────────

/**
 * Who calls an rpc handler, as cmd knows it from the connection the call came in on. Nothing
 * says which workspace: a view half serves every workspace of its app window, so a handler
 * that needs one takes it in its params.
 * @since 1.0.0
 */
export interface Caller {
  /** "view": the app (a view half's rpc.call); "core": inside cmd's core; "cli": any other client (`cmd plugin call`, a script). @since 1.0.0 */
  from: "view" | "cli" | "core";
}

/**
 * What a plugin's core half gets: `activate(cmd)`'s argument.
 * @since 1.0.0
 */
export interface PluginContext {
  /** The API this cmd provides: its version, and whether a member exists ("agents.start") for a plugin that runs on several. @since 1.0.0 */
  readonly api: { readonly version: string; has(member: string): boolean };
  /** This plugin: its id ("jan.pomodoro"), version and folder. @since 1.0.0 */
  readonly plugin: { readonly id: string; readonly version: string; readonly path: string };
  /** Disposed when the plugin deactivates (turned off, removed, reloaded, the core stopping). @since 1.0.0 */
  readonly subscriptions: Disposable[];
  /** @since 1.0.0 */
  readonly log: Log;

  /** @since 1.0.0 */
  readonly commands: {
    /**
     * Handle a command from the manifest's `contributes.commands` by its name; it runs from the palette,
     * the menu, its shortcut, `cmd plugin run` and `commands.execute`. Its app id is `plugin:<id>.<name>`.
     * @since 1.0.0
     */
    register(name: string, handler: (...args: Json[]) => unknown): Disposable;
    /** Run a plugin command by its app id ("plugin:jan.pomodoro.start"), or one of yours by its name; resolves with what it returned. @since 1.0.0 */
    execute(id: string, ...args: Json[]): Promise<unknown>;
  };

  /** @since 1.0.0 */
  readonly windows: {
    /** The core half of a window type from `contributes.windows`, by its name. @since 1.0.0 */
    registerType<S extends Record<string, Json>>(name: string, provider: WindowTypeProvider<S>): Disposable;
    /** Every open window, in every workspace. @since 1.0.0 */
    list(): Promise<Window[]>;
    /** @since 1.0.0 */
    get(id: WindowId): Promise<Window | undefined>;
    /** Open a window; resolves with it (a path or URL nothing in cmd opens rejects). @since 1.0.0 */
    open(options: OpenOptions): Promise<Window>;
    /** Patch a window's state through its type's `update`. @since 1.0.0 */
    update(id: WindowId, patch: Record<string, Json>): Promise<Window>;
    /** @since 1.0.0 */
    close(id: WindowId): Promise<void>;
    /** A window opened, changed or closed. @since 1.0.0 */
    onDidChange: Listen<Change<Window, WindowId>>;
  };

  /** @since 1.0.0 */
  readonly workspaces: {
    /** The open workspaces, in the switcher's order. @since 1.0.0 */
    list(): Promise<Workspace[]>;
    /** The workspace you were last in. @since 1.0.0 */
    current(): Promise<Workspace>;
    /** @since 1.0.0 */
    onDidChange: Listen<Change<Workspace, WorkspaceId>>;
  };

  /** @since 1.0.0 */
  readonly agents: {
    /** @since 1.0.0 */
    list(): Promise<Agent[]>;
    /** @since 1.0.0 */
    onDidChange: Listen<Change<Agent, AgentId>>;
    /** Start an agent in a new terminal: `kind` "claude", "codex", …; `cwd` defaults to the workspace's folder. @since 1.0.0 */
    start(options: { kind: string; prompt?: string; cwd?: string; name?: string; workspace?: WorkspaceId }): Promise<Agent>;
    /** Type into an agent and submit it (`submit: false` leaves it typed). @since 1.0.0 */
    send(id: AgentId, text: string, options?: { submit?: boolean }): Promise<void>;
  };

  /** @since 1.0.0 */
  readonly terminals: {
    /** @since 1.0.0 */
    list(): Promise<Terminal[]>;
    /** The screen and scrollback as plain text (the last `lines`). @since 1.0.0 */
    read(id: TerminalId, options?: { lines?: number }): Promise<string>;
    /** Open a terminal, running `command` if given. @since 1.0.0 */
    open(options?: { cwd?: string; command?: string; workspace?: WorkspaceId }): Promise<Terminal>;
    /** Type text into it as if typed (add "\r" to press Return). @since 1.0.0 */
    type(id: TerminalId, text: string): Promise<void>;
    /** @since 1.0.0 */
    onDidChange: Listen<Change<Terminal, TerminalId>>;
  };

  /** @since 1.0.0 */
  readonly settings: {
    /** One of your settings (`contributes.settings`) by its key, or its default. @since 1.0.0 */
    get<T extends Json = Json>(key: string): Promise<T>;
    /** One of your settings changed (people change them in Settings → Plugins or settings.json). @since 1.0.0 */
    onDidChange(key: string, listener: (value: Json) => void): Disposable;
    /** One of cmd's own settings that are API (AppSettings), read only. @since 1.0.0 */
    getApp<K extends keyof AppSettings>(key: K): Promise<AppSettings[K]>;
  };

  /** @since 1.0.0 */
  readonly notifications: {
    /**
     * A notification, through cmd's (it decides whether to show it as a system notification); `window` marks that
     * window. `alarm`: it is something people set to go off (a timer that ended): it needs them now, and shows even
     * when they turned off notifications from widgets.
     * @since 1.0.0
     */
    notify(options: { title: string; body: string; window?: WindowId; alarm?: boolean }): Promise<void>;
  };

  /** Your own key-value store (JSON values), kept by cmd per plugin. @since 1.0.0 */
  readonly storage: {
    /** @since 1.0.0 */
    get<T extends Json = Json>(key: string): Promise<T | undefined>;
    /** @since 1.0.0 */
    set(key: string, value: Json): Promise<void>;
    /** @since 1.0.0 */
    delete(key: string): Promise<void>;
    /** @since 1.0.0 */
    keys(): Promise<string[]>;
    /** Keys and tokens, kept apart from storage and settings in a file only you (your macOS user) can read; not encrypted. @since 1.0.0 */
    readonly secrets: {
      /** @since 1.0.0 */
      get(key: string): Promise<string | undefined>;
      /** @since 1.0.0 */
      set(key: string, value: string): Promise<void>;
      /** @since 1.0.0 */
      delete(key: string): Promise<void>;
    };
  };

  /** How your view half and the CLI talk to your core half. @since 1.0.0 */
  readonly rpc: {
    /** Answer `method`: the view half's `rpc.call(method, params)` and `cmd plugin call <id> <method>` reach it. @since 1.0.0 */
    handle(method: string, handler: (params: Json, caller: Caller) => unknown): Disposable;
    /** Send your views an event (their `rpc.on(event)`). @since 1.0.0 */
    emit(event: string, data?: Json): void;
  };

  /** @since 1.0.0 */
  readonly events: {
    /** Follow an app event. @since 1.0.0 */
    on<E extends AppEventType>(type: E, listener: (e: AppEvents[E]) => void): Disposable;
  };
}

/**
 * A plugin half: activated when it loads, deactivated when it is turned off, removed,
 * reloaded or cmd stops. A throw from either is caught: the plugin is marked failed.
 * @since 1.0.0
 */
export interface Plugin<C = PluginContext> {
  /** @since 1.0.0 */
  activate(cmd: C): void | Promise<void>;
  /** After `subscriptions` are disposed. @since 1.0.0 */
  deactivate?(): void | Promise<void>;
}

/**
 * Declares a plugin's core half: `export default definePlugin({ activate(cmd) { … } })`.
 * Returns it unchanged; it is there for the types.
 * @since 1.0.0
 */
export function definePlugin(plugin: Plugin): Plugin {
  return plugin;
}
