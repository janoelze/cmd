// Plugins' view halves in an app window: for each active plugin with a `view`, its stylesheet is
// linked and its ES module imported (from cmd-plugin://, its bare imports resolved to the app's
// own modules: modules.ts), and its default export activated with a ViewContext (api.ts). When
// the plugin stops, is reloaded or changes (another view URL), its subscriptions are disposed,
// `deactivate` runs and everything it registered is taken back. A plugin that throws while
// loading or activating is reported here (viewStatus) and in its windows, never in the app.
//
// The bundle a view half ships: one ES module (no code splitting, nothing it imports relative
// to itself), with the modules in HOST_MODULES left as bare imports, JSX on React's automatic
// runtime in production mode; the test plugin's build.mjs (apps/desktop/test/fixtures/plugins/
// hello) is the esbuild config. Its URL changes when the core loads it again (a reload), so the
// module is imported anew; "Reload" here adds a counter of its own.

import { useSyncExternalStore } from "react";
import type { Plugin } from "@cmd/api";
import type { ViewContext } from "@cmd/api/view";
import type { PluginInfo } from "@cmd/protocol";
import { createViewContext, type AppHost } from "./api.ts";

/** A view half's state in this window. */
export type ViewStatus = { state: "loading" } | { state: "active" } | { state: "failed"; error: string };

/** What the loader needs from the page (a test gives fakes). */
export interface LoaderDeps {
  host: AppHost;
  /** Make the app's modules importable (once). */
  installHost(): Promise<void>;
  /** import() of a plugin's module URL. */
  importModule(url: string): Promise<unknown>;
  /** Link a stylesheet; returns how to remove it. */
  addStyle(url: string, plugin: string): () => void;
}

const status = new Map<string, ViewStatus>();
let statusVersion = 0;
const statusListeners = new Set<() => void>();
function setStatus(id: string, s: ViewStatus | null): void {
  if (s) status.set(id, s);
  else status.delete(id);
  statusVersion++;
  for (const fn of statusListeners) fn();
}

export const viewStatus = (id: string): ViewStatus | undefined => status.get(id);

export function useViewStatus(id: string): ViewStatus | undefined {
  useSyncExternalStore(
    (fn) => (statusListeners.add(fn), () => void statusListeners.delete(fn)),
    () => statusVersion,
  );
  return status.get(id);
}

/** What runs now, by plugin: what it was loaded from, and how to stop it. */
const running = new Map<string, { key: string; stop: () => Promise<void> }>();
/** Each plugin's queue: one load or stop at a time, in order. */
const queues = new Map<string, Promise<void>>();
/** Reloads asked for here (Reload in a window), by plugin: a fresh import of the same URL. */
const reloads = new Map<string, number>();

const enqueue = (id: string, job: () => Promise<void>): Promise<void> => {
  const next = (queues.get(id) ?? Promise.resolve()).then(job, job);
  queues.set(id, next);
  return next;
};

/** The URL imported: the core's, with a counter of local reloads so the module is fetched again. */
function moduleUrl(url: string, reload: number): string {
  if (!reload) return url;
  const u = new URL(url);
  u.searchParams.set("reload", String(reload));
  return u.href;
}

const keyOf = (p: PluginInfo) => JSON.stringify([p.version, p.view?.url, p.view?.styles, reloads.get(p.id) ?? 0]);

/** Wanted here: running in the core, with a view half. */
const wanted = (p: PluginInfo) => p.state === "active" && !!p.view;

async function start(p: PluginInfo, deps: LoaderDeps): Promise<void> {
  const view = p.view!;
  setStatus(p.id, { state: "loading" });
  let removeStyle: (() => void) | undefined;
  let context: ReturnType<typeof createViewContext> | undefined;
  try {
    await deps.installHost();
    if (view.styles) removeStyle = deps.addStyle(moduleUrl(view.styles, reloads.get(p.id) ?? 0), p.id);
    const mod = (await deps.importModule(moduleUrl(view.url, reloads.get(p.id) ?? 0))) as { default?: Partial<Plugin<ViewContext>> };
    const half = mod.default;
    if (!half || typeof half.activate !== "function") throw new Error("Its view module has no default export with activate (defineView({ activate(cmd) { … } })).");
    context = createViewContext(p, deps.host);
    await half.activate(context.ctx);
    const ctx = context;
    running.set(p.id, {
      key: keyOf(p),
      stop: async () => {
        ctx.dispose();
        try {
          await half.deactivate?.();
        } catch (err) {
          console.error(`cmd: plugin ${p.id}: deactivate failed`, err);
        }
        removeStyle?.();
      },
    });
    setStatus(p.id, { state: "active" });
  } catch (err) {
    context?.dispose();
    removeStyle?.();
    console.error(`cmd: plugin ${p.id}'s view didn't load`, err);
    setStatus(p.id, { state: "failed", error: err instanceof Error ? err.message : String(err) });
    // Kept as tried; the next list from the core (plugins.changed) tries it again (main may not have known its folder yet).
    running.set(p.id, { key: keyOf(p), stop: async () => {} });
  }
}

async function stop(id: string): Promise<void> {
  const r = running.get(id);
  if (!r) return;
  running.delete(id);
  await r.stop();
  setStatus(id, null);
}

/** Bring the view halves in line with the core's list: start what is wanted and new or changed, stop the rest. */
export function syncViews(plugins: PluginInfo[], deps: LoaderDeps): Promise<void> {
  const jobs: Promise<void>[] = [];
  const want = new Map(plugins.filter(wanted).map((p) => [p.id, p]));
  for (const [id, r] of running) {
    const p = want.get(id);
    if (!p || keyOf(p) !== r.key) jobs.push(enqueue(id, () => stop(id)));
  }
  for (const [id, p] of want) {
    jobs.push(
      enqueue(id, async () => {
        if (running.get(id)?.key === keyOf(p) && status.get(id)?.state !== "failed") return;
        await stop(id);
        await start(p, deps);
      }),
    );
  }
  return Promise.all(jobs).then(() => {});
}

/** Load a plugin's view half again from its folder (a window's Reload). */
export function reloadView(p: PluginInfo, deps: LoaderDeps): Promise<void> {
  reloads.set(p.id, (reloads.get(p.id) ?? 0) + 1);
  return enqueue(p.id, async () => {
    await stop(p.id);
    if (wanted(p)) await start(p, deps);
  });
}

/** Stop every view half (tests; a page going away needs nothing: its windows go with it). */
export async function stopAll(): Promise<void> {
  await Promise.all([...running.keys()].map((id) => enqueue(id, () => stop(id))));
}
