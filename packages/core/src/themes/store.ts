// Your themes (docs/62-themes.md): <id>.json files in the themes home (~/.cmd/themes,
// CMD_THEMES_HOME), listed (each parsed with protocol's parseTheme; a broken one listed with its
// error, never applied), watched (onChanged with the new list a moment after the folder changes),
// installed and uninstalled. A pure module: the themes feature makes one and hands it the plugin
// store's registry (one index, one copy) and the broadcast.
//
// An install: the bytes (from the index's asset, sha256 checked; a URL with the sha256 given; a file
// on this Mac), at most THEME_MAX_BYTES → parseTheme → from the index, its id and appearance must be
// the entry's → not a built-in's id, not blocked → written to <home>/<id>.json in one rename. A
// theme is data: nothing runs, so there is no trust confirmation.

import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { blockedBy, BUILTIN_THEME_IDS, parseThemeFile, THEME_ID, THEME_MAX_BYTES, type ThemeData, type ThemeRegistryList, type UserTheme } from "@cmd/protocol";
import { logger } from "@cmd/protocol/node";
import { sha256 } from "../plugins/archive.ts";
import { PluginStoreError } from "../plugins/install.ts";
import { DownloadError, fetchBytes, type Fetch, type Registry } from "../plugins/registry.ts";

const log = logger("themes");

/** The folder changes this long before the list is read again (an editor writes in several steps). */
const WATCH_DEBOUNCE_MS = 150;
/** fs.watch can miss changes (a file rewritten in place, too many watches in one process): the folder's names, sizes and times are compared this often too. */
const POLL_MS = 3000;

export type ThemeInstallSpec = { id: string } | { path: string } | { url: string; sha256: string };

export interface ThemeStoreOptions {
  /** Where the themes are (~/.cmd/themes, CMD_THEMES_HOME). */
  home: string;
  /** The community index (the plugin store's); null: none (a core without state). */
  registry: () => Registry | null;
  /** After the list changed (an install, an uninstall, a file edited by hand, a block): the new list. */
  onChanged?: (themes: UserTheme[]) => void;
  fetch?: Fetch;
}

export interface ThemeStore {
  readonly home: string;
  list(): UserTheme[];
  /** themes.registry: the index's themes, read again when asked or at most daily. */
  registryList(o?: { refresh?: boolean }): Promise<ThemeRegistryList>;
  install(spec: ThemeInstallSpec): Promise<UserTheme>;
  uninstall(id: string): Promise<void>;
  /** Watch the home (made if missing) and tell onChanged; again after an install made it. */
  watch(): void;
  /** Read the list again and tell onChanged if it changed (the index's blocklist moved). */
  refresh(): void;
  close(): void;
}

/** Why a theme couldn't be read, in a line for its row. */
const problem = (errors: string[]) => `${errors.slice(0, 2).join("; ")}${errors.length > 2 ? ` (and ${errors.length - 2} more)` : ""}`;

