// Plugins in an app window, wired up once (main.tsx): the core's list (list.ts), their themes
// (themes.ts), their view halves (loader.ts) over the app as AppHost (api.ts), and window types
// that come and go with them (window.typesChanged).

import { toast } from "@cmd/ui";
import { cmd } from "../lib/bridge.ts";
import { select, selected } from "../lib/selection.ts";
import { getState, onState, windowTypesChanged } from "../lib/store.ts";
import { setWindowStatus } from "../lib/windowActions.ts";
import { registerWindowView, setWindowTypes } from "../windows/registry.ts";
import type { AppHost } from "./api.ts";
import { registerPluginCommand } from "./commands.ts";
import { onPluginList, pluginById, pluginList, startPluginList } from "./list.ts";
import { reloadView, syncViews, type LoaderDeps } from "./loader.ts";
import { HOST_GLOBAL, shimSources } from "./modules.ts";
import { pluginWindowComponent } from "./PluginView.tsx";
import { followPluginThemes } from "./themes.ts";

const pluginEvents = new Set<(plugin: string, event: string, data: unknown) => void>();

const host: AppHost = {
  state: getState,
  onState,
  call: (method, params) => cmd.call(method, params),
  onPluginEvent: (fn) => (pluginEvents.add(fn), () => void pluginEvents.delete(fn)),
  registerView: registerWindowView,
  registerCommand: registerPluginCommand,
  setStatus: setWindowStatus,
  select,
  selected,
  toast: (message, o) => void toast(message, o),
  windowComponent: pluginWindowComponent,
};

let installing: Promise<void> | null = null;
const deps: LoaderDeps = {
  host,
  // The app's own modules, in a chunk of their own, on the global the shims read; then the shims.
  installHost: () =>
    (installing ??= import("./host.ts").then(async ({ modules }) => {
      (globalThis as Record<string, unknown>)[HOST_GLOBAL] = modules;
      await cmd.pluginHostShims(shimSources(modules));
    })),
  importModule: (url) => import(/* @vite-ignore */ url),
  addStyle(url, plugin) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = url;
    link.dataset.plugin = plugin;
    document.head.append(link);
    return () => link.remove();
  },
};

/** Load a plugin's view half again (a window's Reload after its view failed). */
export function reloadPluginView(id: string): Promise<void> {
  const p = pluginById(id);
  return p ? reloadView(p, deps) : Promise.resolve();
}

let started = false;
/** Start plugins in this app window. */
export function startPlugins(): void {
  if (started) return;
  started = true;
  startPluginList();
  followPluginThemes();
  cmd.onEvent((e) => {
    if (e.type === "plugins.event") for (const fn of pluginEvents) fn(e.plugin, e.event, e.data);
    else if (e.type === "window.typesChanged") (setWindowTypes(e.types), windowTypesChanged());
  });
  const sync = () => void syncViews(pluginList().enabled ? pluginList().plugins : [], deps);
  onPluginList(sync);
  sync();
}
