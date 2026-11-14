// Plugins: folders with a package.json that add windows, commands and settings to cmd,
// through the versioned API in @cmd/api (themes are data, not plugins: themes.ts). Here, what
// the core, the app, the CLI and the registry's CI share: the manifest and its validation, the API range check, the
// permissions people see before they install, the community index, and the plugins.* methods,
// events and settings (taken into Methods, CoreEvent and SETTINGS_SCHEMA like Workspace Actions).
// Checking manifests and the index, the API range and generated icons: plugin-check.ts.

import type { OpenRuleInfo, WindowTypeInfo } from "./model.ts";
import type { Def } from "./settings.ts";
import type { ThemeEntry } from "./themes.ts";

/** What the menu, the Library and Settings call them; one place to rename. */
export const PLUGINS_TITLE = "Plugins";

// ── names ────────────────────────────────────────────────

/**
 * Env vars: `off` set to 1 starts the core without plugins (safe mode); `home` moves the installed plugins
 * (~/.cmd/plugins; tests and e2e use a throwaway); `index` replaces the community index's address
 * (PLUGINS_INDEX_URL) for tests, e2e and development: https, or file: and http to this Mac (isLocalIndex).
 * The core reads `index` once, when it starts.
 */
export const PLUGINS_ENV = { off: "CMD_NO_PLUGINS", home: "CMD_PLUGINS_HOME", index: "CMD_PLUGINS_INDEX" } as const;

/** The community index (plugins and themes): where the Library and `cmd plugin|theme install <id>` look. Not a setting; PLUGINS_ENV.index replaces it in development. */
export const PLUGINS_INDEX_URL = "https://raw.githubusercontent.com/janoelze/cmd-community/main/index.json";

/** A plugin id: `<publisher>.<name>`, each lowercase letters, digits and inner dashes ("jan.pomodoro"). */
export const PLUGIN_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** The publisher of the plugins that come with cmd ("cmd.timer"): nobody else's plugin may use it (the index, installing), and only a linked folder may stand in for one (to develop it). */
export const BUILTIN_PUBLISHER = "cmd";
/** A plugin id of cmd's own publisher. */
export const isBuiltinId = (id: string) => id.startsWith(`${BUILTIN_PUBLISHER}.`);

/** A window's or command's name inside its plugin ("timer", "start-break"). */
export const PLUGIN_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** A contributed setting's key inside its plugin ("minutes", "break.length"): camelCase words joined by dots. */
export const PLUGIN_SETTING = /^[a-z][a-zA-Z0-9]*(?:\.[a-z][a-zA-Z0-9]*)*$/;

/** The window kind of a plugin's window type: "plugin:jan.pomodoro/timer". */
export const pluginKind = (id: string, name: string) => `plugin:${id}/${name}`;
/** The app command id of a plugin's command: "plugin:jan.pomodoro.start". */
export const pluginCommandId = (id: string, name: string) => `plugin:${id}.${name}`;
/** The settings key of a plugin's setting: "plugins.jan.pomodoro.minutes". */
export const pluginSettingKey = (id: string, key: string) => `plugins.${id}.${key}`;

/**
 * A built-in plugin's window kind from before it was a plugin ("timer"): what its windows on saved
 * boards, the CLI and tools already say, so moving a feature into a plugin changes no window's kind.
 */
export const LEGACY_KIND = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** The kind of a plugin's window type: its `kind` as the core reports it, else plugin:<id>/<name>. */
export const windowKindOf = (id: string, w: Pick<PluginWindowContribution, "name" | "kind">) => w.kind ?? pluginKind(id, w.name);

/** A plugin window kind's plugin and name, or null for any other kind. */
export function parsePluginKind(kind: string): { plugin: string; name: string } | null {
  const m = /^plugin:([^/]+)\/(.+)$/.exec(kind);
  return m && PLUGIN_ID.test(m[1]!) && PLUGIN_NAME.test(m[2]!) ? { plugin: m[1]!, name: m[2]! } : null;
}

