// Plugins as one feature (kernel/features.ts): the host (`core.plugins`, host.ts), its
// startup job (find, contribute, activate: after the core answers, docs/34), its teardown,
// and every plugins.* method (protocol plugins.ts). The store's methods (registry, install,
// uninstall, update) are its own files' and stay unavailable until they are wired here.

import { RpcError, type PluginsMethods } from "@cmd/protocol";
import type { CoreContext } from "../kernel/context.ts";
import type { Feature } from "../kernel/features.ts";
import type { HandlerSlice } from "../kernel/handlers.ts";
import { API_VERSION } from "./api.ts";
import { defaultRoots } from "./discover.ts";
import { PluginHost } from "./host.ts";

export type { PluginHost };

/** The host (`core.plugins`); `stateDir` is read at start, when the core's options are there. */
export function createPluginHost(core: CoreContext, stateDir: () => string | null | undefined): PluginHost {
  return new PluginHost(core, () => defaultRoots(stateDir() ?? null), { watchLinked: true });
}

const notYet = (): never => {
  throw RpcError.of("unavailable", "Installing plugins isn't available in this version of cmd yet.");
};

export const pluginsFeature = {
  id: "plugins",
  handlers: (core: CoreContext): HandlerSlice<keyof PluginsMethods> => ({
    "plugins.list": () => ({ api: API_VERSION, enabled: !core.plugins.safeMode, plugins: core.plugins.list() }),
    "plugins.setEnabled": (p) => core.plugins.setEnabled(p.id, p.enabled),
    "plugins.reload": (p) => core.plugins.reload(p.id),
    "plugins.call": (p) => core.plugins.call(p.plugin, p.method, p.params, { from: p.from ?? "cli", ...(p.workspaceId ? { workspace: p.workspaceId } : {}) }),
    "plugins.command": (p) => core.plugins.command(p.id, p.args),
    "plugins.registry": () => ({ url: core.settings.settings["plugins.registry"], entries: [], blocked: [], fetchedAt: null }),
    "plugins.install": notYet,
    "plugins.uninstall": notYet,
    "plugins.update": notYet,
    "plugins.link": (p) => core.plugins.link(p.path),
    "plugins.unlink": async (p) => (await core.plugins.unlink(p.id), null),
  }),
  startup: { label: "Loading plugins", run: (core: CoreContext) => core.plugins.start() },
  dispose: (core: CoreContext) => core.plugins.dispose(),
} satisfies Feature;
