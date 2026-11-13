// The plugin store: installing plugins into the plugins home (~/.cmd/plugins/<id>/), from the
// community index by id, from a .tgz or a folder on this Mac, or from a .tgz URL; updating and
// uninstalling them. A pure module over the registry (registry.ts) and the archive reader
// (archive.ts): the plugins feature makes one with createPluginStore and hands it `onChanged`,
// its rescan, so nothing here knows the host.
//
// An install: download (size cap) → sha256 checked against the index (or the one given) → unpacked
// into a staging folder beside the plugins (no links, no paths outside it, size and file caps) →
// the manifest parsed, its id, version, permissions and what it adds must be the index's, its API
// range this cmd's, every file it names there → moved
// into place in one rename (an update keeps the old folder until the new one is there) →
// onChanged(). Never runs a script and never installs dependencies: assets are prebuilt.

import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { API_VERSION } from "@cmd/api";
import { isBuiltinId, parsePluginManifest, PLUGIN_ID, satisfiesApi, type PluginManifest, type PluginPermission, type RegistryEntry, type RegistryList } from "@cmd/protocol";
import { logger } from "@cmd/protocol/node";
import { ArchiveError, LIMITS, pluginRoot, referencedFiles, sha256, shippedFiles, unpackTgz, type ArchiveLimits } from "./archive.ts";
import { createRegistry, DownloadError, fetchBytes, newer, type Fetch, type Registry } from "./registry.ts";

const log = logger("plugins");

/** What to install: an index entry by id, a .tgz or folder on this Mac, or a .tgz URL (its sha256 checked when given). */
export type InstallSpec = { id: string } | { path: string } | { url: string; sha256?: string };

/** An installed plugin, as it is on disk now. */
export interface Installed {
  id: string;
  version: string;
  /** <pluginsHome>/<id> */
  path: string;
  manifest: PluginManifest;
}