/** A plugin command id's plugin and name (an id is always two words, so the rest is the name), or null. */
export function parsePluginCommandId(id: string): { plugin: string; name: string } | null {
  const m = /^plugin:([^.]+\.[^.]+)\.(.+)$/.exec(id);
  return m && PLUGIN_ID.test(m[1]!) && PLUGIN_NAME.test(m[2]!) ? { plugin: m[1]!, name: m[2]! } : null;
}

/** A contributed setting key's plugin and key ("plugins.jan.pomodoro.minutes"), or null for cmd's own ("plugins.enabled"). */
export function parsePluginSettingKey(key: string): { plugin: string; key: string } | null {
  const m = /^plugins\.([^.]+\.[^.]+)\.(.+)$/.exec(key);
  return m && PLUGIN_ID.test(m[1]!) && PLUGIN_SETTING.test(m[2]!) ? { plugin: m[1]!, key: m[2]! } : null;
}

// ── permissions ──────────────────────────────────────────

/**
 * What a plugin says it does, shown before it is installed. Disclosure only: plugins are
 * trusted code like VS Code's, and nothing enforces these at run time.
 */
export const PLUGIN_PERMISSIONS = {
  network: "Connects to the internet.",
  files: "Reads and changes files on your Mac.",
  shell: "Runs programs and commands on your Mac.",
  terminals: "Reads and types into your terminals.",
  agents: "Sees your agents, starts them and sends them prompts.",
  secrets: "Keeps keys and tokens you give it.",
} as const;
export type PluginPermission = keyof typeof PLUGIN_PERMISSIONS;

// ── icons ────────────────────────────────────────────────

/**
 * A plugin's or its window's icon. In a manifest: a Phosphor icon name, or an image in the
 * package (.svg or .png); none given: one generated from the plugin's id (generatedIcon).
 * `url` is where the app and the website load a file icon from: set by the core in PluginInfo
 * (cmd-plugin://<id>/<path>) and in an index entry (https); absent in a parsed manifest.
 */
export type PluginIcon = { type: "name"; name: string } | { type: "file"; path: string; url?: string } | { type: "generated" };

// ── manifest ─────────────────────────────────────────────

/** A window type a plugin adds; its kind is `plugin:<id>/<name>`. */
export interface PluginWindowContribution {
  name: string;
  title: string;
  /** Its own icon, else the plugin's. */
  icon: PluginIcon;
  /** "window" (default): where you work (File menu, `open`); "widget": the Widget Library. */
  role: "window" | "widget";
  /** One line for the Widget Library. */
  description?: string;
  /** What `open` routes to it. */
  opens?: OpenRuleInfo;
  /**
   * Built-in plugins only: the kind the window type had when it was part of cmd ("timer"), kept
   * as its kind (LEGACY_KIND) so windows saved with it, scripts and tools keep working. A plugin
   * from anywhere else that sets it doesn't load.
   */
  legacyKind?: string;
  /** In PluginInfo: its window kind, set by the core (plugin:<id>/<name>, or a built-in plugin's legacyKind); absent in a parsed manifest. */
  kind?: string;
}

/** A command a plugin adds: in the palette and the Plugins menu, its id `plugin:<id>.<name>`. */
export interface PluginCommandContribution {
  name: string;
  title: string;
  /** Default shortcuts, Electron accelerator syntax ("CmdOrCtrl+Alt+P"); people remap them in keybindings.json. */
  keys?: string[];
  icon?: string;
}

/** A setting a plugin adds, as cmd's own are declared; its key is `plugins.<id>.<key>`. */
export type PluginSettingContribution = { key: string; title: string } & Def;

/** What a plugin adds, read from its manifest without running it. */
export interface PluginContributes {
  windows: PluginWindowContribution[];
  commands: PluginCommandContribution[];
  settings: PluginSettingContribution[];
}