export function createThemeStore(o: ThemeStoreOptions): ThemeStore {
  let watcher: fs.FSWatcher | null = null;
  let timer: NodeJS.Timeout | undefined;
  let poll: NodeJS.Timeout | undefined;
  let stamp = "";
  let last = "";
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };

  const blockOf = (id: string, version: string | null) => {
    const c = o.registry()?.cached();
    return c ? blockedBy(c, id, version, "theme") : null;
  };

  const read = (file: string, id: string): UserTheme => {
    let bytes: Buffer;
    try {
      const st = fs.statSync(file);
      if (st.size > THEME_MAX_BYTES) return { id, path: file, error: `It is over ${THEME_MAX_BYTES / 1024} KB, more than a theme can be.` };
      bytes = fs.readFileSync(file);
    } catch (e) {
      return { id, path: file, error: `It can't be read: ${(e as Error).message}` };
    }
    const r = parseThemeFile(bytes);
    if (!r.ok) return { id, path: file, error: `It isn't a theme cmd can use: ${problem(r.errors)}.` };
    const t = r.value;
    const block = blockOf(t.id, null);
    if (t.id !== id) return { id, path: file, theme: t, error: `Its id is “${t.id}”, so name the file ${t.id}.json.` };
    if (BUILTIN_THEME_IDS.includes(t.id)) return { id, path: file, theme: t, error: `“${t.id}” is a theme that comes with cmd. Give yours another id.` };
    return { id, path: file, theme: t, ...(block ? { blocked: block.reason } : {}) };
  };

  const list = (): UserTheme[] => {
    let names: string[];
    try {
      names = fs.readdirSync(o.home);
    } catch {
      return [];
    }
    return names
      .filter((n) => n.endsWith(".json") && !n.startsWith("."))
      .sort()
      .map((n) => read(path.join(o.home, n), n.slice(0, -5)));
  };

  const changed = () => {
    const now = list();
    const key = JSON.stringify(now);
    if (key === last) return;
    last = key;
    o.onChanged?.(now);
  };

  /** What the folder holds, cheaply: names, sizes and modification times. */
  const stampOf = () => {
    try {
      return fs
        .readdirSync(o.home)
        .filter((n) => n.endsWith(".json") && !n.startsWith("."))
        .sort()
        .map((n) => {
          const st = fs.statSync(path.join(o.home, n), { throwIfNoEntry: false });
          return `${n}:${st?.size}:${st?.mtimeMs}`;
        })
        .join("|");
    } catch {
      return "";
    }
  };

  const watch = () => {
    if (!poll) {
      stamp = stampOf();
      poll = setInterval(() => {
        const now = stampOf();
        if (now !== stamp) (stamp = now), changed();
      }, POLL_MS);
      poll.unref();
    }
    if (watcher) return;
    try {
      fs.mkdirSync(o.home, { recursive: true });
      watcher = fs.watch(o.home, { persistent: false }, () => {
        clearTimeout(timer);
        timer = setTimeout(changed, WATCH_DEBOUNCE_MS);
      });
      watcher.on("error", (err) => {
        log.warn("stopped watching the themes folder", err);
        watcher?.close();
        watcher = null;
      });
      if (!last) last = JSON.stringify(list());
    } catch (err) {
      log.info("the themes folder can't be watched", { home: o.home, error: String(err) });
    }
  };

  const download = async (url: string, what: string): Promise<Buffer> => {
    try {
      return await fetchBytes(url, { max: THEME_MAX_BYTES, fetch: o.fetch, timeoutMs: 30_000, what });
    } catch (e) {
      if (e instanceof DownloadError) throw new PluginStoreError(e.code, e.code === "too-large" ? `${what[0]!.toUpperCase()}${what.slice(1)} is over ${THEME_MAX_BYTES / 1024} KB, more than a theme can be.` : e.message);
      throw e;
    }
  };

  /** Check the bytes and write <home>/<id>.json in one rename. */
  const place = (bytes: Buffer, want?: { id: string; appearance: string; title: string }): UserTheme => {
    const r = parseThemeFile(bytes);
    if (!r.ok) throw new PluginStoreError("invalid", `${want ? want.title : "This file"} isn't a theme cmd can use: ${problem(r.errors)}.`);
    const t: ThemeData = r.value;
    if (want && t.id !== want.id) throw new PluginStoreError("mismatch", `The download is ${t.id}, not ${want.id} as the index says, so it wasn't installed.`);
    if (want && t.appearance !== want.appearance) throw new PluginStoreError("mismatch", `The download of ${want.title} is a ${t.appearance} theme, not ${want.appearance} as the index says, so it wasn't installed.`);
    if (BUILTIN_THEME_IDS.includes(t.id)) throw new PluginStoreError("invalid", `“${t.id}” is a theme that comes with cmd, so it wasn't installed. Give yours another id.`);
    const block = blockOf(t.id, null);
    if (block) throw new PluginStoreError("blocked", `${t.title} is blocked: ${block.reason}`);
    fs.mkdirSync(o.home, { recursive: true });
    const file = path.join(o.home, `${t.id}.json`);
    const tmp = path.join(o.home, `.${t.id}.${randomBytes(4).toString("hex")}.tmp`);
    fs.writeFileSync(tmp, bytes);
    fs.renameSync(tmp, file);
    log.info("theme installed", { id: t.id });
    return { id: t.id, path: file, theme: t };
  };

  const fromIndex = async (id: string): Promise<UserTheme> => {
    const reg = o.registry();
    if (!reg) throw new PluginStoreError("unreachable", "This cmd has no community index.");
    if (!THEME_ID.test(id)) throw new PluginStoreError("not-found", `${id} isn't a theme id.`);
    const find = () => reg.cached()?.themes.find((t) => t.id === id) ?? null;
    if (!find()) await reg.list();
    if (!find()) await reg.list({ refresh: true });
    const e = find();
    if (!e) throw new PluginStoreError("not-found", `${id} isn't in the community index.`);
    const block = blockOf(e.id, e.version);
    if (block) throw new PluginStoreError("blocked", `${e.title} ${e.version} is blocked: ${block.reason}`);
    const bytes = await download(e.asset, e.title);
    if (sha256(bytes) !== e.sha256) {
      log.error("theme download doesn't match its sha256", { id, asset: e.asset, want: e.sha256, got: sha256(bytes) });
      throw new PluginStoreError("mismatch", `The download of ${e.title} doesn't match the community index, so it wasn't installed.`);
    }
    return place(bytes, e);
  };

  return {
    home: o.home,
    list,
    async registryList(opts) {
      const reg = o.registry();
      if (!reg) return { url: "", entries: [], blocked: [], fetchedAt: null, error: "This cmd has no community index." };
      const l = await reg.list(opts);
      const c = reg.cached();
      return { url: l.url, entries: c?.themes ?? [], blocked: (c?.blocked ?? []).filter((b) => b.kind === "theme"), fetchedAt: l.fetchedAt, ...(l.error ? { error: l.error } : {}) };
    },
    install: (spec) =>
      serial(async () => {
        let r: UserTheme;
        if ("id" in spec) r = await fromIndex(spec.id);
        else if ("url" in spec) {
          if (typeof spec.sha256 !== "string" || !/^[0-9a-fA-F]{64}$/.test(spec.sha256)) throw new PluginStoreError("invalid", "Give the theme's sha256 with its URL.");
          const bytes = await download(spec.url, "the theme");
          if (sha256(bytes) !== spec.sha256.toLowerCase()) throw new PluginStoreError("mismatch", "The download doesn't match the sha256 given, so it wasn't installed.");
          r = place(bytes);
        } else {
          const p = path.resolve(spec.path);
          const st = fs.statSync(p, { throwIfNoEntry: false });
          if (!st?.isFile()) throw new PluginStoreError("not-found", `${p} isn't a file.`);
          if (st.size > THEME_MAX_BYTES) throw new PluginStoreError("too-large", `It is over ${THEME_MAX_BYTES / 1024} KB, more than a theme can be.`);
          if (path.dirname(p) === path.resolve(o.home)) throw new PluginStoreError("invalid", "This theme is already installed.");
          r = place(fs.readFileSync(p));
        }
        changed();
        watch();
        return r;
      }),
    uninstall: (id) =>
      serial(async () => {
        const file = path.join(o.home, `${id}.json`);
        if (!THEME_ID.test(id) || !fs.existsSync(file)) throw new PluginStoreError("not-found", `${id} isn't installed.`);
        fs.rmSync(file, { force: true });
        log.info("theme uninstalled", { id });
        changed();
      }),
    watch,
    refresh: changed,
    close() {
      clearTimeout(timer);
      clearInterval(poll);
      poll = undefined;
      watcher?.close();
      watcher = null;
    },
  };
}
