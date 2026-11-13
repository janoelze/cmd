// Plugins' themes (contributes.themes): each active plugin's theme files, read from its folder
// (cmd-plugin://) and registered with @cmd/ui/themes as `plugin:<id>/<name>`, so the theme
// popups list them and a setting can choose one; taken back when the plugin stops. Both the app
// window and the Settings window run this (each page has its own theme registry).

import type { PluginInfo, PluginThemeContribution } from "@cmd/protocol";
import { registerTheme } from "@cmd/ui/themes";
import type { Theme } from "@cmd/ui/themes/types";
import { onPluginList, pluginList, startPluginList } from "./list.ts";

/** A plugin theme's id: what theme.dark or theme.light names. */
export const pluginThemeId = (plugin: string, name: string) => `plugin:${plugin}/${name}`;

/** A file of the plugin's folder, as the app loads it. */
export const pluginUrl = (plugin: string, rel: string) => `cmd-plugin://${plugin}/${rel.split("/").map(encodeURIComponent).join("/")}`;

const COLORS = ["bg", "bgSidebar", "bgElevated", "well", "text", "textDim", "icon", "accent", "link", "match", "ink", "scrim", "stateNeeds", "stateDone", "stateWorking", "stateIdle"];
const TERMINAL = ["foreground", "cursor", "selectionBackground", "black", "red", "green", "yellow", "blue", "magenta", "cyan", "white", "brightBlack", "brightRed", "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite"];

const strings = (o: unknown, keys: string[]): string | null => {
  if (!o || typeof o !== "object") return "missing";
  const missing = keys.filter((k) => typeof (o as Record<string, unknown>)[k] !== "string");
  return missing.length ? missing.join(", ") : null;
};

/** A theme file's JSON as a Theme (id and, unless it has one, title from the manifest), or why it isn't one. */
export function parseTheme(json: unknown, plugin: string, c: PluginThemeContribution): Theme | { error: string } {
  if (!json || typeof json !== "object") return { error: `${c.path} isn't a JSON object` };
  const t = json as Record<string, unknown>;
  if (t.appearance !== "dark" && t.appearance !== "light") return { error: `${c.path}: "appearance" must be "dark" or "light"` };
  const colors = strings(t.colors, COLORS);
  if (colors) return { error: `${c.path}: "colors" needs ${colors}` };
  const terminal = strings(t.terminal, TERMINAL);
  if (terminal) return { error: `${c.path}: "terminal" needs ${terminal}` };
  return { ...(t as unknown as Theme), id: pluginThemeId(plugin, c.name), title: typeof t.title === "string" && t.title ? t.title : c.title };
}

/** What is registered now, by plugin: its key (what it was loaded from) and how to take it back. */
const loaded = new Map<string, { key: string; undo: (() => void)[] }>();

async function loadThemes(p: PluginInfo): Promise<(() => void)[]> {
  const undo: (() => void)[] = [];
  for (const c of p.contributes.themes) {
    try {
      const res = await fetch(pluginUrl(p.id, c.path));
      if (!res.ok) throw new Error(`${c.path}: ${res.status}`);
      const t = parseTheme(await res.json(), p.id, c);
      if ("error" in t) throw new Error(t.error);
      undo.push(registerTheme(t));
    } catch (err) {
      console.warn(`cmd: plugin ${p.id}'s theme ${c.name} didn't load: ${(err as Error).message}`);
    }
  }
  return undo;
}

/** Bring the registered themes in line with the list: an active plugin's in, the rest out. */
export async function syncThemes(plugins: PluginInfo[]): Promise<void> {
  const want = new Map(plugins.filter((p) => p.state === "active" && p.contributes.themes.length).map((p) => [p.id, `${p.version}:${p.path}:${JSON.stringify(p.contributes.themes)}`]));
  for (const [id, l] of loaded) {
    if (want.get(id) === l.key) continue;
    l.undo.forEach((fn) => fn());
    loaded.delete(id);
  }
  for (const [id, key] of want) {
    if (loaded.has(id)) continue;
    const entry = { key, undo: [] as (() => void)[] };
    loaded.set(id, entry);
    const undo = await loadThemes(plugins.find((p) => p.id === id)!);
    // Taken back meanwhile (the plugin stopped): don't keep what arrived late.
    if (loaded.get(id) === entry) entry.undo = undo;
    else undo.forEach((fn) => fn());
  }
}

let following = false;
/** Keep plugins' themes registered on this page as the list changes. */
export function followPluginThemes(): void {
  if (following) return;
  following = true;
  startPluginList();
  onPluginList(() => void syncThemes(pluginList().plugins));
  void syncThemes(pluginList().plugins);
}
