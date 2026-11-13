// Plugins as one feature (kernel/features.ts): the plugins.* methods (protocol plugins.ts).
// For now the contract only: no plugin loads yet, so the list is empty and everything
// that would act on a plugin answers `unavailable`. The plugin host (loading, activation,
// the API object) and the store (registry, install) take these handlers over.

import { API_VERSION } from "@cmd/api";
import { PLUGINS_ENV, RpcError, type PluginsMethods } from "@cmd/protocol";
import type { CoreContext } from "../kernel/context.ts";
import type { Feature } from "../kernel/features.ts";
import type { HandlerSlice } from "../kernel/handlers.ts";

const notYet = (): never => {
  throw RpcError.of("unavailable", "Plugins aren't available in this version of cmd yet.");
};

export const pluginsFeature = {
  id: "plugins",
  handlers: (core: CoreContext): HandlerSlice<keyof PluginsMethods> => ({
    "plugins.list": () => ({ api: API_VERSION, enabled: core.settings.settings["plugins.enabled"] && process.env[PLUGINS_ENV.off] !== "1", plugins: [] }),
    "plugins.setEnabled": notYet,
    "plugins.reload": notYet,
    "plugins.call": notYet,
    "plugins.command": notYet,
    "plugins.registry": () => ({ url: core.settings.settings["plugins.registry"], entries: [], blocked: [], fetchedAt: null }),
    "plugins.install": notYet,
    "plugins.uninstall": notYet,
    "plugins.update": notYet,
    "plugins.link": notYet,
    "plugins.unlink": notYet,
  }),
} satisfies Feature;
