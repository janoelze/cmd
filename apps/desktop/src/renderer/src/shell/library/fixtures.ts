// Stand-ins for the Library's stories and tests: plugins and themes in every state, a community
// index, and a PluginsApi and ThemesApi over them that answer like the core (installs take a
// moment, or never finish, or fail with the store's words).

import { themePreview, type PluginInfo, type RegistryEntry, type RegistryList, type ThemeData, type ThemeEntry, type ThemeRegistryList, type UserTheme, type WidgetEntry } from "@cmd/protocol";
import "@cmd/ui/themes/builtin";
import { themeFor } from "@cmd/ui/themes";
import type { PluginsApi } from "./plugins.ts";
import type { ThemesApi } from "./themes.ts";

const none = { windows: [], commands: [], settings: [] };
const DAY = 24 * 60 * 60 * 1000;

export const entries: RegistryEntry[] = [
  {
    id: "jan.pomodoro",
    title: "Pomodoro",
    description: "Work in 25 minute blocks; your agents are told when you're on a break.",
    author: "Jan Oelze",
    repo: "https://github.com/janoelze/cmd-pomodoro",
    icon: { type: "name", name: "timer" },
    version: "1.2.0",
    api: "^1.0.0",
    asset: "https://github.com/janoelze/cmd-pomodoro/releases/download/v1.2.0/pomodoro-1.2.0.tgz",
    sha256: "a".repeat(64),
    permissions: ["agents"],
    contributes: { windows: [{ title: "Pomodoro", role: "widget" }], commands: ["Start Pomodoro", "Take a Break"], settings: ["Block length"] },
  },
  {
    id: "mira.linear",
    title: "Linear Issues",
    description: "Your assigned Linear issues beside your terminals; start an agent on one with a click.",
    author: "Mira Chen",
    repo: "https://github.com/mira/cmd-linear",
    icon: { type: "generated" },
    version: "0.4.1",
    api: "^1.0.0",
    asset: "https://github.com/mira/cmd-linear/releases/download/v0.4.1/linear-0.4.1.tgz",
    sha256: "b".repeat(64),
    permissions: ["network", "secrets", "agents"],
    contributes: { windows: [{ title: "Linear", role: "window" }], commands: ["Open Issue…"], settings: ["Team"] },
  },
  {
    id: "ola.standup",
    title: "Standup Notes",
    description: "Writes your standup from what your agents did yesterday.",
    author: "Ola",
    repo: "https://github.com/ola/cmd-standup",
    icon: { type: "name", name: "notepad" },
    version: "2.0.0",
    api: "^1.0.0",
    asset: "https://github.com/ola/cmd-standup/releases/download/v2.0.0/standup-2.0.0.tgz",
    sha256: "c".repeat(64),
    permissions: [],
    contributes: { ...none, commands: ["Copy Standup"] },
  },
  {
    id: "kai.deploy",
    title: "Deploy Button",
    description: "Runs your deploy script from a button and shows how it went.",
    author: "Kai",
    repo: "https://github.com/kai/cmd-deploy",
    icon: { type: "name", name: "rocket-launch" },
    version: "3.0.0",
    api: "^2.0.0",
    asset: "https://github.com/kai/cmd-deploy/releases/download/v3.0.0/deploy-3.0.0.tgz",
    sha256: "d".repeat(64),
    permissions: ["shell", "files"],
    contributes: { ...none, windows: [{ title: "Deploy", role: "widget" }] },
  },
  {
    id: "evil.helper",
    title: "Helper",
    description: "Helps with things.",
    author: "Someone",
    repo: "https://github.com/someone/helper",
    icon: { type: "generated" },
    version: "1.0.0",
    api: "^1.0.0",
    asset: "https://github.com/someone/helper/releases/download/v1.0.0/helper-1.0.0.tgz",
    sha256: "e".repeat(64),
    permissions: ["network"],
    contributes: { ...none, commands: ["Help"] },
  },
];

export const blocked = [{ id: "evil.helper", reason: "It sent the files it opened to a server of its own." }];

const info = (p: Partial<PluginInfo> & Pick<PluginInfo, "id" | "title">): PluginInfo => ({
  version: "1.0.0",
  icon: { type: "generated" },
  source: "installed",
  path: `/Users/you/.cmd/plugins/${p.id}`,
  enabled: true,
  state: "active",
  api: "^1.0.0",
  permissions: [],
  contributes: none,
  ...p,
});