/** A plugin's package.json, checked and with its defaults filled in (parsePluginManifest). */
export interface PluginManifest {
  /** `cmd.id`: "<publisher>.<name>". */
  id: string;
  /** The npm package name. */
  name: string;
  /** Its semver version. */
  version: string;
  /** `cmd.title`: what the Library shows. */
  title: string;
  description?: string;
  license?: string;
  author?: string;
  homepage?: string;
  /** `cmd.icon`; generated when it names none. */
  icon: PluginIcon;
  /** `engines.cmd`: a semver range of the plugin API (API_VERSION in @cmd/api), not of the app. */
  api: string;
  /** The core half: an ES module the core imports (relative path; .js, .mjs, or .ts/.mts, which Node strips of types). */
  main?: string;
  /** The view half: an ES module the app imports (relative path). */
  view?: string;
  /** A stylesheet the app loads with the view half (relative path). */
  styles?: string;
  permissions: PluginPermission[];
  contributes: PluginContributes;
}

// ── what the core reports ────────────────────────────────

/**
 * "active": loaded (both halves that it has). "disabled": turned off by you, or all plugins are off (safe mode).
 * "failed": threw while loading or activating, or its manifest is broken (`error`). "incompatible": its
 * `engines.cmd` doesn't include this cmd's API (`error`). "blocked": the community index blocks this version (`error`: why).
 */
export type PluginState = "active" | "disabled" | "failed" | "incompatible" | "blocked";

/** One plugin, as the app, the CLI and the Library see it. */
export interface PluginInfo {
  id: string;
  title: string;
  version: string;
  description?: string;
  /** Resolved: a file icon has its `url` (cmd-plugin://<id>/<path>); "generated" is generatedIcon(id). */
  icon: PluginIcon;
  /** "builtin": shipped with cmd (plugins/ in the repo); "installed": in ~/.cmd/plugins; "linked": a folder you develop in (`cmd plugin link`). */
  source: "builtin" | "installed" | "linked";
  /** Its folder. */
  path: string;
  /** Your choice; `state` says whether it runs. */
  enabled: boolean;
  state: PluginState;
  /** Why it failed, is incompatible or blocked. */
  error?: string;
  /** Its `engines.cmd`. */
  api: string;
  permissions: PluginPermission[];
  contributes: PluginContributes;
  /** What the app loads for its view half: URLs the app can import (cmd-plugin://<id>/…). */
  view?: { url: string; styles?: string };
  /** A newer version in the community index; `permissions`: what it asks for that this version doesn't (ask again before updating). */
  update?: { version: string; permissions: PluginPermission[] };
}

// ── the community index ──────────────────────────────────

/** What a plugin in the index adds, for the Library's card: the contributions' titles. */
export interface RegistryContributes {
  /** Its windows: a widget (made to sit on the board) or a window. */
  windows: { title: string; role: "widget" | "window" }[];
  commands: string[];
  settings: string[];
}

/** A plugin in the community index: where its prebuilt release is and its sha256. */
export interface RegistryEntry {
  id: string;
  title: string;
  description: string;
  author: string;
  /** Its source repository (https URL). */
  repo: string;
  homepage?: string;
  /** In index.json a Phosphor name or the https URL of an .svg or .png (a file icon with its `url`); absent: generated. */
  icon: PluginIcon;
  /** The version `asset` holds. */
  version: string;
  /** Its `engines.cmd`. */
  api: string;
  /** A .tgz of the plugin's folder (package.json at its root or under package/), prebuilt: nothing is installed or built. */
  asset: string;
  /** Hex sha256 of `asset`; installing refuses anything else. */
  sha256: string;
  permissions: PluginPermission[];
  contributes: RegistryContributes;
}

/** A plugin or theme (some versions of it, a range) that cmd refuses and turns off where installed. */
export interface RegistryBlock {
  /** What it blocks; absent: a plugin. A theme's block without `versions` also turns off an installed copy (a theme file has no version). */
  kind?: "plugin" | "theme";
  id: string;
  /** A semver range of its versions; absent: every version. */
  versions?: string;
  reason: string;
}

/** The community index (index.json in the registry repo): plugins, and themes beside them (themes.ts). */
export interface RegistryIndex {
  version: 1;
  plugins: RegistryEntry[];
  themes: ThemeEntry[];
  blocked: RegistryBlock[];
}


