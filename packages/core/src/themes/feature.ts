// Themes as one feature (kernel/features.ts; docs/62-themes.md): the store of your themes
// (store.ts), made the first time it's needed in the themes home, its startup job (watch the
// folder, so a theme saved by hand applies live), its teardown, and every themes.* method
// (protocol themes.ts). The community index is the plugin store's (one index, one copy, one
// setting); whenever it is read, its theme blocks reach the list (themes.changed).

import os from "node:os";
import path from "node:path";
import { RpcError, THEMES_ENV, type ThemesMethods } from "@cmd/protocol";
import type { CoreContext } from "../kernel/context.ts";
import type { Feature } from "../kernel/features.ts";
import type { HandlerSlice } from "../kernel/handlers.ts";
import { applyIndex, onIndexApplied, rpc, storeOf } from "../plugins/feature.ts";
import { createThemeStore, type ThemeStore } from "./store.ts";

/** ~/.cmd/themes, or CMD_THEMES_HOME; null for a core that keeps nothing on disk (no plugins state either). */
export function themesHome(core: Pick<CoreContext, "plugins">): string | null {
  const env = process.env[THEMES_ENV.home];
  if (env) return path.resolve(env);
  return core.plugins.roots.state ? path.join(os.homedir(), ".cmd", "themes") : null;
}

const stores = new WeakMap<CoreContext["plugins"], ThemeStore>();

/** The core's theme store, made the first time it's needed; null without a themes home. */
export function themeStoreOf(core: CoreContext): ThemeStore | null {
  const have = stores.get(core.plugins);
  if (have) return have;
  const home = themesHome(core);
  if (!home) return null;
  const s = createThemeStore({
    home,
    registry: () => {
      try {
        return storeOf(core).registry;
      } catch {
        return null; // an in-memory core has no index
      }
    },
    onChanged: (themes) => core.broadcast({ type: "themes.changed", themes }),
  });
  stores.set(core.plugins, s);
  onIndexApplied(core, () => s.refresh());
  return s;
}

const need = (core: CoreContext): ThemeStore => {
  const s = themeStoreOf(core);
  if (!s) throw RpcError.of("unavailable", "Installing themes needs a cmd that keeps its state on disk.");
  return s;
};

export const themesFeature = {
  id: "themes",
  handlers: (core: CoreContext): HandlerSlice<keyof ThemesMethods> => ({
    "themes.list": () => {
      const s = themeStoreOf(core);
      return { home: s?.home ?? null, themes: s?.list() ?? [] };
    },
    "themes.registry": async (p) => {
      const list = await need(core).registryList({ refresh: p.refresh });
      // One index: what it blocks now reaches plugins and themes alike (applyIndex tells the store too).
      try {
        await applyIndex(core, storeOf(core));
      } catch {
        need(core).refresh();
      }
      return list;
    },
    "themes.install": (p) => rpc(() => need(core).install(p)),
    "themes.uninstall": async (p) => (await rpc(() => need(core).uninstall(p.id)), null),
  }),
  startup: {
    label: "Watching themes",
    run: (core: CoreContext) => themeStoreOf(core)?.watch(),
  },
  dispose: (core: CoreContext) => {
    stores.get(core.plugins)?.close();
    stores.delete(core.plugins);
  },
} satisfies Feature;
