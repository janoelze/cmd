// Settings file: load, validate, watch for edits, write changes.
// The file is the source of truth, so hand edits and `cmd settings set` agree.
// Core consumers that cache something derived from settings bind() to its keys.
// A file that doesn't parse (mid hand edit) keeps the last good values and is
// never written over; writes change one key in the text, so comments survive.
// Plugins' settings (plugins.<id>.<key>) join while their plugin is on (contribute):
// checked against their definitions, in the snapshot with cmd's own, set and reset alike.

import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { logger } from "@cmd/protocol/node";
import {
  currentKey,
  editJsonc,
  isSettingKey,
  RENAMED_SETTINGS,
  parseJsoncObject,
  resolveSettings,
  SETTINGS_TEMPLATE,
  validateDef,
  validateSetting,
  type Def,
  type SettingKey,
  type Settings,
  type SettingsSnapshot,
} from "@cmd/protocol";
import type { CoreContext } from "./context.ts";

const log = logger("settings");

export class SettingsService extends EventEmitter<{ updated: [SettingsSnapshot] }> {
  readonly path: string;
  #snapshot: SettingsSnapshot;
  /** The file's settings as last read when it parsed. */
  #raw: Record<string, unknown> = {};
  #watcher: fs.FSWatcher | null = null;
  /** Settings plugins contribute, by full key (plugins.<id>.<key>). */
  #contributed = new Map<string, Def>();
  #debounce: NodeJS.Timeout | undefined;

  /** file = null keeps settings in memory only (tests). */
  constructor(file: string | null) {
    super();
    // Every core consumer binds here (a dozen and growing): warn at a leak, not at the eleventh.
    this.setMaxListeners(50);
    this.path = file ?? "";
    this.#snapshot = this.#load();
  }

  get settings(): Settings {
    return this.#snapshot.settings;
  }

  snapshot(): SettingsSnapshot {
    return this.#snapshot;
  }

  /** Run fn now and again whenever one of keys (cmd's, or a contributed plugins.<id>.<key>) changes value. Returns an unsubscribe. */
  bind(keys: readonly (SettingKey | `plugins.${string}`)[], fn: (settings: Settings) => void): () => void {
    let prev = this.settings;
    const onUpdated = ({ settings }: SettingsSnapshot) => {
      const changed = keys.some((k) => (settings as Record<string, unknown>)[k] !== (prev as Record<string, unknown>)[k]);
      prev = settings;
      if (changed) fn(settings);
    };
    this.on("updated", onUpdated);
    fn(prev);
    return () => void this.off("updated", onUpdated);
  }

