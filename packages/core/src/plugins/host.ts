// The plugin host (`core.plugins`): finds plugins (discover.ts), decides whether each runs
// (its manifest, the API range, the community index's blocklist, your choice, safe mode),
// applies its contributions (contributions.ts) and activates its core half with the API
// (api.ts), and takes all of it back when it is turned off, reloaded, removed or fails.
//
// Plugins are trusted code, but their mistakes stay theirs: a throw or a rejection from
// code nobody waits on (activate, a listener, a timer) turns the plugin off and says why
// (state "failed"); a throw from a handler someone called goes back to that caller. Plugin
// code runs under the scheduler's mark "plugin: <id>", so the lag watchdog names it.
//
// Safe mode (the plugins.enabled setting off, or CMD_NO_PLUGINS=1) stops installed and
// linked plugins; built-in ones still run: they are part of cmd.
//
// One change to a plugin at a time: loading, stopping, reloading and turning it on or off go
// through its queue (#serial), as rescans (installing, uninstalling, linking) and the
// blocklist do, so an operation never starts on a plugin another one is still stopping.
// Callers wait for that, not for activate: they get the plugin's state while it may still
// be starting (start, at startup, waits for nothing).

import fs from "node:fs";
import path from "node:path";
import { blockedBy, parsePluginCommandId, pluginKind, PLUGINS_ENV, RpcError, satisfiesApi, type PluginInfo, type PluginManifest, type PluginState, type RegistryBlock } from "@cmd/protocol";
import { claimCrashes, logger } from "@cmd/protocol/node";
import type { CoreContext } from "../kernel/context.ts";
import { API_VERSION, createPluginContext, EventHub, type Caller, type Plugin, type PluginContext, type PluginRuntime } from "./api.ts";
import { contribute, contributedKind, pluginUrl, resolveIcon } from "./contributions.ts";
import { discover, readPlugin, type Found, type PluginRoots } from "./discover.ts";
import { importPlugin, thrownFrom } from "./loader.ts";
import { Scope } from "./scope.ts";
import { PluginPrefs, pluginSecrets, PluginStorage } from "./state.ts";
import type { WidgetSecrets } from "../widgets/secrets.ts";

const log = logger("plugins");

/** How long start, reload and enabling wait for a plugin's activate before answering (it carries on after). */
const ACTIVATE_WAIT_MS = 3000;
/** How long a deactivate may take before the plugin is let go anyway. */
const DEACTIVATE_WAIT_MS = 2000;
/** Linked plugins reload this long after their files stop changing. */
const RELOAD_DEBOUNCE_MS = 300;

const EMPTY = { windows: [], commands: [], settings: [], themes: [] };

/** One activation: what it registered, its module and its context. */
interface Run {
  scope: Scope;
  rt: PluginRuntime;
  plugin: Plugin | null;
  ctx: PluginContext | null;
  /** Its activate: settled once it ran (or failed). */
  done: Promise<void>;
}

interface Rec {
  id: string;
  found: Found;
  state: PluginState;
  error?: string;
  run: Run | null;
  /** Bumped at each load: the import's and the view's cache-busting version. */
  version: number;
}

/** A window type's kind for PluginInfo (one refused for its legacyKind: its plugin failed, so plugin:<id>/<name>). */
const kindOr = (m: PluginManifest, w: PluginManifest["contributes"]["windows"][number], source: PluginInfo["source"]) => {
  try {
    return contributedKind(m, w, source);
  } catch {
    return pluginKind(m.id, w.name);
  }
};

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const asError = (err: unknown) => (err instanceof Error ? err : new Error(String(err)));

function settle(ps: Promise<unknown>[], ms: number): Promise<void> {
  if (!ps.length) return Promise.resolve();
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([Promise.allSettled(ps), new Promise<void>((r) => (timer = setTimeout(r, ms)))]).then(() => clearTimeout(timer));
}

