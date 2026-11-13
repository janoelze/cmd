// @cmd/api/view: the plugin API, view half. A plugin's `view` module default-exports
// defineView({ activate(cmd) { … } }); the app imports it and calls activate with a
// ViewContext. A plugin owns its UI: a window type's view is `mount(container, win)`,
// plain DOM, framework-agnostic. React and cmd's UI kit are opt-in (@cmd/api/react,
// @cmd/api/ui); the stable promise for a plugin's own CSS is the tokens (@cmd/api/tokens).
// The container carries data-plugin="<id>", so a plugin's stylesheet scopes itself by it.

import type { IconName } from "./icons.gen.ts";
import type { Agent, AgentId, AppSettings, Disposable, Json, Listen, OpenOptions, Plugin, Terminal, Window, WindowId, Workspace } from "./index.ts";

export type { Agent, AgentId, AgentState, Change, Disposable, Json, Listen, OpenOptions, Terminal, TerminalId, Window, WindowId, Workspace, WorkspaceId } from "./index.ts";
export { API_VERSION } from "./version.ts";

/**
 * Where a window is shown: on the board, or docked in a sidebar.
 * @since 1.0.0
 */
export type Placement = "board" | "sidebar";

/**
 * The window's status in its title bar ("3 left", "Paused"); null clears it.
 * @since 1.0.0
 */
export interface WindowStatus {
  /** Short text. @since 1.0.0 */
  label: string;
  /** Which state this is: a new label with the same key updates in place, a new key animates. Default: the label. @since 1.0.0 */
  key?: string;
  /** Clicking the status does this ("Updated 12s ago" → refresh). @since 1.0.0 */
  action?: { title: string; run: () => void };
}

/**
 * One window of your type, as `mount` gets it. Its fields are live: read them when you need
 * them, or follow `onDidChange`.
 * @since 1.0.0
 */
export interface WindowHandle {
  /** @since 1.0.0 */
  readonly id: WindowId;
  /** @since 1.0.0 */
  readonly kind: string;
  /** @since 1.0.0 */
  readonly title: string;
  /** Its state, as your core half's type keeps it. @since 1.0.0 */
  readonly state: Record<string, Json>;
  /** It is the selected window (take keyboard focus, refresh). @since 1.0.0 */
  readonly focused: boolean;
  /** @since 1.0.0 */
  readonly placement: Placement;
  /** The view half it belongs to (what @cmd/api/react's hooks read). @since 1.0.0 */
  readonly context: ViewContext;
  /** Its state, title, focus or placement changed. @since 1.0.0 */
  onDidChange: Listen<WindowHandle>;
  /** Patch its state through the core half's `update`; the new state arrives through onDidChange. @since 1.0.0 */
  setState(patch: Record<string, Json>): Promise<void>;
  /** @since 1.0.0 */
  setStatus(status: WindowStatus | null): void;
}

/**
 * An entry of a context menu: an action, a submenu, or "-" for a separator.
 * @since 1.0.0
 */
export type MenuEntry = { label: string; run: () => void; enabled?: boolean; checked?: boolean } | { label: string; submenu: MenuEntry[]; enabled?: boolean } | "-";

/**
 * What a window's title bar says: its Name (default: its title), its Place (a host, a folder),
 * its Kind (`null` hides it) and icon (a Phosphor icon name).
 * @since 1.0.0
 */
export interface WindowDescription {
  /** @since 1.0.0 */
  name?: string;
  /** @since 1.0.0 */
  place?: string;
  /** @since 1.0.0 */
  kind?: string | null;
  /** @since 1.0.0 */
  icon?: string;
}

/**
 * What `mount` returns: undone when the window closes or the plugin deactivates.
 * @since 1.0.0
 */
export type Unmount = Disposable | (() => void) | void;

/**
 * The view half of a window type from `contributes.windows`.
 * @since 1.0.0
 */
export interface WindowViewProvider {
  /**
   * Draw the window into `container` (an empty element filling the window's body, with
   * data-plugin="<id>"); return how to take it down.
   * @since 1.0.0
   */
  mount(container: HTMLElement, win: WindowHandle): Unmount;
  /** @since 1.0.0 */
  describe?(win: Window): WindowDescription;
  /** Entries of its context menu (title bar, sidebar row). @since 1.0.0 */
  menu?(win: Window): MenuEntry[];
  /** Its own main actions, first in that menu. @since 1.0.0 */
  actions?(win: Window): MenuEntry[];
  /** A menu at the right of its title bar, labelled with the current choice ("This Workspace ▾"). @since 1.0.0 */
  titleMenu?(win: Window): { label: string; entries: MenuEntry[] };
}

/**
 * What a command sees when it runs or is asked whether it applies.
 * @since 1.0.0
 */
export interface CommandContext {
  /** The workspace in front. @since 1.0.0 */
  workspace: Workspace | undefined;
  /** The window it is for: the selected one, or the one a context menu is on. @since 1.0.0 */
  window: Window | undefined;
  /** The folder that window is in (a terminal's, a file's), else the workspace's. @since 1.0.0 */
  folder: string | undefined;
  /** A text field has focus. @since 1.0.0 */
  editing: boolean;
}

