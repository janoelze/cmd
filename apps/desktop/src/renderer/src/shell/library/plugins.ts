// The Library's plugins: what is installed (plugins.list), what the community index offers
// (plugins.registry), and what is being done to them (install, update, uninstall, turn on or off,
// reload). Behind a small PluginsApi so stories and tests drive the Plugins area with stand-ins;
// livePluginsApi is the core's plugins.* methods, each asked for with `has` first (a core
// without the store answers as if it had nothing yet).

import { useCallback, useEffect, useRef, useState } from "react";
import type { CoreEvent, PluginInfo, RegistryList } from "@cmd/protocol";
import { cmd } from "../../lib/bridge.ts";

export type InstallSpec = { id: string } | { path: string } | { url: string; sha256?: string };

/** What the Plugins area needs from the core. */
export interface PluginsApi {
  list(): Promise<{ api: string; enabled: boolean; plugins: PluginInfo[] }>;
  registry(refresh?: boolean): Promise<RegistryList>;
  install(spec: InstallSpec): Promise<PluginInfo>;
  update(id: string): Promise<PluginInfo>;
  uninstall(id: string): Promise<void>;
  setEnabled(id: string, enabled: boolean): Promise<PluginInfo>;
  reload(id: string): Promise<PluginInfo>;
  /** Plugins changed elsewhere (the CLI, a file change): every plugin. Returns the unsubscribe. */
  onChanged(fn: (plugins: PluginInfo[]) => void): () => void;
}

const unavailable = () => Promise.reject(new Error("This version of cmd can't install plugins yet."));

/** The core's plugins.* methods. */
export const livePluginsApi: PluginsApi = {
  list: () => (cmd.has("plugins.list") ? cmd.call("plugins.list", {}) : Promise.resolve({ api: "", enabled: true, plugins: [] })),
  registry: (refresh) => (cmd.has("plugins.registry") ? cmd.call("plugins.registry", refresh ? { refresh } : {}) : Promise.resolve({ url: "", entries: [], blocked: [], fetchedAt: null })),
  install: (spec) => (cmd.has("plugins.install") ? cmd.call("plugins.install", spec) : unavailable()),
  update: (id) => (cmd.has("plugins.update") ? cmd.call("plugins.update", { id }) : unavailable()),
  uninstall: (id) => (cmd.has("plugins.uninstall") ? cmd.call("plugins.uninstall", { id }).then(() => {}) : unavailable()),
  setEnabled: (id, enabled) => (cmd.has("plugins.setEnabled") ? cmd.call("plugins.setEnabled", { id, enabled }) : unavailable()),
  reload: (id) => (cmd.has("plugins.reload") ? cmd.call("plugins.reload", { id }) : unavailable()),
  onChanged: (fn) => cmd.onEvent((e: CoreEvent) => e.type === "plugins.changed" && fn(e.plugins)),
};

/** What is happening to a plugin now. */
export type Busy = "installing" | "updating" | "uninstalling" | "switching" | "reloading";

export interface PluginsState {
  /** Null until plugins.list answered. */
  plugins: PluginInfo[] | null;
  /** False: safe mode (Settings → Plugins → Load plugins off, or CMD_NO_PLUGINS). */
  enabled: boolean;
  registry: RegistryList | null;
  /** The index is being read. */
  reading: boolean;
  busy: Record<string, Busy>;
  /** The last action's failure, per plugin id. */
  errors: Record<string, string>;
  refresh(): void;
  install(id: string): Promise<boolean>;
  update(id: string): Promise<boolean>;
  uninstall(id: string): Promise<boolean>;
  setEnabled(id: string, enabled: boolean): Promise<void>;
  reload(id: string): Promise<void>;
  dismiss(id: string): void;
}

/** The Plugins area's state over a PluginsApi: loaded on mount, kept current by plugins.changed and after each action. */
export function usePlugins(api: PluginsApi = livePluginsApi): PluginsState {
  const [plugins, setPlugins] = useState<PluginInfo[] | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [registry, setRegistry] = useState<RegistryList | null>(null);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState<Record<string, Busy>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const live = useRef(true);

  const load = useCallback(() => {
    void api.list().then(
      (l) => live.current && (setPlugins(l.plugins), setEnabled(l.enabled)),
      () => live.current && setPlugins([]),
    );
  }, [api]);
  const read = useCallback(
    (refresh?: boolean) => {
      setReading(true);
      void api
        .registry(refresh)
        .then(
          (r) => live.current && setRegistry(r),
          (e: Error) => live.current && setRegistry((r) => ({ url: r?.url ?? "", entries: r?.entries ?? [], blocked: r?.blocked ?? [], fetchedAt: r?.fetchedAt ?? null, error: e.message })),
        )
        .finally(() => live.current && setReading(false));
    },
    [api],
  );
  useEffect(() => {
    live.current = true;
    load();
    read();
    const off = api.onChanged((p) => live.current && setPlugins(p));
    return () => {
      live.current = false;
      off();
    };
  }, [api, load, read]);

  /** Run one action on a plugin: busy while it runs, its failure kept for the row; true when it worked. */
  const act = useCallback(
    async (id: string, what: Busy, run: () => Promise<unknown>): Promise<boolean> => {
      setBusy((b) => ({ ...b, [id]: what }));
      setErrors(({ [id]: _, ...rest }) => rest);
      try {
        await run();
        return true;
      } catch (e) {
        if (live.current) setErrors((x) => ({ ...x, [id]: (e as Error).message }));
        return false;
      } finally {
        if (live.current) {
          setBusy(({ [id]: _, ...rest }) => rest);
          load();
        }
      }
    },
    [load],
  );

  return {
    plugins,
    enabled,
    registry,
    reading,
    busy,
    errors,
    refresh: () => read(true),
    install: (id) => act(id, "installing", () => api.install({ id })),
    update: (id) => act(id, "updating", () => api.update(id)),
    uninstall: (id) => act(id, "uninstalling", () => api.uninstall(id)),
    setEnabled: (id, on) => act(id, "switching", () => api.setEnabled(id, on)).then(() => {}),
    reload: (id) => act(id, "reloading", () => api.reload(id)).then(() => {}),
    dismiss: (id) => setErrors(({ [id]: _, ...rest }) => rest),
  };
}

/** "Pomodoro widget, 2 commands, 1 setting": what a plugin adds, from its titles. */
export function addsLine(c: { windows: { role: "widget" | "window" }[]; commands: unknown[]; settings: unknown[]; themes: unknown[] }): string {
  const n = (k: number, one: string, many = `${one}s`) => (k ? `${k} ${k === 1 ? one : many}` : null);
  const widgets = c.windows.filter((w) => w.role === "widget").length;
  return [n(widgets, "widget"), n(c.windows.length - widgets, "window"), n(c.commands.length, "command"), n(c.settings.length, "setting"), n(c.themes.length, "theme")].filter(Boolean).join(", ");
}

/** Whether an entry or plugin matches a search: every word somewhere in its words. */
export function matchesQuery(words: (string | undefined)[], query: string): boolean {
  const hay = words.filter(Boolean).join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
}

/** "2 h ago": when the index was read, short. */
export function ago(t: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400);
  return d === 1 ? "yesterday" : `${d} days ago`;
}