/** Why the store refused or failed; `message` is for people (the Library and the CLI show it as is). */
export class PluginStoreError extends Error {
  code: "not-found" | "blocked" | "mismatch" | "incompatible" | "invalid" | "unsafe" | "too-large" | "unreachable" | "up-to-date";
  constructor(code: PluginStoreError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

export interface PluginStoreOptions {
  /** Where installed plugins live (~/.cmd/plugins, CMD_PLUGINS_HOME). */
  pluginsHome: string;
  /** The instance's state folder ($CMD_HOME): the index's copy goes in <stateDir>/plugins. */
  stateDir: string;
  /** The index's URL now (the plugins.registry setting). */
  indexUrl: () => string;
  /** After a plugin was installed, updated or removed: the host's rescan. Awaited; its failure is logged, not the install's. */
  onChanged?: () => Promise<void> | void;
  /** The API version this cmd speaks (tests); default @cmd/api's. */
  apiVersion?: string;
  fetch?: Fetch;
  now?: () => number;
  limits?: Partial<ArchiveLimits>;
}

export interface PluginStore {
  registry: Registry;
  /** plugins.registry: the index, read again when asked or at most daily. */
  list(o?: { refresh?: boolean }): Promise<RegistryList>;
  install(spec: InstallSpec): Promise<Installed>;
  /** Install the index's newer version of an installed plugin. */
  update(id: string): Promise<Installed>;
  /** Delete an installed plugin's folder (not a built-in or linked one: those aren't in the plugins home). */
  uninstall(id: string): Promise<void>;
  /** The plugins in the plugins home (folders with a package.json; a broken one is left out). */
  installed(): Installed[];
  /** Newer versions in the index of these plugins (for PluginInfo.update), from the copy in hand. */
  updatesFor(installed: Installed[]): Record<string, { version: string; permissions: PluginPermission[] }>;
}

const isTgz = (p: string) => /\.(tgz|tar\.gz)$/i.test(p);

/** A plugin's manifest from its folder, or a PluginStoreError that names every problem. */
export function readManifest(dir: string): PluginManifest {
  let json: unknown;
  try {
    json = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  } catch {
    throw new PluginStoreError("invalid", "This plugin's package.json is missing or isn't valid JSON.");
  }
  const r = parsePluginManifest(json);
  if (!r.ok) throw new PluginStoreError("invalid", `This plugin's package.json has problems: ${r.errors.slice(0, 3).join("; ")}${r.errors.length > 3 ? ` (and ${r.errors.length - 3} more)` : ""}.`);
  return r.value;
}

/** What a manifest asks for and adds, as an index entry says it (to compare the two). */
const promises = (m: { permissions: readonly string[]; contributes: { windows: readonly { title: string; role: string }[]; commands: readonly { title: string }[] | readonly string[]; settings: readonly { title: string }[] | readonly string[]; themes: readonly { title: string }[] | readonly string[] } }) => {
  const titles = (l: readonly ({ title: string } | string)[]) => l.map((x) => (typeof x === "string" ? x : x.title)).sort();
  const c = m.contributes;
  return JSON.stringify([[...m.permissions].sort(), c.windows.map((w) => `${w.role}:${w.title}`).sort(), titles(c.commands), titles(c.settings), titles(c.themes)]);
};

/** Staging and replaced folders an interrupted install left, an hour old (another instance may be installing now). */
function sweep(home: string) {
  try {
    for (const n of fs.readdirSync(home)) {
      if (!/^\.(staging|old)-/.test(n)) continue;
      const p = path.join(home, n);
      if (Date.now() - fs.statSync(p).mtimeMs > 60 * 60 * 1000) fs.rmSync(p, { recursive: true, force: true });
    }
  } catch {
    // No plugins home yet.
  }
}

export function createPluginStore(o: PluginStoreOptions): PluginStore {
  const api = o.apiVersion ?? API_VERSION;
  const limits: ArchiveLimits = { ...LIMITS, ...o.limits };
  const registry = createRegistry({ stateDir: o.stateDir, indexUrl: o.indexUrl, fetch: o.fetch, now: o.now });
  sweep(o.pluginsHome);
  // One change at a time: two installs of one id must not race on its folder.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };

  const changed = async () => {
    try {
      await o.onChanged?.();
    } catch (e) {
      log.error("rescan after a plugin change failed", e);
    }
  };

  /** A staging folder in the plugins home, so the final move is a rename on one disk. */
  const staging = (prefix: string) => {
    fs.mkdirSync(o.pluginsHome, { recursive: true });
    return fs.mkdtempSync(path.join(o.pluginsHome, `.${prefix}-`));
  };

  /** Move a checked plugin folder to <home>/<id>; an existing one stays until the new one is in place. */
  const place = (dir: string, id: string): string => {
    const target = path.join(o.pluginsHome, id);
    const old = fs.existsSync(target) ? path.join(o.pluginsHome, `.old-${id}-${randomBytes(4).toString("hex")}`) : null;
    if (old) fs.renameSync(target, old);
    try {
      fs.renameSync(dir, target);
    } catch (e) {
      if (old) fs.renameSync(old, target);
      throw e;
    }
    if (old) fs.rmSync(old, { recursive: true, force: true });
    return target;
  };

  /** Check an unpacked or copied plugin against what was asked for. */
  const check = (root: string, want?: RegistryEntry): PluginManifest => {
    const m = readManifest(root);
    if (isBuiltinId(m.id)) throw new PluginStoreError("invalid", `${m.id} is the id of a plugin that comes with cmd, so it wasn't installed.`);
    if (want && m.id !== want.id) throw new PluginStoreError("mismatch", `The download is ${m.id}, not ${want.id} as the index says, so it wasn't installed.`);
    if (want && m.version !== want.version) throw new PluginStoreError("mismatch", `The download is ${m.title} ${m.version}, not ${want.version} as the index says, so it wasn't installed.`);
    if (want && promises(m) !== promises(want)) throw new PluginStoreError("mismatch", `${m.title} ${m.version} asks for or adds other things than the community index says, so it wasn't installed.`);
    if (!satisfiesApi(m.api, api)) throw new PluginStoreError("incompatible", `${m.title} ${m.version} needs plugin API ${m.api}, and this cmd has ${api}. Update cmd to install it.`);
    const block = registry.blocked(m.id, m.version);
    if (block) throw new PluginStoreError("blocked", `${m.title} ${m.version} is blocked: ${block.reason}`);
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as Record<string, unknown>;
    for (const f of referencedFiles(pkg))
      if (!fs.existsSync(path.join(root, f))) throw new PluginStoreError("invalid", `${m.title} is missing ${f}, so it can't run. It may not have been built before it was packed.`);
    return m;
  };

  /** Unpack a .tgz into staging, check it, move it into place. */
  const fromTgz = async (bytes: Buffer, want?: RegistryEntry): Promise<Installed> => {
    const dir = staging("staging");
    try {
      try {
        unpackTgz(bytes, dir, limits);
      } catch (e) {
        if (e instanceof ArchiveError) throw new PluginStoreError(e.code === "unreadable" ? "invalid" : e.code, e.message);
        throw e;
      }
      const root = pluginRoot(dir);
      if (!root) throw new PluginStoreError("invalid", "This archive has no package.json, so it isn't a plugin.");
      const m = check(root, want);
      if (!PLUGIN_ID.test(m.id)) throw new PluginStoreError("invalid", `“${m.id}” isn't a plugin id.`);
      const target = place(root, m.id);
      log.info("plugin installed", { id: m.id, version: m.version });
      return { id: m.id, version: m.version, path: target, manifest: m };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  /** Copy a folder's shipped files (what `cmd plugin pack` would pack) into staging, check, move. */
  const fromFolder = (src: string): Installed => {
    const m0 = readManifest(src);
    let files: string[];
    try {
      files = shippedFiles(src, JSON.parse(fs.readFileSync(path.join(src, "package.json"), "utf8")) as Record<string, unknown>);
    } catch (e) {
      if (e instanceof ArchiveError) throw new PluginStoreError(e.code === "unreadable" ? "invalid" : e.code, e.message);
      throw e;
    }
    if (files.length > limits.files) throw new PluginStoreError("too-large", `${m0.title} has more than ${limits.files} files, more than cmd installs.`);
    const total = files.reduce((n, f) => n + fs.statSync(path.join(src, f)).size, 0);
    if (total > limits.unpacked) throw new PluginStoreError("too-large", `${m0.title} is over ${Math.round(limits.unpacked / 1024 / 1024)} MB, more than cmd installs.`);
    const dir = staging("staging");
    try {
      for (const f of files) {
        fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
        fs.copyFileSync(path.join(src, f), path.join(dir, f));
      }
      const m = check(dir);
      const target = place(dir, m.id);
      log.info("plugin installed from a folder", { id: m.id, version: m.version, from: src });
      return { id: m.id, version: m.version, path: target, manifest: m };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  const download = async (url: string, what: string): Promise<Buffer> => {
    try {
      return await fetchBytes(url, { max: limits.download, fetch: o.fetch, what });
    } catch (e) {
      if (e instanceof DownloadError) throw new PluginStoreError(e.code, e.message);
      throw e;
    }
  };

  const fromIndex = async (id: string): Promise<Installed> => {
    if (isBuiltinId(id)) throw new PluginStoreError("invalid", `${id} comes with cmd: there is nothing to install.`);
    if (!registry.entry(id)) await registry.list();
    let entry = registry.entry(id);
    if (!entry) entry = (await registry.list({ refresh: true })).entries.find((e) => e.id === id) ?? null;
    if (!entry) throw new PluginStoreError("not-found", `${id} isn't in the community index.`);
    const block = registry.blocked(entry.id, entry.version);
    if (block) throw new PluginStoreError("blocked", `${entry.title} ${entry.version} is blocked: ${block.reason}`);
    if (!satisfiesApi(entry.api, api)) throw new PluginStoreError("incompatible", `${entry.title} ${entry.version} needs plugin API ${entry.api}, and this cmd has ${api}. Update cmd to install it.`);
    const bytes = await download(entry.asset, entry.title);
    if (sha256(bytes) !== entry.sha256) {
      log.error("plugin download doesn't match its sha256", { id, asset: entry.asset, want: entry.sha256, got: sha256(bytes) });
      throw new PluginStoreError("mismatch", `The download of ${entry.title} doesn't match the community index, so it wasn't installed.`);
    }
    return fromTgz(bytes, entry);
  };

  const install = (spec: InstallSpec): Promise<Installed> =>
    serial(async () => {
      let r: Installed;
      if ("id" in spec) r = await fromIndex(spec.id);
      else if ("url" in spec) {
        const bytes = await download(spec.url, "the plugin");
        if (spec.sha256 && sha256(bytes) !== spec.sha256.toLowerCase()) throw new PluginStoreError("mismatch", "The download doesn't match the sha256 given, so it wasn't installed.");
        r = await fromTgz(bytes);
      } else {
        const p = path.resolve(spec.path);
        const st = fs.statSync(p, { throwIfNoEntry: false });
        if (!st) throw new PluginStoreError("not-found", `${p} isn't there.`);
        if (st.isDirectory()) {
          if (path.resolve(p).startsWith(path.resolve(o.pluginsHome) + path.sep)) throw new PluginStoreError("invalid", "This plugin is already installed.");
          r = fromFolder(p);
        } else if (isTgz(p)) {
          if (st.size > limits.download) throw new PluginStoreError("too-large", `This archive is over ${Math.round(limits.download / 1024 / 1024)} MB, more than cmd installs.`);
          r = await fromTgz(fs.readFileSync(p));
        } else throw new PluginStoreError("invalid", "Install a plugin's folder or its .tgz.");
      }
      await changed();
      return r;
    });

  const installed = (): Installed[] => {
    let names: string[];
    try {
      names = fs.readdirSync(o.pluginsHome);
    } catch {
      return [];
    }
    const out: Installed[] = [];
    for (const n of names.sort()) {
      if (n.startsWith(".")) continue;
      const dir = path.join(o.pluginsHome, n);
      try {
        const m = readManifest(dir);
        out.push({ id: m.id, version: m.version, path: dir, manifest: m });
      } catch {
        // A broken folder: the host reports it as failed; the store has nothing to offer for it.
      }
    }
    return out;
  };

  return {
    registry,
    list: (opts) => registry.list(opts),
    install,
    update: async (id) => {
      const have = installed().find((p) => p.id === id);
      if (!have) throw new PluginStoreError("not-found", `${id} isn't installed.`);
      await registry.list();
      const e = registry.entry(id);
      if (!e) throw new PluginStoreError("not-found", `${have.manifest.title} isn't in the community index, so it has no updates.`);
      if (!newer(e.version, have.version)) throw new PluginStoreError("up-to-date", `${have.manifest.title} ${have.version} is the newest version.`);
      return install({ id });
    },
    uninstall: (id) =>
      serial(async () => {
        if (!PLUGIN_ID.test(id)) throw new PluginStoreError("not-found", `${id} isn't installed.`);
        const dir = path.join(o.pluginsHome, id);
        if (!fs.existsSync(dir)) throw new PluginStoreError("not-found", `${id} isn't installed.`);
        // Out of the way in one rename, then deleted: the host never sees half a folder.
        const gone = path.join(o.pluginsHome, `.old-${id}-${randomBytes(4).toString("hex")}`);
        fs.renameSync(dir, gone);
        fs.rmSync(gone, { recursive: true, force: true });
        log.info("plugin uninstalled", { id });
        await changed();
      }),
    installed,
    updatesFor: (list) => registry.updatesFor(list.map((p) => ({ id: p.id, version: p.version, permissions: p.manifest.permissions })), api),
  };
}
