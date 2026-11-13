// Plugins' commands in an app window: every active plugin's contributes.commands, as app commands
// with ids `plugin:<id>.<name>`. They are in the Plugins menu (MenuLists.plugins, through main like
// Quick Commands), the palette and keybindings.json by that id. One runs its view half's handler
// (registered through the API, plugins/api.ts) when it has one, which also says when it applies
// and whether it is checked; else its core half's (plugins.command).

import { useSyncExternalStore } from "react";
import { parsePluginCommandId, PLUGINS_TITLE, type PluginInfo } from "@cmd/protocol";
import { iconOr, toast } from "@cmd/ui";
import { prettyAccelerator, PLUGIN_COMMAND_PREFIX, type MenuLists, type MenuState, type PluginMenuId } from "../../../shared/commands.ts";
import { cmd } from "../lib/bridge.ts";
import { keybindings } from "../lib/keybindings.ts";
import { commandContext, type CommandContext, type Target } from "../shell/commands/registry.ts";
import type { PaletteItem } from "../shell/Palette.tsx";
import type { HostCommand } from "./api.ts";
import { onPluginList, pluginList } from "./list.ts";

const handlers = new Map<string, { plugin: string; command: HostCommand }>();
let version = 0;
const listeners = new Set<() => void>();
const changed = () => {
  version++;
  for (const fn of listeners) fn();
};
onPluginList(changed);

/** A view half's handler for one of its commands; returns how to take it back. */
export function registerPluginCommand(id: string, plugin: string, command: HostCommand): () => void {
  const entry = { plugin, command };
  handlers.set(id, entry);
  changed();
  return () => {
    if (handlers.get(id) === entry) handlers.delete(id), changed();
  };
}

/** Re-render when plugins' commands change (the menu bar's state follows it). */
export function usePluginCommands(): number {
  return useSyncExternalStore(
    (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
    () => version,
  );
}

export interface PluginCommand {
  id: PluginMenuId;
  label: string;
  plugin: PluginInfo;
  /** Its default shortcuts (keybindings.json's for its id win). */
  keys: string[];
  icon?: string;
}

/** Every active plugin's commands, in the list's order. */
export function pluginCommands(plugins: PluginInfo[] = pluginList().plugins): PluginCommand[] {
  return plugins
    .filter((p) => p.state === "active")
    .flatMap((p) => p.contributes.commands.map((c) => ({ id: `${PLUGIN_COMMAND_PREFIX}${p.id}.${c.name}` as PluginMenuId, label: c.title, plugin: p, keys: c.keys ?? [], icon: c.icon })));
}

const applies = (id: string, c: CommandContext): boolean => {
  const h = handlers.get(id)?.command;
  return !h?.when || h.when(c);
};

/** The Plugins menu's items, and which are enabled and checked now (menuState). */
export function pluginMenu(c: CommandContext): { plugins: NonNullable<MenuLists["plugins"]>; enabled: MenuState["enabled"]; checked: MenuState["checked"] } {
  const enabled: MenuState["enabled"] = {};
  const checked: MenuState["checked"] = {};
  const plugins = pluginCommands().map((p) => {
    const h = handlers.get(p.id)?.command;
    enabled[p.id] = applies(p.id, c);
    if (h?.checked) checked[p.id] = h.checked(c);
    return { id: p.id, label: p.label, plugin: p.plugin.id, keys: p.keys, ...(h?.checked ? { checkable: true } : {}) };
  });
  return { plugins, enabled, checked };
}

/** The palette's Plugins group: the commands that apply here, with their shortcuts. */
export function pluginItems(c: CommandContext): PaletteItem[] {
  const bindings = keybindings().bindings;
  return pluginCommands()
    .filter((p) => applies(p.id, c))
    .map((p) => ({
      id: p.id,
      group: PLUGINS_TITLE,
      icon: iconOr(p.icon ?? (p.plugin.icon.type === "name" ? p.plugin.icon.name : undefined), "puzzle-piece"),
      label: p.label.replace(/…$/, ""),
      meta: p.plugin.title,
      hint: prettyAccelerator((bindings[p.id] ?? p.keys)[0]),
      run: () => runPluginCommand(p.id),
    }));
}

/** A menu item's or palette item's id as a plugin command's, or null for any other. */
export const isPluginCommand = (id: string): boolean => !!parsePluginCommandId(id);

/** Run a plugin's command for `target` (the selection by default), if it applies. */
export function runPluginCommand(id: string, target?: Target): void {
  const parsed = parsePluginCommandId(id);
  const plugin = parsed && pluginList().plugins.find((p) => p.id === parsed.plugin);
  if (!parsed || plugin?.state !== "active") return;
  const h = handlers.get(id)?.command;
  if (h) {
    const c = commandContext(target);
    if (!h.when || h.when(c)) h.run(c);
    return;
  }
  if (!cmd.has("plugins.command")) return;
  void cmd.call("plugins.command", { id }).catch((err: Error) => toast(`${plugin.title} couldn't run that: ${err.message}`, { tone: "danger" }));
}