export class PluginHost {
  #core: CoreContext;
  #roots: () => PluginRoots;
  #overrides: Partial<PluginRoots> = {};
  #recs = new Map<string, Rec>();
  #prefs = new PluginPrefs(null);
  #storage = new PluginStorage(null);
  #secrets: WidgetSecrets = pluginSecrets(null);
  #hub: EventHub | null = null;
  #blocked: RegistryBlock[] = [];
  #updates = new Map<string, string>();
  #watchers = new Map<string, { close(): void }>();
  #undo: (() => void)[] = [];
  /** Each plugin's queue: one load, stop or reload at a time, in order. */
  #queues = new Map<string, Promise<unknown>>();
  /** Folders of plugins that were removed: their leftover code's errors are still theirs (claim). */
  #gone = new Set<string>();
  #version = 0;
  #started = false;
  #disposed = false;
  #changedSoon = false;
  #typesSoon = false;
  /** Reload linked plugins when their files change. */
  watchLinked: boolean;

  /** `roots` is read at start (the core's options aren't there yet when the host is made). */
  constructor(core: CoreContext, roots: () => PluginRoots, o: { watchLinked?: boolean } = {}) {
    this.#core = core;
    this.#roots = roots;
    this.watchLinked = o.watchLinked ?? false;
  }

