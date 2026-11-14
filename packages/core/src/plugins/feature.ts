// Plugins as one feature (kernel/features.ts): the host (`core.plugins`, host.ts), its
// startup job (find, contribute, activate: after the core answers, docs/34), its teardown,
// and every plugins.* method (protocol plugins.ts). The store (install.ts, registry.ts) is
// made here once the host knows its folders; whenever the community index is read, its
// blocklist and newer versions reach the host (PluginInfo.update; a blocked plugin stops, state
// "blocked"). At startup the copy read last time applies before any plugin activates.

import path from "node:path";
import { RpcError, type PluginsMethods, type RpcCode } from "@cmd/protocol";
import type { CoreContext } from "../kernel/context.ts";
import type { Feature } from "../kernel/features.ts";
import { IN_CORE, type HandlerSlice } from "../kernel/handlers.ts";
import type { Connection } from "../kernel/connection.ts";
import { API_VERSION, type Caller } from "./api.ts";
import { defaultRoots } from "./discover.ts";
import { PluginHost } from "./host.ts";
import { createPluginStore, PluginStoreError, type PluginStore } from "./install.ts";
import { indexUrlFromEnv } from "./registry.ts";

export type { PluginHost };

/** The host (`core.plugins`); `stateDir` is read at start, when the core's options are there. */
export function createPluginHost(core: CoreContext, stateDir: () => string | null | undefined): PluginHost {
  return new PluginHost(core, () => defaultRoots(stateDir() ?? null), { watchLinked: true });
}

/** How each refusal of the store reaches a client. */
const CODES: Record<PluginStoreError["code"], RpcCode> = {
  "not-found": "notFound",
  blocked: "denied",
  unsafe: "denied",
  mismatch: "failed",
  incompatible: "conflict",
  "up-to-date": "conflict",
  invalid: "invalidParams",
  "too-large": "invalidParams",
  unreachable: "unavailable",
};

/** A store call, its refusals as RPC errors (their messages are for people, as they are). The themes feature's too. */
export async function rpc<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof PluginStoreError) throw RpcError.of(CODES[e.code], e.message);
    throw e;
  }
}

/** Who calls a plugin's rpc handler, from the connection: inside the core, the app (its view half), else a client such as the CLI. */
export function callerOf(core: Pick<CoreContext, "server">, conn: Connection | null): Caller {
  if (!conn) return { from: "core" };
  return { from: core.server.state(conn).client === "app" ? "view" : "cli" };
}

const stores = new WeakMap<PluginHost, PluginStore>();

/** The host's store, made the first time it's needed (the host's folders are known once it started). Its registry is the themes feature's too: one index, one copy. */
export function storeOf(core: CoreContext): PluginStore {
  const host = core.plugins;
  let s = stores.get(host);
  if (s) return s;
  const { home, state } = host.roots;
  if (!home || !state) throw RpcError.of("unavailable", "Installing plugins needs a cmd that keeps its state on disk.");
  s = createPluginStore({
    pluginsHome: home,
    stateDir: path.dirname(state),
    // Read once, when the store is made (at startup in a core with state): not a setting.
    indexUrl: indexUrlFromEnv(),
    onChanged: () => host.rescan(),
  });
  stores.set(host, s);
  return s;
}

/** Who wants to hear that the index was read (the themes feature: its blocklist reaches installed themes). */
const indexListeners = new WeakMap<CoreContext["plugins"], Set<() => void>>();
export function onIndexApplied(core: CoreContext, fn: () => void): () => void {
  let set = indexListeners.get(core.plugins);
  if (!set) indexListeners.set(core.plugins, (set = new Set()));
  set.add(fn);
  return () => set.delete(fn);
}

/** The copy of the index in hand, applied: blocked plugins stop, installed ones learn their updates, and blocked themes stop (themes/feature.ts). */
export async function applyIndex(core: CoreContext, s: PluginStore): Promise<void> {
  const updates = s.updatesFor(s.installed());
  core.plugins.setUpdates(updates);
  await core.plugins.setBlocked((s.registry.cached()?.blocked ?? []).filter((b) => (b.kind ?? "plugin") === "plugin"));
  for (const fn of indexListeners.get(core.plugins) ?? []) fn();
}

export const pluginsFeature = {
  id: "plugins",
  handlers: (core: CoreContext): HandlerSlice<keyof PluginsMethods> => ({
    "plugins.list": () => ({ api: API_VERSION, enabled: !core.plugins.safeMode, plugins: core.plugins.list() }),
    "plugins.setEnabled": (p) => core.plugins.setEnabled(p.id, p.enabled),
    "plugins.reload": (p) => core.plugins.reload(p.id),
    "plugins.call": (p, { conn } = IN_CORE) => core.plugins.call(p.plugin, p.method, p.params, callerOf(core, conn)),
    "plugins.command": (p) => core.plugins.command(p.id, p.args),
    "plugins.registry": async (p) => {
      const s = storeOf(core);
      const list = await s.list({ refresh: p.refresh });
      await applyIndex(core, s);
      return list;
    },
    "plugins.install": async (p) => {
      const s = storeOf(core);
      const r = await rpc(() => s.install(p));
      await applyIndex(core, s);
      return core.plugins.info(r.id);
    },
    "plugins.update": async (p) => {
      const s = storeOf(core);
      const r = await rpc(() => s.update(p.id));
      await applyIndex(core, s);
      return core.plugins.info(r.id);
    },
    "plugins.uninstall": async (p) => {
      const had = core.plugins.list().find((x) => x.id === p.id);
      if (had && had.source !== "installed") {
        throw RpcError.of("denied", had.source === "linked" ? `${had.title} is linked, not installed: unlink it instead.` : `${had.title} comes with cmd: turn it off instead.`);
      }
      const s = storeOf(core);
      await rpc(() => s.uninstall(p.id));
      await applyIndex(core, s);
      return null;
    },
    "plugins.link": (p) => core.plugins.link(p.path),
    "plugins.unlink": async (p) => (await core.plugins.unlink(p.id), null),
  }),
  startup: {
    label: "Loading plugins",
    run: async (core: CoreContext) => {
      // The index read last time (no download at startup): its blocklist applies before anything activates.
      try {
        const s = storeOf(core);
        if (s.registry.cached()) await applyIndex(core, s);
      } catch {
        // An in-memory core has no store.
      }
      // Not waiting for activations: the startup jobs after this one go on meanwhile.
      await core.plugins.start();
    },
  },
  dispose: (core: CoreContext) => core.plugins.dispose(),
} satisfies Feature;