  /**
   * A plugin's settings join (full keys, plugins.<id>.<key>): their values (the file's when valid,
   * else the default) are in the snapshot from now on, and set/reset take them. Returns the
   * function that takes them out again.
   */
  contribute(defs: Readonly<Record<string, Def>>): () => void {
    for (const [k, d] of Object.entries(defs)) this.#contributed.set(k, d);
    this.#refresh();
    return () => {
      for (const [k, d] of Object.entries(defs)) if (this.#contributed.get(k) === d) this.#contributed.delete(k);
      this.#refresh();
    };
  }

  /** A contributed setting's definition. */
  contributed(key: string): Def | undefined {
    return this.#contributed.get(key);
  }

  #refresh(): void {
    const next = this.#withContributed(this.#fromRaw(this.#raw, this.path));
    if (JSON.stringify(next) === JSON.stringify(this.#snapshot)) return;
    this.#snapshot = next;
    this.emit("updated", next);
  }

  /** The snapshot with every contributed key's value, and the file's problems with them. */
  #withContributed(s: SettingsSnapshot): SettingsSnapshot {
    if (!this.#contributed.size) return s;
    const settings = { ...s.settings } as Record<string, unknown>;
    const errors = [...s.errors];
    const overrides = [...s.overrides] as string[];
    for (const [k, d] of this.#contributed) {
      settings[k] = d.default;
      if (!Object.hasOwn(this.#raw, k)) continue;
      const r = validateDef(k, d, this.#raw[k]);
      if ("error" in r) errors.push(r.error);
      else (settings[k] = r.value), overrides.push(k);
    }
    return { ...s, settings: settings as Settings, errors, overrides: overrides as SettingKey[] };
  }

  /** Watch the directory, not the file: editors often replace the file on save. */
  watch(): void {
    if (!this.path || this.#watcher) return;
    fs.mkdirSync(path.dirname(this.path), { recursive: true });
    this.#watcher = fs.watch(path.dirname(this.path), (_e, name) => {
      if (name && name !== path.basename(this.path)) return;
      clearTimeout(this.#debounce);
      this.#debounce = setTimeout(() => this.reload(), 100);
    });
    this.#watcher.unref();
    // A watch can fail later (EMFILE); unhandled, that ends the core. The poll below carries on.
    this.#watcher.on("error", (err) => {
      log.warn("settings watch failed; polling only", err);
      this.#watcher?.close();
      this.#watcher = null;
    });
    // FSEvents can miss changes (e.g. right after the watch starts); poll as a backstop.
    fs.watchFile(this.path, { interval: 1000, persistent: false }, () => this.reload());
    // The poll's baseline stat is async: a write that lands before it is never seen as a change.
    setTimeout(() => this.reload(), 1000).unref();
  }

  reload(): void {
    const next = this.#load();
    if (JSON.stringify(next) === JSON.stringify(this.#snapshot)) return;
    this.#snapshot = next;
    this.emit("updated", next);
  }

  /** Old key names are accepted, and writing a key drops its old names from the file. */
  set(key: string, value: unknown): SettingsSnapshot {
    const def = this.#contributed.get(key);
    if (def) {
      const r = validateDef(key, def, value);
      if ("error" in r) throw new Error(r.error);
      return this.#write(key, r.value);
    }
    key = currentKey(key);
    const r = validateSetting(key, value);
    if ("error" in r) throw new Error(r.error);
    return this.#write(key, r.value);
  }

  /** Back to the default; also removes a key cmd doesn't know from the file. */
  reset(key: string): SettingsSnapshot {
    if (this.#contributed.has(key)) return this.#write(key, undefined);
    if (!isSettingKey(currentKey(key)) && Object.hasOwn(this.#raw, key)) return this.#write(key, undefined);
    key = currentKey(key);
    if (!isSettingKey(key)) throw new Error(`unknown setting "${key}"`);
    return this.#write(key, undefined);
  }

  close(): void {
    this.#watcher?.close();
    if (this.path) fs.unwatchFile(this.path);
    clearTimeout(this.#debounce);
  }

  #load(): SettingsSnapshot {
    let errors: string[] = [];
    if (this.path) {
      try {
        this.#raw = parseJsoncObject(fs.readFileSync(this.path, "utf8"));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") this.#raw = {};
        else errors.push(`${this.#name}: ${(err as Error).message}. Settings stay as they were until it's fixed.`);
      }
    }
    const s = this.#withContributed(this.#fromRaw(this.#raw, this.path));
    errors = [...errors, ...s.errors];
    for (const e of errors) log.warn(e);
    if (s.unknown?.length) log.warn(`${this.#name}: settings cmd doesn't know, ignored`, s.unknown);
    return { ...s, errors };
  }

  get #name(): string {
    return path.basename(this.path);
  }

  /** Set key (undefined: remove it) and drop its old names. Edits the file as it is now, not as last loaded. */
  #write(key: string, value: unknown): SettingsSnapshot {
    if (!this.path) {
      const raw = Object.fromEntries(Object.entries(this.#raw).filter(([k]) => k !== key && RENAMED_SETTINGS[k] !== key));
      if (value !== undefined) raw[key] = value;
      this.#raw = raw;
      this.#snapshot = this.#withContributed(this.#fromRaw(raw, ""));
      this.emit("updated", this.#snapshot);
      return this.#snapshot;
    }
    let text = "";
    try {
      text = fs.readFileSync(this.path, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw new Error(`Couldn't read ${this.#name}: ${(err as Error).message}`);
    }
    let raw: Record<string, unknown>;
    try {
      raw = parseJsoncObject(text);
    } catch (err) {
      this.reload(); // the snapshot says so too
      throw new Error(`${this.#name}: ${(err as Error).message}. Fix it first.`);
    }
    const changes: Record<string, unknown> = Object.fromEntries(Object.keys(raw).filter((k) => RENAMED_SETTINGS[k] === key).map((k) => [k, undefined]));
    changes[key] = value;
    fs.mkdirSync(path.dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    fs.writeFileSync(tmp, editJsonc(text, changes, SETTINGS_TEMPLATE));
    fs.renameSync(tmp, this.path);
    this.#snapshot = this.#load();
    this.emit("updated", this.#snapshot);
    return this.#snapshot;
  }

  #fromRaw(raw: Record<string, unknown>, file: string): SettingsSnapshot {
    const r = resolveSettings(raw);
    return { settings: r.settings, overrides: overridesOf(raw), errors: r.errors, unknown: r.unknown, path: file };
  }
}

function overridesOf(raw: Record<string, unknown>): SettingKey[] {
  return [...new Set(Object.keys(raw).map(currentKey))].filter(isSettingKey);
}

/** The settings (`core.settings`): every change goes to clients (settings.updated). */
export function createSettings(core: Pick<CoreContext, "broadcast">, file: string | null): SettingsService {
  const settings = new SettingsService(file);
  settings.on("updated", (snapshot) => core.broadcast({ type: "settings.updated", snapshot }));
  return settings;
}