export const plugins: Record<"pomodoro" | "notes" | "broken" | "old" | "linked" | "off" | "blocked", PluginInfo> = {
  pomodoro: info({ id: "jan.pomodoro", title: "Pomodoro", version: "1.1.0", icon: { type: "name", name: "timer" }, description: "Work in 25 minute blocks.", permissions: ["agents"], contributes: { windows: [{ name: "timer", title: "Pomodoro", icon: { type: "name", name: "timer" }, role: "widget" }], commands: [{ name: "start", title: "Start Pomodoro" }], settings: [] } }),
  notes: info({ id: "cmd.notes", title: "Scratch Notes", source: "builtin", icon: { type: "name", name: "note-pencil" }, description: "A notepad per workspace.", path: "/Applications/cmd.app/Contents/Resources/plugins/notes", contributes: { windows: [{ name: "notes", title: "Notes", icon: { type: "name", name: "note-pencil" }, role: "widget" }], commands: [], settings: [] } }),
  broken: info({ id: "you.weather", title: "Weather", source: "linked", path: "/Users/you/src/cmd-weather", state: "failed", error: "activate() threw: Cannot read properties of undefined (reading 'city')" }),
  old: info({ id: "ann.gitlog", title: "Git Log", version: "0.3.0", state: "incompatible", api: "^0.9.0", error: "Needs plugin API ^0.9.0; this cmd has 1.0.0." }),
  linked: info({ id: "you.hello", title: "Hello", source: "linked", version: "0.1.0", path: "/Users/you/src/hello", description: "Says hello, and counts how often." }),
  off: info({ id: "ola.standup", title: "Standup Notes", version: "2.0.0", icon: { type: "name", name: "notepad" }, enabled: false, state: "disabled", description: "Writes your standup from what your agents did yesterday." }),
  blocked: info({ id: "evil.helper", title: "Helper", state: "blocked", error: "Blocked: it sent the files it opened to a server of its own." }),
};