/** What the store knows of the index: its entries, when it was read, and why it couldn't be. */
export interface RegistryList {
  /** The index's address (PLUGINS_INDEX_URL, or CMD_PLUGINS_INDEX in development). */
  url: string;
  entries: RegistryEntry[];
  blocked: RegistryBlock[];
  /** When it was last read; null: never. */
  fetchedAt: number | null;
  /** It couldn't be read or parsed: the entries are the last good ones. */
  error?: string;
}

// ── methods, events, settings ────────────────────────────

/** Plugins' settings, part of SETTINGS_SCHEMA (settings.ts). Contributed settings are added at run time as plugins.<id>.<key>. The index's address is no setting (PLUGINS_INDEX_URL). */
export const PLUGINS_SETTINGS = {
  "plugins.enabled": { title: "Load plugins", type: "boolean", default: true, description: "Off stops the plugins you added. Ones that come with cmd keep running.", details: "To rule plugins out. `CMD_NO_PLUGINS=1` does the same for one launch." },
} as const satisfies Record<string, Def>;

/** Plugins' events, part of CoreEvent (rpc.ts). */
export type PluginsEvent =
  /** A plugin was installed, removed, turned on or off, reloaded, failed, or has an update: every plugin, as plugins.list. */
  | { type: "plugins.changed"; plugins: PluginInfo[] }
  /** A plugin's core half sent its views something (rpc.emit in @cmd/api). */
  | { type: "plugins.event"; plugin: string; event: string; data: unknown }
  /** Window types came or went (a plugin's): every type, as window.types. */
  | { type: "window.typesChanged"; types: WindowTypeInfo[] };

/** Plugins' RPC methods, part of `Methods` (rpc.ts). */
export interface PluginsMethods {
  /** Every plugin and the API version this cmd speaks; `enabled` false: safe mode (plugins.enabled off, or CMD_NO_PLUGINS=1). Changes arrive as plugins.changed. */
  "plugins.list": { params: {}; result: { api: string; enabled: boolean; plugins: PluginInfo[] } };
  /** Turn a plugin on or off: off deactivates both halves and takes back what it registered. */
  "plugins.setEnabled": { params: { id: string; enabled: boolean }; result: PluginInfo };
  /** Deactivate and load a plugin again from its folder (the dev loop; linked plugins also reload when their files change). */
  "plugins.reload": { params: { id: string }; result: PluginInfo };
  /** Call a method a plugin's core half handles (rpc.handle): from its view half or `cmd plugin call`. The handler's `caller` says which, from the connection (core.hello's `client`). */
  "plugins.call": { params: { plugin: string; method: string; params?: unknown }; result: unknown };
  /** Run a command a plugin's core half registered, by its app command id ("plugin:jan.pomodoro.start"). */
  "plugins.command": { params: { id: string; args?: unknown[] }; result: unknown };
  /** The community index (PLUGINS_INDEX_URL), read again when `refresh` or at most daily. */
  "plugins.registry": { params: { refresh?: boolean }; result: RegistryList };
  /**
   * Install a plugin: from the index by id (its asset, sha256 checked), a folder (copied), or a .tgz URL (its
   * sha256 checked when given). Never runs install scripts. Refused when blocked or when its manifest is broken.
   */
  "plugins.install": { params: { id: string } | { path: string } | { url: string; sha256?: string }; result: PluginInfo };
  /** Remove an installed plugin: deactivated, its folder deleted (its settings and storage stay). */
  "plugins.uninstall": { params: { id: string }; result: null };
  /** Install the index's newer version of a plugin. */
  "plugins.update": { params: { id: string }; result: PluginInfo };
  /** Load a plugin from a folder you develop in, without copying it; it reloads when its files change. */
  "plugins.link": { params: { path: string }; result: PluginInfo };
  /** Stop loading a linked plugin; its folder is left alone. */
  "plugins.unlink": { params: { id: string }; result: null };
}