/**
 * The view half of a command from `contributes.commands`.
 * @since 1.0.0
 */
export interface Command {
  /** @since 1.0.0 */
  run(c: CommandContext): void;
  /** Whether it applies now (default: always); off, it is disabled in menus and left out of the palette. @since 1.0.0 */
  when?(c: CommandContext): boolean;
  /** Shown with a checkmark in menus. @since 1.0.0 */
  checked?(c: CommandContext): boolean;
}

/**
 * A toast's look and its one action.
 * @since 1.0.0
 */
export interface ToastOptions {
  /** @since 1.0.0 */
  tone?: "neutral" | "accent" | "success" | "warning" | "danger";
  /** A button in it ("Undo"). @since 1.0.0 */
  action?: { label: string; run: () => void };
  /** ms; 0 keeps it until dismissed. Default 4000. @since 1.0.0 */
  duration?: number;
  /** @since 1.0.0 */
  icon?: IconName;
}

/**
 * What a plugin's view half gets: `activate(cmd)`'s argument. Reads are synchronous
 * (the app has the state); each has a change event.
 * @since 1.0.0
 */
export interface ViewContext {
  /** @since 1.0.0 */
  readonly api: { readonly version: string; has(member: string): boolean };
  /** @since 1.0.0 */
  readonly plugin: { readonly id: string; readonly version: string };
  /** Disposed when the view half deactivates. @since 1.0.0 */
  readonly subscriptions: Disposable[];

  /** @since 1.0.0 */
  readonly windows: {
    /** The view of a window type from `contributes.windows`, by its name. @since 1.0.0 */
    registerView(name: string, provider: WindowViewProvider): Disposable;
    /** Every window in every workspace. @since 1.0.0 */
    list(): Window[];
    /** @since 1.0.0 */
    onDidChange: Listen<Window[]>;
    /** Open a window (beside the selected one); resolves with it. @since 1.0.0 */
    open(options: OpenOptions): Promise<Window>;
    /** @since 1.0.0 */
    close(id: WindowId): Promise<void>;
    /** Bring a window to the front and select it. @since 1.0.0 */
    select(id: WindowId): void;
    /** Patch a window's state through its type's `update`. @since 1.0.0 */
    setState(id: WindowId, patch: Record<string, Json>): Promise<void>;
    /** @since 1.0.0 */
    setStatus(id: WindowId, status: WindowStatus | null): void;
  };

  /** @since 1.0.0 */
  readonly workspaces: {
    /** The workspace in front. @since 1.0.0 */
    current(): Workspace;
    /** The open workspaces, in the switcher's order. @since 1.0.0 */
    list(): Workspace[];
    /** You went to another workspace, or one changed. @since 1.0.0 */
    onDidChange: Listen<Workspace>;
  };

  /** @since 1.0.0 */
  readonly agents: {
    /** @since 1.0.0 */
    list(): Agent[];
    /** @since 1.0.0 */
    get(id: AgentId): Agent | undefined;
    /** @since 1.0.0 */
    onDidChange: Listen<Agent[]>;
  };

  /** @since 1.0.0 */
  readonly terminals: {
    /** @since 1.0.0 */
    list(): Terminal[];
    /** @since 1.0.0 */
    onDidChange: Listen<Terminal[]>;
  };

  /** @since 1.0.0 */
  readonly commands: {
    /** The view half of a command from `contributes.commands`, by its name. @since 1.0.0 */
    register(name: string, command: Command): Disposable;
  };

  /** @since 1.0.0 */
  readonly settings: {
    /** One of your settings by its key, or its default. @since 1.0.0 */
    get<T extends Json = Json>(key: string): T;
    /** @since 1.0.0 */
    onDidChange(key: string, listener: (value: Json) => void): Disposable;
    /** One of cmd's own settings that are API (AppSettings), read only. @since 1.0.0 */
    getApp<K extends keyof AppSettings>(key: K): AppSettings[K];
  };

  /** Talk to your core half. @since 1.0.0 */
  readonly rpc: {
    /** Call a method your core half handles (`rpc.handle`). @since 1.0.0 */
    call<T = unknown>(method: string, params?: Json): Promise<T>;
    /** Follow an event your core half emits (`rpc.emit`). @since 1.0.0 */
    on(event: string, listener: (data: Json) => void): Disposable;
  };

  /** @since 1.0.0 */
  readonly ui: {
    /** A brief message at the bottom of the app window. @since 1.0.0 */
    toast(message: string, options?: ToastOptions): void;
  };
}

/**
 * Declares a plugin's view half: `export default defineView({ activate(cmd) { … } })`.
 * Returns it unchanged; it is there for the types.
 * @since 1.0.0
 */
export function defineView(view: Plugin<ViewContext>): Plugin<ViewContext> {
  return view;
}
