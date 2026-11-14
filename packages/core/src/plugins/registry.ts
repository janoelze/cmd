// The community index (protocol RegistryIndex): read from PLUGINS_INDEX_URL (CMD_PLUGINS_INDEX
// replaces it in development: https, http to this Mac, or file:), kept on disk with when it was read, read again at most
// daily unless asked, and served from that copy when it can't be read (offline: the last good
// entries with `error`). A pure module: the plugins feature makes one and hands it the URL;
// install.ts uses it to find entries and blocks. Downloading with a size cap (fetchBytes) lives
// here too, for the index and the assets alike.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { blockedBy, isLocalIndex, PLUGINS_ENV, PLUGINS_INDEX_URL, parseRegistryIndex, parseVersion, satisfiesApi, type RegistryBlock, type RegistryEntry, type RegistryIndex, type RegistryList, type PluginPermission } from "@cmd/protocol";
import { logger } from "@cmd/protocol/node";

const log = logger("plugins");

/** How long a read index is good for before the next registry() reads it again. */
export const REGISTRY_TTL = 24 * 60 * 60 * 1000;
/** After a failed read, how long registry() serves the cache before trying again (unless asked). */
const RETRY_AFTER = 60 * 1000;
/** The index's own size cap. */
const INDEX_MAX = 5 * 1024 * 1024;

export type Fetch = typeof fetch;

/** A download that failed; `message` is for people. */
export class DownloadError extends Error {
  code: "too-large" | "unreachable";
  constructor(code: DownloadError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

/** Where a download may come from: https anywhere, http only from this Mac, file: (tests, local indexes). */
export function allowedUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "file:" || (u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname));
  } catch {
    return false;
  }
}

/**
 * A URL's bytes, at most `max` of them (a larger answer is cut off and refused, whatever its
 * Content-Length says). file: reads the file. Throws DownloadError.
 */
export async function fetchBytes(url: string, o: { max: number; fetch?: Fetch; timeoutMs?: number; what?: string }): Promise<Buffer> {
  const what = o.what ?? "it";
  if (!allowedUrl(url)) throw new DownloadError("unreachable", `cmd only downloads from https addresses (or http on this Mac), so ${what} wasn't downloaded.`);
  const tooLarge = () => new DownloadError("too-large", `${what[0]!.toUpperCase()}${what.slice(1)} is over ${Math.round(o.max / 1024 / 1024)} MB, more than cmd downloads.`);
  if (url.startsWith("file:")) {
    const file = fileURLToPath(url);
    let st: fs.Stats;
    try {
      st = fs.statSync(file);
    } catch {
      throw new DownloadError("unreachable", `${file} isn't there.`);
    }
    if (st.size > o.max) throw tooLarge();
    return fs.readFileSync(file);
  }
  let res: Response;
  try {
    res = await (o.fetch ?? fetch)(url, { redirect: "follow", signal: AbortSignal.timeout(o.timeoutMs ?? 60_000) });
  } catch (e) {
    log.info("download failed", { url, error: String(e) });
    throw new DownloadError("unreachable", `Couldn't reach ${new URL(url).host}. Check your connection and try again.`);
  }
  if (!res.ok) throw new DownloadError("unreachable", `Couldn't download ${what}: the server answered ${res.status}.`);
  if (Number(res.headers.get("content-length") ?? 0) > o.max) throw tooLarge();
  if (!res.body) return Buffer.from(await res.arrayBuffer());
  const chunks: Uint8Array[] = [];
  let n = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > o.max) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** What the cache file holds: the index of one URL and when it was read. */
interface Cached {
  url: string;
  fetchedAt: number;
  index: RegistryIndex;
}

/** The index's address for this core: CMD_PLUGINS_INDEX when it is one cmd may read (https, or file: and http to this Mac), else PLUGINS_INDEX_URL. */
export function indexUrlFromEnv(env: NodeJS.ProcessEnv = process.env): string {
  const v = env[PLUGINS_ENV.index]?.trim();
  if (!v) return PLUGINS_INDEX_URL;
  if (allowedUrl(v)) return v;
  log.warn(`${PLUGINS_ENV.index} isn't an https URL, file: or http to this Mac; using the community index`, { value: v.slice(0, 200) });
  return PLUGINS_INDEX_URL;
}

export interface RegistryOptions {
  /** Where the copy is kept: <stateDir>/plugins/registry.json. */
  stateDir: string;
  /** The index's URL, fixed for the registry's life (indexUrlFromEnv). A copy kept from another URL (an earlier run's CMD_PLUGINS_INDEX) doesn't count. */
  indexUrl: string;
  fetch?: Fetch;
  now?: () => number;
}

