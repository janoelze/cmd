// The plugins the core knows (plugins.list), kept current from plugins.changed, for every page
// that needs them: the app window (view halves, commands, themes, a window whose plugin is off)
// and the Settings window (themes, each plugin's settings). A core without plugins lists none.

import { useSyncExternalStore } from "react";
import type { PluginInfo } from "@cmd/protocol";
import { cmd } from "../lib/bridge.ts";

export interface PluginList {
  /** False in safe mode (plugins.enabled off, or CMD_NO_PLUGINS=1). */
  enabled: boolean;
  /** The plugin API version the core speaks. */
  api: string;
  plugins: PluginInfo[];
  /** The core has answered (a window of an unknown kind may be a built-in plugin's until then). */
  loaded: boolean;
}

let list: PluginList = { enabled: true, api: "", plugins: [], loaded: false };
const listeners = new Set<() => void>();
let started = false;

function set(next: PluginList): void {
  list = next;
  for (const fn of listeners) fn();
}

async function load(): Promise<void> {
  if (!cmd.has("plugins.list")) return set({ enabled: true, api: "", plugins: [], loaded: true });
  set({ ...(await cmd.call("plugins.list", {})), loaded: true });
}

/** Follow the core's list: read on every connection, then from plugins.changed. Once per page. */
export function startPluginList(): void {
  if (started) return;
  started = true;
  cmd.onEvent((e) => e.type === "plugins.changed" && set({ ...list, plugins: e.plugins }));
  cmd.onStatus((s) => s === "connected" && void load().catch(() => {}));
}

export const pluginList = (): PluginList => list;

export function onPluginList(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function usePluginList(): PluginList {
  return useSyncExternalStore(onPluginList, pluginList);
}

export const pluginById = (id: string): PluginInfo | undefined => list.plugins.find((p) => p.id === id);
