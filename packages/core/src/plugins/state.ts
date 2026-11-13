// What an instance keeps about plugins, under $CMD_HOME/plugins (in memory without a
// state dir: tests): which ones you turned off and which folders you linked
// (plugins.json), each plugin's key-value storage (storage/<id>.json) and its secrets
// (secrets.json, mode 0600, like widget secrets). Installed plugins themselves are
// shared by instances (~/.cmd/plugins); these choices are not.

import fs from "node:fs";
import path from "node:path";
import { logger } from "@cmd/protocol/node";
import { WidgetSecrets } from "../widgets/secrets.ts";

const log = logger("plugins");

function readJson(file: string | null): unknown {
  if (!file) return undefined;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") log.warn(`couldn't read ${file}`, err);
    return undefined;
  }
}

function writeJson(file: string | null, value: unknown): void {
  if (!file) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
  fs.renameSync(tmp, file);
}

/** Turned-off plugins and linked folders. */
export class PluginPrefs {
  #file: string | null;
  #disabled: Set<string>;
  #links: string[];

  constructor(dir: string | null) {
    this.#file = dir ? path.join(dir, "plugins.json") : null;
    const v = readJson(this.#file) as { disabled?: unknown; links?: unknown } | undefined;
    this.#disabled = new Set(Array.isArray(v?.disabled) ? v.disabled.filter((x): x is string => typeof x === "string") : []);
    this.#links = Array.isArray(v?.links) ? v.links.filter((x): x is string => typeof x === "string") : [];
  }

  enabled(id: string): boolean {
    return !this.#disabled.has(id);
  }

  setEnabled(id: string, on: boolean): void {
    if (on === this.enabled(id)) return;
    if (on) this.#disabled.delete(id);
    else this.#disabled.add(id);
    this.#save();
  }

  links(): string[] {
    return [...this.#links];
  }

  link(dir: string): void {
    if (this.#links.includes(dir)) return;
    this.#links.push(dir);
    this.#save();
  }

  unlink(dir: string): void {
    this.#links = this.#links.filter((d) => d !== dir);
    this.#save();
  }

  #save(): void {
    writeJson(this.#file, { disabled: [...this.#disabled].sort(), links: this.#links });
  }
}

type Values = Record<string, unknown>;

/** Each plugin's key-value storage: JSON values, a file per plugin, read when first used. */
export class PluginStorage {
  #dir: string | null;
  #cache = new Map<string, Values>();

  constructor(dir: string | null) {
    this.#dir = dir ? path.join(dir, "storage") : null;
  }

  #file(id: string): string | null {
    return this.#dir ? path.join(this.#dir, `${id}.json`) : null;
  }

  #values(id: string): Values {
    let v = this.#cache.get(id);
    if (!v) {
      const raw = readJson(this.#file(id));
      v = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Values) : {};
      this.#cache.set(id, v);
    }
    return v;
  }

  get(id: string, key: string): unknown {
    const v = this.#values(id);
    return Object.hasOwn(v, key) ? structuredClone(v[key]) : undefined;
  }

  set(id: string, key: string, value: unknown): void {
    // Through JSON: what comes back is what a restart would read.
    const json = JSON.stringify(value);
    if (json === undefined) throw new Error(`storage.set: ${key}: the value must be JSON`);
    this.#values(id)[key] = JSON.parse(json) as unknown;
    writeJson(this.#file(id), this.#values(id));
  }

  delete(id: string, key: string): void {
    const v = this.#values(id);
    if (!Object.hasOwn(v, key)) return;
    delete v[key];
    writeJson(this.#file(id), v);
  }

  keys(id: string): string[] {
    return Object.keys(this.#values(id));
  }
}

/** Plugins' secrets, by plugin id (WidgetSecrets' file format and mode). */
export const pluginSecrets = (dir: string | null) => new WidgetSecrets(dir ? path.join(dir, "secrets.json") : null);