  /** Tests and tools: look elsewhere (before start). */
  configure(roots: Partial<PluginRoots>): void {
    if (this.#started) throw new Error("configure the plugin host before it starts");
    this.#overrides = { ...this.#overrides, ...roots };
  }

  get roots(): PluginRoots {
    return { ...this.#roots(), ...this.#overrides };
  }

  /** Safe mode: the plugins.enabled setting is off or CMD_NO_PLUGINS=1; only built-in plugins run. */
  get safeMode(): boolean {
    return !this.#core.settings.settings["plugins.enabled"] || process.env[PLUGINS_ENV.off] === "1";
  }

  /**
   * Find every plugin, apply what each contributes and start activating it (a startup job:
   * the core answers meanwhile; activations aren't waited for). Set the blocklist before.
   */
  async start(): Promise<void> {
    if (this.#started || this.#disposed) return;
    this.#started = true;
    const { state } = this.roots;
    this.#prefs = new PluginPrefs(state);
    this.#storage = new PluginStorage(state);
    this.#secrets = pluginSecrets(state);
    const core = this.#core;
    this.#undo.push(
      claimCrashes((err) => this.claim(err)),
      core.windowTypes.onChange(() => this.#typesChanged()),
    );
    let ready = false;
    this.#undo.push(core.settings.bind(["plugins.enabled"], () => ready && void this.#syncAll()));
    ready = true;
    await this.#rescan();
  }

  /** Activations under way now, settled (or ACTIVATE_WAIT_MS passed): what tests and tools wait for after start. */
  settled(): Promise<void> {
    return settle([...this.#recs.values()].flatMap((r) => (r.run ? [r.run.done] : [])), ACTIVATE_WAIT_MS);
  }

  /**
   * Read the plugin folders again: plugins that are new load, gone ones stop, ones whose
   * package.json changed load again. What installing or removing a folder calls.
   */
  async rescan(): Promise<void> {
    await settle(await this.#rescan(), ACTIVATE_WAIT_MS);
  }

  /** rescan, each plugin's change in its queue; the activations it started. */
  async #rescan(): Promise<Promise<void>[]> {
    if (!this.#started || this.#disposed) return [];
    const found = discover(this.roots, this.#prefs.links());
    const ids = new Set([...this.#recs.keys(), ...found.keys()]);
    const runs = await Promise.all(
      [...ids].map((id) =>
        this.#serial(id, async () => {
          if (this.#disposed) return null;
          const f = found.get(id);
          const had = this.#recs.get(id);
          if (had && f && had.found.dir === f.dir && had.found.raw === f.raw) return null;
          if (had) await this.#stop(had);
          if (had && had.found.dir !== f?.dir) {
            this.#unwatch(id);
            this.#gone.add(had.found.dir);
          }
          if (!f) {
            this.#recs.delete(id);
            return null;
          }
          const rec: Rec = { id, found: f, state: "disabled", run: null, version: 0 };
          this.#recs.set(id, rec);
          this.#gone.delete(f.dir);
          this.#load(rec);
          this.#watch(rec);
          return rec.run;
        }),
      ),
    );
    this.#changed();
    return runs.flatMap((r) => (r ? [r.done] : []));
  }

  list(): PluginInfo[] {
    return [...this.#recs.values()].map((r) => this.#info(r)).sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  }

  info(id: string): PluginInfo {
    return this.#info(this.#must(id));
  }

  /** Turn a plugin on or off (kept per instance). */
  async setEnabled(id: string, on: boolean): Promise<PluginInfo> {
    this.#must(id);
    const run = await this.#serial(id, async () => {
      const rec = this.#must(id);
      this.#prefs.setEnabled(id, on);
      if (!on) await this.#stop(rec);
      else if (!rec.run) {
        rec.error = undefined;
        this.#load(rec);
      }
      this.#gateState(rec);
      this.#changed();
      return rec.run;
    });
    if (run) await settle([run.done], ACTIVATE_WAIT_MS);
    return this.info(id);
  }

  /** Stop a plugin and load it again from its folder: fresh package.json, fresh code. */
  async reload(id: string): Promise<PluginInfo> {
    this.#must(id);
    const r = await this.#serial(id, async () => {
      const rec = this.#must(id);
      await this.#stop(rec);
      const f = readPlugin(rec.found.dir, rec.found.source);
      // It is another plugin now: as if it had been removed and that one added (rescan, below).
      if (f.id !== id) return { other: f.id, run: null };
      rec.found = f;
      rec.error = undefined;
      this.#load(rec);
      this.#changed();
      return { other: undefined, run: rec.run };
    });
    if (r.other !== undefined) {
      await this.rescan();
      return this.info(r.other);
    }
    if (r.run) await settle([r.run.done], ACTIVATE_WAIT_MS);
    return this.info(id);
  }

  /** Load a plugin from a folder you develop in (kept per instance); it reloads when its files change. */
  async link(dir: string): Promise<PluginInfo> {
    const abs = path.resolve(dir);
    const f = readPlugin(abs, "linked");
    if (!f.manifest) throw RpcError.of("invalidParams", `${abs} isn't a plugin: ${f.errors.join("; ")}`);
    for (const d of this.#prefs.links()) if (d !== abs && readPlugin(d, "linked").id === f.id) this.#prefs.unlink(d);
    this.#prefs.link(abs);
    await this.rescan();
    return this.info(f.id);
  }

  /** Stop loading a linked plugin; an installed or built-in one of the same id takes over. */
  async unlink(id: string): Promise<void> {
    const rec = this.#must(id);
    if (rec.found.source !== "linked") throw RpcError.of("invalidParams", `${id} isn't linked (it's ${rec.found.source})`);
    this.#prefs.unlink(rec.found.dir);
    await this.rescan();
  }

  /** Call a method a plugin's core half handles (rpc.handle). */
  async call(id: string, method: string, params: unknown, caller: Caller): Promise<unknown> {
    const rec = this.#must(id);
    const run = this.#running(rec);
    await settle([run.done], ACTIVATE_WAIT_MS);
    const h = run.rt.handlers.get(method);
    if (!h) throw RpcError.of("notFound", `${this.#title(rec)} has no method "${method}"`);
    return (await this.#answer(rec, `rpc ${method}`, () => h((params ?? null) as never, caller))) ?? null;
  }

  /** Run a plugin's command by its app id ("plugin:jan.pomodoro.start"). */
  async command(id: string, args: unknown[] = []): Promise<unknown> {
    const p = parsePluginCommandId(id);
    if (!p) throw RpcError.of("invalidParams", `${id} isn't a plugin command (plugin:<id>.<name>)`);
    const rec = this.#must(p.plugin);
    const declared = rec.found.manifest?.contributes.commands.find((c) => c.name === p.name);
    if (!declared) throw RpcError.of("notFound", `${this.#title(rec)} has no command "${p.name}"`);
    const run = this.#running(rec);
    await settle([run.done], ACTIVATE_WAIT_MS);
    const h = run.rt.commands.get(p.name);
    if (!h) throw RpcError.of("unavailable", `${declared.title} isn't ready in ${this.#title(rec)}`);
    return (await this.#answer(rec, `command ${p.name}`, () => h(...(args as never[])))) ?? null;
  }

  /** The community index's blocklist (the store tells the host when it reads the index): blocked plugins stop. */
  async setBlocked(blocked: RegistryBlock[]): Promise<void> {
    this.#blocked = blocked;
    await this.#syncAll();
  }

  /** Newer versions in the community index, by plugin id (the store, when it reads the index). */
  setUpdates(updates: Record<string, string>): void {
    this.#updates = new Map(Object.entries(updates));
    this.#changed();
  }

  /**
   * Whether an uncaught error came from a plugin's code (a frame of its stack is in a plugin's
   * folder): if so, a running plugin stops, and the core carries on. Code a stopped or removed
   * plugin left behind (a timer it didn't clear) is the plugin's too: logged, never the core's end.
   */
  claim(err: unknown): boolean {
    for (const rec of this.#recs.values()) {
      if (!thrownFrom(err, rec.found.dir)) continue;
      if (rec.run) this.#fail(rec, rec.run, err, "its code");
      else logger(`plugin:${rec.id}`).warn("code left running after it stopped threw", err);
      return true;
    }
    for (const dir of this.#gone) {
      if (!thrownFrom(err, dir)) continue;
      log.warn(`code left running by a removed plugin (${dir}) threw`, err);
      return true;
    }
    return false;
  }

  /** The core is closing: every plugin deactivates (not waited for). */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const rec of this.#recs.values()) void this.#stop(rec);
    for (const id of [...this.#watchers.keys()]) this.#unwatch(id);
    this.#hub?.dispose();
    for (const u of this.#undo) u();
    this.#undo = [];
  }

  // ── loading and stopping ───────────────────────────────

  /** Why a plugin doesn't run (its state and error), or null when it should. */
  #gate(rec: Rec): { state: PluginState; error?: string } | null {
    const { manifest: m, errors, source } = rec.found;
    if (!m) return { state: "failed", error: `Its package.json has problems: ${errors.join("; ")}` };
    if (!satisfiesApi(m.api, API_VERSION)) return { state: "incompatible", error: `Needs plugin API ${m.api}; this cmd has ${API_VERSION}` };
    // The index's blocklist is for plugins from outside cmd; a built-in one ships with the app.
    const block = source === "builtin" ? null : blockedBy({ blocked: this.#blocked }, m.id, m.version);
    if (block) return { state: "blocked", error: block.reason };
    if (!this.#prefs.enabled(m.id)) return { state: "disabled" };
    if (this.safeMode && source !== "builtin") return { state: "disabled", error: "Plugins are off (Settings → Plugins)" };
    return null;
  }

  /** A stopped plugin's state from its gate (a failed one stays failed). */
  #gateState(rec: Rec): void {
    if (rec.run) return;
    const g = this.#gate(rec);
    if (g) (rec.state = g.state), (rec.error = g.error);
  }

  /** Start a plugin that should run: contributions now, its core half's activate after. */
  #load(rec: Rec): void {
    const g = this.#gate(rec);
    if (g) {
      rec.state = g.state;
      rec.error = g.error;
      return;
    }
    const m = rec.found.manifest!;
    rec.version = ++this.#version;
    const scope = new Scope(rec.id);
    const rt: PluginRuntime = {
      manifest: m,
      dir: rec.found.dir,
      scope,
      commands: new Map(),
      handlers: new Map(),
      providers: new Map(),
      kinds: new Map(m.contributes.windows.map((w) => [w.name, kindOr(m, w, rec.found.source)])),
      guard: (what, fn) => this.#guard(rec, run, what, fn),
      execute: (id, args) => this.command(id, args),
    };
    const run: Run = { scope, rt, plugin: null, ctx: null, done: Promise.resolve() };
    rec.run = run;
    rec.state = "active";
    rec.error = undefined;
    try {
      contribute(this.#core, m, rec.found.source, scope, rt.providers, (what, fn) => this.#answerSync(rec, what, fn));
    } catch (err) {
      this.#fail(rec, run, err, "its package.json");
      return;
    }
    if (m.main) run.done = this.#activate(rec, run, m.main);
  }

  async #activate(rec: Rec, run: Run, main: string): Promise<void> {
    try {
      const mod = await importPlugin(path.join(rec.found.dir, main), rec.found.dir, rec.version);
      if (run.scope.closed) return;
      const plugin = (mod.default ?? mod) as Plugin;
      if (typeof plugin?.activate !== "function") throw new Error(`${main} doesn't export a plugin: export default definePlugin({ activate(cmd) { … } })`);
      run.plugin = plugin;
      run.ctx = createPluginContext(run.rt, this.#deps(), logger(`plugin:${rec.id}`));
      const done = this.#core.scheduler.mark(`plugin: ${rec.id}`);
      let r: unknown;
      try {
        r = plugin.activate(run.ctx);
      } finally {
        done();
      }
      await r;
      if (!run.scope.closed) log.info(`${rec.id} ${rec.found.manifest!.version} activated`);
    } catch (err) {
      this.#fail(rec, run, err, "activate");
    }
  }

  /** Stop a plugin: its subscriptions, then its deactivate, then everything else it registered. */
  async #stop(rec: Rec): Promise<void> {
    const run = rec.run;
    if (!run) return;
    rec.run = null;
    if (rec.state === "active") rec.state = "disabled";
    const plog = logger(`plugin:${rec.id}`);
    for (const d of [...(run.ctx?.subscriptions ?? [])].reverse()) {
      try {
        d?.dispose();
      } catch (err) {
        plog.warn("a subscription threw when disposed", err);
      }
    }
    let pending: unknown;
    if (run.plugin?.deactivate) {
      const done = this.#core.scheduler.mark(`plugin: ${rec.id}`);
      try {
        pending = run.plugin.deactivate();
      } catch (err) {
        plog.warn("deactivate threw", err);
      } finally {
        done();
      }
    }
    // At once, so the plugin's next load (a reload) can register the same names.
    run.scope.dispose();
    if (pending instanceof Promise) await settle([pending.catch((err: unknown) => plog.warn("deactivate failed", err))], DEACTIVATE_WAIT_MS);
  }

  /** Plugin code failed where nobody waits on it: the plugin stops and says why. */
  #fail(rec: Rec, run: Run, err: unknown, what: string): void {
    if (rec.run !== run) return; // stopped already (a late error from an old run)
    logger(`plugin:${rec.id}`).error(`${what} failed; the plugin is stopped`, err);
    void this.#stop(rec);
    rec.state = "failed";
    rec.error = what === "activate" ? `Couldn't start: ${message(err)}` : `Stopped after an error in ${what}: ${message(err)}`;
    this.#changed();
  }

  /** Plugin code nobody waits on (a listener): a throw or a rejection fails the plugin. */
  #guard(rec: Rec, run: Run, what: string, fn: () => unknown): void {
    if (run.scope.closed) return;
    const done = this.#core.scheduler.mark(`plugin: ${rec.id}`);
    try {
      const r = fn();
      if (r instanceof Promise) r.catch((err: unknown) => this.#fail(rec, run, err, what));
    } catch (err) {
      this.#fail(rec, run, err, what);
    } finally {
      done();
    }
  }

  /** Plugin code a caller waits on (a window type's create): its throw is the caller's error. */
  #answerSync<T>(rec: Rec, what: string, fn: () => T): T {
    const done = this.#core.scheduler.mark(`plugin: ${rec.id}`);
    try {
      return fn();
    } catch (err) {
      logger(`plugin:${rec.id}`).warn(`${what} threw`, err);
      throw asError(err);
    } finally {
      done();
    }
  }

  /** As #answerSync, for a handler that may return a promise. */
  async #answer(rec: Rec, what: string, fn: () => unknown): Promise<unknown> {
    const r = this.#answerSync(rec, what, fn);
    try {
      return await r;
    } catch (err) {
      logger(`plugin:${rec.id}`).warn(`${what} failed`, err);
      throw asError(err);
    }
  }

  /** Bring every plugin in line with its gate (safe mode switched, the blocklist changed). */
  async #syncAll(): Promise<void> {
    const runs = await Promise.all(
      [...this.#recs.keys()].map((id) =>
        this.#serial(id, async () => {
          const rec = this.#recs.get(id);
          if (!rec || this.#disposed) return null;
          const g = this.#gate(rec);
          if (g && rec.run) await this.#stop(rec);
          if (!g && !rec.run && rec.state !== "failed") this.#load(rec);
          this.#gateState(rec);
          return rec.run;
        }),
      ),
    );
    this.#changed();
    await settle(runs.flatMap((r) => (r ? [r.done] : [])), ACTIVATE_WAIT_MS);
  }

  /** Run `job` in plugin `id`'s queue: after every change to it asked for before. */
  #serial<T>(id: string, job: () => Promise<T>): Promise<T> {
    const next = (this.#queues.get(id) ?? Promise.resolve()).then(job, job);
    const tail = next.catch(() => {});
    this.#queues.set(id, tail);
    void tail.then(() => this.#queues.get(id) === tail && this.#queues.delete(id));
    return next;
  }

  #deps() {
    this.#hub ??= new EventHub(this.#core);
    return { core: this.#core, hub: this.#hub, storage: this.#storage, secrets: this.#secrets };
  }

  // ── linked plugins' files ──────────────────────────────

  #watch(rec: Rec): void {
    if (!this.watchLinked || rec.found.source !== "linked" || this.#watchers.has(rec.id)) return;
    const id = rec.id;
    let timer: NodeJS.Timeout | undefined;
    try {
      const w = fs.watch(rec.found.dir, { recursive: true, persistent: false }, (_e, name) => {
        if (name && /(^|\/)(node_modules|\.git)(\/|$)/.test(String(name))) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (!this.#recs.has(id)) return;
          log.info(`${id}: files changed, reloading`);
          this.reload(id).catch((err: unknown) => log.warn(`${id}: reload failed`, err));
        }, RELOAD_DEBOUNCE_MS);
      });
      w.on("error", (err) => (log.warn(`${id}: stopped watching its folder`, err), this.#unwatch(id)));
      this.#watchers.set(id, { close: () => (clearTimeout(timer), w.close()) });
    } catch (err) {
      log.warn(`${id}: can't watch its folder, reload it with cmd plugin reload`, err);
    }
  }

  #unwatch(id: string): void {
    this.#watchers.get(id)?.close();
    this.#watchers.delete(id);
  }

  // ── what clients hear ──────────────────────────────────

  #changed(): void {
    if (this.#changedSoon || this.#disposed) return;
    this.#changedSoon = true;
    queueMicrotask(() => {
      this.#changedSoon = false;
      if (!this.#disposed) this.#core.broadcast({ type: "plugins.changed", plugins: this.list() });
    });
  }

  #typesChanged(): void {
    if (this.#typesSoon || this.#disposed) return;
    this.#typesSoon = true;
    queueMicrotask(() => {
      this.#typesSoon = false;
      if (this.#disposed) return;
      this.#core.broadcast({ type: "window.typesChanged", types: this.#core.windowTypes.info() });
      this.#core.library.changed();
    });
  }

  // ── helpers ────────────────────────────────────────────

  #must(id: string): Rec {
    const rec = this.#recs.get(id);
    if (!rec) throw RpcError.of("notFound", `No plugin ${id}`);
    return rec;
  }

  #running(rec: Rec): Run {
    if (rec.run) return rec.run;
    const title = this.#title(rec);
    throw RpcError.of("unavailable", rec.state === "disabled" ? `${title} is off` : `${title} isn't running: ${rec.error ?? rec.state}`);
  }

  #title(rec: Rec): string {
    return rec.found.manifest?.title ?? rec.id;
  }

  #info(rec: Rec): PluginInfo {
    const { manifest: m, dir, source } = rec.found;
    const id = rec.id;
    const update = this.#updates.get(id);
    const v = `?v=${rec.version}`;
    return {
      id,
      title: m?.title ?? path.basename(dir),
      version: m?.version ?? "0.0.0",
      ...(m?.description ? { description: m.description } : {}),
      icon: resolveIcon(id, m?.icon ?? { type: "generated" }),
      source,
      path: dir,
      enabled: this.#prefs.enabled(id),
      state: rec.state,
      ...(rec.error ? { error: rec.error } : {}),
      api: m?.api ?? "",
      permissions: m?.permissions ?? [],
      contributes: m ? { ...m.contributes, windows: m.contributes.windows.map((w) => ({ ...w, icon: resolveIcon(id, w.icon), kind: kindOr(m, w, source) })) } : EMPTY,
      ...(m?.view ? { view: { url: pluginUrl(id, m.view) + v, ...(m.styles ? { styles: pluginUrl(id, m.styles) + v } : {}) } } : {}),
      ...(update && update !== m?.version ? { update: { version: update } } : {}),
    };
  }
}