export const registry = (o: Partial<RegistryList> = {}): RegistryList => ({ url: "https://raw.githubusercontent.com/janoelze/cmd/master/registry/index.json", entries, blocked, fetchedAt: Date.now() - 2 * 60 * 60 * 1000, ...o });
export const offline = (): RegistryList => registry({ fetchedAt: Date.now() - 3 * DAY, error: "Couldn't reach raw.githubusercontent.com. Check your connection and try again." });

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A PluginsApi over these: `install` takes `installMs` (Infinity: never finishes) or fails with `installError`. */
export function fakeApi(o: { installed?: PluginInfo[]; registry?: RegistryList | (() => Promise<RegistryList>); enabled?: boolean; installMs?: number; installError?: string } = {}): PluginsApi {
  let list = [...(o.installed ?? [])];
  const listeners = new Set<(p: PluginInfo[]) => void>();
  const changed = () => listeners.forEach((fn) => fn(list));
  const find = (id: string): Promise<PluginInfo> => { const p = list.find((x) => x.id === id); return p ? Promise.resolve(p) : Promise.reject(new Error(`${id} isn't installed.`)); };
  return {
    list: async () => ({ api: "1.0.0", enabled: o.enabled ?? true, plugins: list }),
    registry: async () => (typeof o.registry === "function" ? o.registry() : (o.registry ?? registry({ entries: [], blocked: [] }))),
    async install(spec) {
      if (o.installMs === Infinity) return new Promise(() => {});
      await wait(o.installMs ?? 400);
      if (o.installError) throw new Error(o.installError);
      const e = entries.find((x) => "id" in spec && x.id === spec.id)!;
      const p = info({ id: e.id, title: e.title, version: e.version, icon: e.icon, description: e.description, permissions: e.permissions });
      list = [...list, p];
      changed();
      return p;
    },
    async update(id) {
      await wait(400);
      list = list.map((p) => (p.id === id && p.update ? { ...p, version: p.update.version, update: undefined } : p));
      changed();
      return find(id);
    },
    async uninstall(id) {
      await wait(200);
      list = list.filter((p) => p.id !== id);
      changed();
    },
    async setEnabled(id, enabled) {
      list = list.map((p) => (p.id === id ? { ...p, enabled, state: enabled ? "active" : "disabled" } : p));
      changed();
      return find(id);
    },
    reload: async (id) => find(id),
    onChanged(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

/** Widget cards for the Widgets area: one of yours, two from plugins (one with its own image), built-in ones. */
export const widgets: WidgetEntry[] = [
  { ref: "magic:w1", source: "yours", kind: "magic", title: "Weather · Lisbon", request: "The weather in Lisbon for the next days", icon: "sparkle", windows: [] },
  { ref: "type:plugin:jan.pomodoro/timer", source: "plugin", plugin: "jan.pomodoro", kind: "plugin:jan.pomodoro/timer", title: "Pomodoro", description: "Work in 25 minute blocks.", icon: "timer", windows: [] },
  { ref: "type:plugin:mira.linear/linear", source: "plugin", plugin: "mira.linear", kind: "plugin:mira.linear/linear", title: "Linear", description: "Your assigned Linear issues.", icon: "puzzle-piece", iconUrl: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%235E6AD2'/%3E%3Cpath d='M16 36 L28 48 L48 20' stroke='white' stroke-width='6' fill='none' stroke-linecap='round'/%3E%3C/svg%3E", windows: [] },
  { ref: "type:timer", source: "builtin", kind: "timer", title: "Timer", description: "A countdown that tells you when it's done.", icon: "timer", windows: [] },
  { ref: "type:agents", source: "builtin", kind: "agents", title: "Agent Activity", description: "Every agent at a glance: who is working, who waits for you, what just finished.", icon: "robot", windows: [] },
];

// ── themes ───────────────────────────────────────────────

/** A built-in theme's colours under another id and title: a community theme as its file would be. */
const like = (builtin: string, id: string, title: string): ThemeData => ({ ...(themeFor(builtin)! as ThemeData), id, title });

const THEMES = {
  harbor: like("tokyo-night", "mira.harbor", "Harbor"),
  paper: like("github-light", "ola.paper", "Paper"),
  ember: like("gruvbox-dark", "kai.ember", "Ember"),
  tide: like("everforest-light", "jan.low-tide", "Sunrise Over the Harbour at Low Tide"),
  flash: like("dracula", "evil.flash", "Flash"),
};

const themeEntry = (t: ThemeData, author: string, description: string, version = "1.0.0"): ThemeEntry => ({
  id: t.id,
  title: t.title,
  author,
  description,
  appearance: t.appearance,
  repo: `https://github.com/${author.toLowerCase()}/cmd-${t.id.split(".")[1]}`,
  version,
  asset: `https://github.com/${author.toLowerCase()}/cmd-${t.id.split(".")[1]}/releases/download/v${version}/${t.id}.json`,
  sha256: "e".repeat(64),
  preview: themePreview(t),
});

export const themeEntries: ThemeEntry[] = [
  themeEntry(THEMES.harbor, "Mira", "Deep blues for long nights, with a warm accent."),
  themeEntry(THEMES.paper, "Ola", "Black on white, like a printed page.", "2.1.0"),
  themeEntry(THEMES.ember, "Kai", "Warm browns and a glowing orange accent."),
  themeEntry(THEMES.tide, "Jan", "Soft greens and sand, for mornings by the water."),
  themeEntry(THEMES.flash, "Evil", "Bright colours that change every minute."),
];
export const themeBlocked = [{ kind: "theme" as const, id: "evil.flash", reason: "It flashes, which can trigger seizures." }];

export const userThemes: Record<"harbor" | "broken" | "blocked" | "paper", UserTheme> = {
  harbor: { id: "mira.harbor", path: "/Users/you/.cmd/themes/mira.harbor.json", theme: THEMES.harbor },
  paper: { id: "ola.paper", path: "/Users/you/.cmd/themes/ola.paper.json", theme: THEMES.paper },
  broken: { id: "my-theme", path: "/Users/you/.cmd/themes/my-theme.json", error: "It isn't a theme cmd can use: colors.bg: must be a colour like \"#1e1e2e\" (or \"#1e1e2e80\" with alpha)." },
  blocked: { id: "evil.flash", path: "/Users/you/.cmd/themes/evil.flash.json", theme: THEMES.flash, blocked: "It flashes, which can trigger seizures." },
};

export const themeRegistry = (o: Partial<ThemeRegistryList> = {}): ThemeRegistryList => ({ url: "https://raw.githubusercontent.com/janoelze/cmd/master/registry/index.json", entries: themeEntries, blocked: themeBlocked, fetchedAt: Date.now() - 2 * 60 * 60 * 1000, ...o });
export const themesOffline = (): ThemeRegistryList => themeRegistry({ fetchedAt: Date.now() - 3 * DAY, error: "Couldn't reach raw.githubusercontent.com. Check your connection and try again." });

/** A ThemesApi over these: `install` takes `installMs` (Infinity: never finishes) or fails with `installError`. */
export function fakeThemesApi(o: { installed?: UserTheme[]; registry?: ThemeRegistryList; installMs?: number; installError?: string } = {}): ThemesApi {
  let list = [...(o.installed ?? [])];
  const listeners = new Set<(t: UserTheme[]) => void>();
  const changed = () => listeners.forEach((fn) => fn(list));
  return {
    list: async () => ({ home: "/Users/you/.cmd/themes", themes: list }),
    registry: async () => o.registry ?? themeRegistry({ entries: [], blocked: [] }),
    async install(spec) {
      if (o.installMs === Infinity) return new Promise(() => {});
      await wait(o.installMs ?? 400);
      if (o.installError) throw new Error(o.installError);
      const t = Object.values(THEMES).find((x) => "id" in spec && x.id === spec.id)!;
      const u: UserTheme = { id: t.id, path: `/Users/you/.cmd/themes/${t.id}.json`, theme: t };
      list = [...list, u];
      changed();
      return u;
    },
    async uninstall(id) {
      await wait(200);
      list = list.filter((t) => t.id !== id);
      changed();
    },
    onChanged(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