export interface Registry {
  /** The index, read again when `refresh`, when older than a day, or when the URL changed. Never throws: a failed read is `error` on the last good copy. */
  list(o?: { refresh?: boolean }): Promise<RegistryList>;
  /** The copy in hand, without reading anything (null: never read from this URL). */
  cached(): RegistryIndex | null;
  /** An entry of the copy in hand. */
  entry(id: string): RegistryEntry | null;
  /** Whether the copy in hand blocks this version of a plugin, and why. */
  blocked(id: string, version: string): RegistryBlock | null;
  /** Of these installed plugins, those the index has a newer version of that this cmd's API can run (and isn't blocked). */
  updatesFor(installed: { id: string; version: string; permissions?: readonly string[] }[], apiVersion: string): Record<string, { version: string; permissions: PluginPermission[] }>;
}

/** Whether version `a` is newer than `b` (both semver; anything unparsable is never newer). */
export function newer(a: string, b: string): boolean {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return false;
  return x[0] - y[0] > 0 || (x[0] === y[0] && (x[1] - y[1] > 0 || (x[1] === y[1] && x[2] > y[2])));
}

export function createRegistry(o: RegistryOptions): Registry {
  const file = path.join(o.stateDir, "plugins", "registry.json");
  const now = o.now ?? Date.now;
  let mem: Cached | null | undefined; // undefined: not read from disk yet
  let lastError: { at: number; error: string } | null = null;
  let inflight: Promise<RegistryList> | null = null;

  const load = (): Cached | null => {
    if (mem !== undefined) return mem;
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<Cached>;
      const p = parseRegistryIndex(raw.index, { local: typeof raw.url === "string" && isLocalIndex(raw.url) });
      mem = p.ok && typeof raw.url === "string" && typeof raw.fetchedAt === "number" ? { url: raw.url, fetchedAt: raw.fetchedAt, index: p.index } : null;
    } catch {
      mem = null;
    }
    return mem;
  };
  /** The copy for the URL in use now; a copy of another URL's index doesn't count. */
  const current = () => {
    const c = load();
    return c && c.url === o.indexUrl ? c : null;
  };
  const save = (c: Cached) => {
    mem = c;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(c));
      fs.renameSync(tmp, file);
    } catch (e) {
      log.warn("couldn't keep the community index", { error: String(e) });
    }
  };
  const answer = (url: string, c: Cached | null, error?: string): RegistryList => ({
    url,
    entries: c?.index.plugins ?? [],
    blocked: (c?.index.blocked ?? []).filter((b) => (b.kind ?? "plugin") === "plugin"),
    fetchedAt: c?.fetchedAt ?? null,
    ...(error ? { error } : {}),
  });

  const read = async (url: string): Promise<RegistryList> => {
    try {
      const bytes = await fetchBytes(url, { max: INDEX_MAX, fetch: o.fetch, timeoutMs: 15_000, what: "the community index" });
      let json: unknown;
      try {
        json = JSON.parse(bytes.toString("utf8"));
      } catch {
        throw new Error("The community index isn't valid JSON.");
      }
      const p = parseRegistryIndex(json, { local: isLocalIndex(url) });
      if (!p.ok) throw new Error(`The community index can't be read: ${p.errors[0]}`);
      if (p.problems.length) log.warn("community index entries left out", { url, problems: p.problems.slice(0, 20) });
      const c = { url, fetchedAt: now(), index: p.index };
      save(c);
      lastError = null;
      return answer(url, c);
    } catch (e) {
      const error = (e as Error).message;
      log.info("community index not read", { url, error });
      lastError = { at: now(), error };
      return answer(url, current(), error);
    }
  };

  return {
    list({ refresh = false } = {}) {
      const url = o.indexUrl;
      const c = current();
      const fresh = c && now() - c.fetchedAt < REGISTRY_TTL;
      const failedLately = lastError && now() - lastError.at < RETRY_AFTER;
      if (!refresh && fresh) return Promise.resolve(answer(url, c));
      if (!refresh && failedLately) return Promise.resolve(answer(url, c, lastError!.error));
      return (inflight ??= read(url).finally(() => (inflight = null)));
    },
    cached: () => current()?.index ?? null,
    entry: (id) => current()?.index.plugins.find((e) => e.id === id) ?? null,
    blocked(id, version) {
      const c = current();
      return c ? blockedBy(c.index, id, version) : null;
    },
    updatesFor(installed, apiVersion) {
      const c = current();
      const out: Record<string, { version: string; permissions: PluginPermission[] }> = {};
      if (!c) return out;
      for (const p of installed) {
        const e = c.index.plugins.find((x) => x.id === p.id);
        if (e && newer(e.version, p.version) && satisfiesApi(e.api, apiVersion) && !blockedBy(c.index, e.id, e.version)) out[p.id] = { version: e.version, permissions: e.permissions.filter((x) => !p.permissions?.includes(x)) };
      }
      return out;
    },
  };
}
