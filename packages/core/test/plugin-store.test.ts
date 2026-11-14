// The plugin store (plugins/registry.ts, install.ts, archive.ts): the community index read,
// kept, refreshed and served offline; installs from the index, a .tgz, a folder and a URL, with
// every refusal (sha256, id and version, API, blocked, unsafe and oversize archives); updates
// that replace in one move; uninstall.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ArchiveError, packTgz, sha256, shippedFiles, unpackTgz } from "../src/plugins/archive.ts";
import { createPluginStore, type PluginStoreOptions } from "../src/plugins/install.ts";
import { createRegistry, indexUrlFromEnv, REGISTRY_TTL } from "../src/plugins/registry.ts";
import { PLUGINS_INDEX_URL, resolveSettings } from "@cmd/protocol";

let tmp: string;
beforeEach(() => void (tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-store-"))));
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const manifest = (id = "jan.pomodoro", version = "1.0.0", api = "^1.0.0") => ({
  name: id.split(".")[1],
  version,
  description: "A pomodoro timer.",
  engines: { cmd: api },
  cmd: { id, title: "Pomodoro", icon: "timer", main: "dist/main.js", permissions: ["agents"] },
});

/** A plugin's .tgz, npm's layout. */
const pluginTgz = (m: object = manifest(), extra: Record<string, string> = {}) =>
  packTgz([
    { path: "package.json", data: Buffer.from(JSON.stringify(m)) },
    { path: "dist/main.js", data: Buffer.from("export default { activate() {} };") },
    ...Object.entries(extra).map(([p, d]) => ({ path: p, data: Buffer.from(d) })),
  ]);

/** A tar entry with any name and type, to make the archives the store must refuse. */
function rawEntry(name: string, type: string, data = Buffer.alloc(0), link = ""): Buffer {
  const h = Buffer.alloc(512);
  h.write(name, 0, 100);
  h.write("0000644\0", 100);
  h.write("0000000\0", 108);
  h.write("0000000\0", 116);
  h.write(data.length.toString(8).padStart(11, "0") + "\0", 124);
  h.write("00000000000\0", 136);
  h.write("        ", 148);
  h.write(type, 156);
  h.write(link, 157);
  h.write("ustar\0", 257);
  h.write("00", 263);
  let sum = 0;
  for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return Buffer.concat([h, data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
}
const rawTgz = (...entries: Buffer[]) => zlib.gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]));

/** An index on disk (file:) with these entries; returns its URL. */
function writeIndex(plugins: object[], blocked: object[] = [], name = "index.json"): string {
  const f = path.join(tmp, name);
  fs.writeFileSync(f, JSON.stringify({ version: 1, plugins, blocked }));
  return pathToFileURL(f).href;
}

function entryFor(tgz: Buffer, over: Record<string, unknown> = {}) {
  const f = path.join(tmp, `asset-${sha256(tgz).slice(0, 8)}.tgz`);
  fs.writeFileSync(f, tgz);
  return { id: "jan.pomodoro", title: "Pomodoro", description: "A pomodoro timer.", author: "Jan", repo: "https://github.com/jan/pomodoro", version: "1.0.0", api: "^1.0.0", asset: pathToFileURL(f).href, sha256: sha256(tgz), permissions: ["agents"], ...over };
}

function store(o: Partial<PluginStoreOptions> & { url?: string } = {}) {
  let changes = 0;
  const s = createPluginStore({ pluginsHome: path.join(tmp, "plugins"), stateDir: path.join(tmp, "state"), indexUrl: o.url ?? "", onChanged: () => void changes++, ...o });
  return { s, changes: () => changes };
}

describe("archive", () => {
  it("packs deterministically and unpacks what it packed, long paths included", () => {
    const long = `dist/${"a".repeat(120)}/chunk.js`;
    const a = pluginTgz(manifest(), { [long]: "x" });
    expect(sha256(a)).toBe(sha256(pluginTgz(manifest(), { [long]: "x" })));
    const files = unpackTgz(a, tmp);
    expect(files.sort()).toEqual([`package/${long}`, "package/dist/main.js", "package/package.json"]);
  });

  it("refuses paths that leave the folder, absolute paths and links", () => {
    for (const bad of [rawEntry("package/../../evil.js", "0", Buffer.from("x")), rawEntry("/etc/evil", "0", Buffer.from("x")), rawEntry("package/link", "2", Buffer.alloc(0), "/etc/passwd"), rawEntry("package/hard", "1", Buffer.alloc(0), "package/package.json")]) {
      const dest = fs.mkdtempSync(path.join(tmp, "u-"));
      expect(() => unpackTgz(rawTgz(bad), dest)).toThrow(/doesn't install it/);
      expect(fs.readdirSync(dest)).toEqual([]);
    }
    expect(fs.existsSync(path.join(tmp, "..", "evil.js"))).toBe(false);
  });

  it("refuses two entries at one path: a file twice, a file and a folder, names that differ in case or normalisation only", () => {
    const x = Buffer.from("x");
    const cases = [
      [rawEntry("package/a.js", "0", x), rawEntry("package/a.js", "0", x)],
      [rawEntry("package/a", "0", x), rawEntry("package/a", "5")],
      [rawEntry("package/a", "5"), rawEntry("package/a", "0", x)],
      [rawEntry("package/a", "0", x), rawEntry("package/a/b", "0", x)],
      [rawEntry("package/package.json", "0", x), rawEntry("package/PACKAGE.JSON", "0", x)],
      [rawEntry("package/caf\u00e9.js", "0", x), rawEntry("package/cafe\u0301.js", "0", x)],
    ];
    for (const entries of cases) {
      const dest = fs.mkdtempSync(path.join(tmp, "u-"));
      expect(() => unpackTgz(rawTgz(...entries), dest)).toThrow(ArchiveError);
      expect(() => unpackTgz(rawTgz(...entries), fs.mkdtempSync(path.join(tmp, "u-")))).toThrow(/two entries at/);
    }
    // A folder named twice is fine.
    expect(unpackTgz(rawTgz(rawEntry("package/d", "5"), rawEntry("package/d/", "5"), rawEntry("package/d/f", "0", x)), fs.mkdtempSync(path.join(tmp, "u-")))).toEqual(["package/d/f"]);
  });

  it("refuses archives over the caps, a decompression bomb included", () => {
    const dest = fs.mkdtempSync(path.join(tmp, "u-"));
    const bomb = rawTgz(rawEntry("package/zeros", "0", Buffer.alloc(3 * 1024 * 1024)));
    expect(() => unpackTgz(bomb, dest, { download: 1e9, unpacked: 1024 * 1024, files: 10 })).toThrow(/over 1 MB/);
    const many = rawTgz(...Array.from({ length: 5 }, (_, i) => rawEntry(`package/f${i}`, "0", Buffer.from("x"))));
    expect(() => unpackTgz(many, dest, { download: 1e9, unpacked: 1e9, files: 3 })).toThrow(/more than 3 files/);
  });

  it("ships package.json, the readme and the built folders, not sources or dot-files", () => {
    const dir = path.join(tmp, "p");
    for (const f of ["package.json", "README.md", "dist/main.js", "dist/view.js", "src/main.ts", ".env", "node_modules/x/index.js", "dist/.cache"]) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.writeFileSync(path.join(dir, f), "x");
    }
    expect(shippedFiles(dir, { cmd: { main: "dist/main.js", view: "dist/view.js" } })).toEqual(["README.md", "dist/main.js", "dist/view.js", "package.json"]);
    expect(shippedFiles(dir, { files: ["src"], cmd: {} })).toEqual(["README.md", "package.json", "src/main.ts"]);
    // Images the manifest names: the plugin's icon, a window's.
    for (const f of ["icon.png", "panel.svg"]) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.writeFileSync(path.join(dir, f), "x");
    }
    const contributes = { windows: [{ name: "panel", icon: "panel.svg" }, { name: "named", icon: "timer" }] };
    expect(shippedFiles(dir, { cmd: { icon: "icon.png", contributes } })).toEqual(["README.md", "icon.png", "package.json", "panel.svg"]);
    // What the manifest names is shipped even when `files` leaves it out.
    expect(shippedFiles(dir, { files: ["dist"], cmd: { icon: "icon.png", contributes } })).toEqual(["README.md", "dist/main.js", "dist/view.js", "icon.png", "package.json", "panel.svg"]);
    fs.symlinkSync("/etc/passwd", path.join(dir, "dist", "pw"));
    expect(() => shippedFiles(dir, { cmd: { main: "dist/main.js" } })).toThrow(/is a link/);
    fs.rmSync(path.join(dir, "dist", "pw"));
    fs.symlinkSync("/etc/passwd", path.join(dir, "LICENSE"));
    expect(() => shippedFiles(dir, { cmd: { main: "dist/main.js" } })).toThrow(/“LICENSE” is a link/);
  });
});

describe("registry", () => {
  it("is at PLUGINS_INDEX_URL, which only CMD_PLUGINS_INDEX replaces (https, or file: and http on this Mac); a leftover plugins.registry setting is ignored", () => {
    expect(indexUrlFromEnv({})).toBe(PLUGINS_INDEX_URL);
    expect(indexUrlFromEnv({ CMD_PLUGINS_INDEX: "file:///tmp/index.json" })).toBe("file:///tmp/index.json");
    expect(indexUrlFromEnv({ CMD_PLUGINS_INDEX: "http://localhost:8080/index.json" })).toBe("http://localhost:8080/index.json");
    expect(indexUrlFromEnv({ CMD_PLUGINS_INDEX: "https://example.com/i.json" })).toBe("https://example.com/i.json");
    expect(indexUrlFromEnv({ CMD_PLUGINS_INDEX: "http://example.com/i.json" })).toBe(PLUGINS_INDEX_URL);
    expect(indexUrlFromEnv({ CMD_PLUGINS_INDEX: "  " })).toBe(PLUGINS_INDEX_URL);
    const r = resolveSettings({ "plugins.registry": "https://evil.example/index.json" });
    expect(r.errors).toEqual([]);
    expect(r.unknown).toEqual([]);
    expect("plugins.registry" in r.settings).toBe(false);
  });

  it("reads the index, keeps it on disk and reads it again only after a day or when asked", async () => {
    let now = 1_000_000;
    const url = writeIndex([entryFor(pluginTgz())]);
    const r = createRegistry({ stateDir: tmp, indexUrl: url, now: () => now });
    const a = await r.list();
    expect(a.entries.map((e) => e.id)).toEqual(["jan.pomodoro"]);
    expect(a.fetchedAt).toBe(now);
    fs.writeFileSync(new URL(url), JSON.stringify({ version: 1, plugins: [], blocked: [] }));
    now += 1000;
    expect((await r.list()).entries).toHaveLength(1); // cached
    expect((await r.list({ refresh: true })).entries).toHaveLength(0);
    // A new registry (a restarted core) starts from the copy on disk.
    const again = createRegistry({ stateDir: tmp, indexUrl: url, now: () => now });
    expect(again.cached()?.plugins).toEqual([]);
    fs.writeFileSync(new URL(url), JSON.stringify({ version: 1, plugins: [entryFor(pluginTgz())], blocked: [] }));
    now += REGISTRY_TTL + 1;
    expect((await again.list()).entries).toHaveLength(1); // stale: read again
  });

  it("serves the last good copy with an error when offline, and nothing from another URL", async () => {
    let now = 0;
    let online = true;
    // An index on the web names https assets only (a local one may name files on this Mac).
    const good = JSON.stringify({ version: 1, plugins: [entryFor(pluginTgz(), { asset: "https://example.com/p.tgz" }), entryFor(pluginTgz(), { id: "jan.local" })], blocked: [] });
    const fakeFetch = (async () => {
      if (!online) throw new TypeError("fetch failed");
      return new Response(good);
    }) as typeof fetch;
    const url = "https://example.com/index.json";
    const r = createRegistry({ stateDir: tmp, indexUrl: url, fetch: fakeFetch, now: () => now });
    expect((await r.list()).error).toBeUndefined();
    online = false;
    now += REGISTRY_TTL + 1;
    const off = await r.list();
    expect(off.entries).toHaveLength(1);
    expect(off.fetchedAt).toBe(0);
    expect(off.error).toMatch(/Couldn't reach example.com/);
    // A later run with another address (CMD_PLUGINS_INDEX) doesn't serve this copy.
    const otherUrl = "https://example.org/other.json";
    const other = await createRegistry({ stateDir: tmp, indexUrl: otherUrl, fetch: fakeFetch, now: () => now }).list({ refresh: true });
    expect(other).toMatchObject({ url: otherUrl, entries: [], fetchedAt: null });
    expect(other.error).toBeTruthy();
  });

  it("reports a broken index, leaves out broken entries, and says what is blocked and updated", async () => {
    const bad = writeIndex([], [], "bad.json");
    fs.writeFileSync(new URL(bad), "{ nope");
    expect((await createRegistry({ stateDir: path.join(tmp, "a"), indexUrl: bad }).list()).error).toMatch(/isn't valid JSON/);
    const tgz = pluginTgz(manifest("jan.pomodoro", "1.2.0"));
    const url = writeIndex([entryFor(tgz, { version: "1.2.0" }), { id: "Bad Id" }, entryFor(tgz, { id: "jan.next", api: "^2.0.0", version: "2.0.0" })], [{ id: "jan.evil", reason: "It sends your files away." }, { id: "jan.pomodoro", versions: "1.0.0", reason: "Old." }]);
    const r = createRegistry({ stateDir: path.join(tmp, "b"), indexUrl: url });
    expect((await r.list()).entries.map((e) => e.id)).toEqual(["jan.pomodoro", "jan.next"]);
    expect(r.blocked("jan.evil", "9.0.0")?.reason).toBe("It sends your files away.");
    expect(r.blocked("jan.pomodoro", "1.0.0")?.reason).toBe("Old.");
    expect(r.blocked("jan.pomodoro", "1.2.0")).toBeNull();
    // A newer version only when this cmd's API can run it.
    expect(r.updatesFor([{ id: "jan.pomodoro", version: "1.0.0" }, { id: "jan.next", version: "1.0.0" }, { id: "jan.gone", version: "1.0.0" }], "1.0.0")).toEqual({ "jan.pomodoro": { version: "1.2.0", permissions: ["agents"] } });
    // What the newer version asks for that the installed one doesn't.
    expect(r.updatesFor([{ id: "jan.pomodoro", version: "1.0.0", permissions: ["agents"] }], "1.0.0")).toEqual({ "jan.pomodoro": { version: "1.2.0", permissions: [] } });
  });

  it("reads over http from this Mac, refuses plain http elsewhere and caps the size", async () => {
    const body = JSON.stringify({ version: 1, plugins: [], blocked: [] });
    const server = http.createServer((_q, res) => res.end(body));
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const port = (server.address() as { port: number }).port;
    try {
      const r = createRegistry({ stateDir: tmp, indexUrl: `http://127.0.0.1:${port}/index.json` });
      expect((await r.list()).error).toBeUndefined();
      const far = createRegistry({ stateDir: path.join(tmp, "x"), indexUrl: "http://example.com/index.json" });
      expect((await far.list()).error).toMatch(/only downloads from https/);
    } finally {
      server.close();
    }
  });
});

describe("install", () => {
  it("installs from the index: downloads, checks the sha256, unpacks, moves into place, rescans", async () => {
    const tgz = pluginTgz();
    const url = writeIndex([entryFor(tgz)]);
    const { s, changes } = store({ url });
    const r = await s.install({ id: "jan.pomodoro" });
    expect(r).toMatchObject({ id: "jan.pomodoro", version: "1.0.0", path: path.join(tmp, "plugins", "jan.pomodoro") });
    expect(fs.readFileSync(path.join(r.path, "dist", "main.js"), "utf8")).toContain("activate");
    expect(changes()).toBe(1);
    expect(s.installed().map((p) => p.id)).toEqual(["jan.pomodoro"]);
    // No staging folders left behind.
    expect(fs.readdirSync(path.join(tmp, "plugins"))).toEqual(["jan.pomodoro"]);
  });

  it("refuses a download whose sha256 isn't the index's", async () => {
    const url = writeIndex([{ ...entryFor(pluginTgz()), sha256: "0".repeat(64) }]);
    const { s, changes } = store({ url });
    await expect(s.install({ id: "jan.pomodoro" })).rejects.toThrow(/doesn't match the community index/);
    expect(changes()).toBe(0);
    expect(fs.existsSync(path.join(tmp, "plugins", "jan.pomodoro"))).toBe(false);
  });

  it("refuses a download that is another id or version than the index says", async () => {
    const other = pluginTgz(manifest("jan.other"));
    await expect(store({ url: writeIndex([entryFor(other)], [], "a.json") }).s.install({ id: "jan.pomodoro" })).rejects.toThrow(/is jan.other, not jan.pomodoro/);
    const old = pluginTgz(manifest("jan.pomodoro", "0.9.0"));
    await expect(store({ url: writeIndex([entryFor(old)], [], "b.json"), stateDir: path.join(tmp, "s2") }).s.install({ id: "jan.pomodoro" })).rejects.toThrow(/Pomodoro 0.9.0, not 1.0.0/);
  });

  it("refuses a download that asks for or adds other things than the index says", async () => {
    const tgz = pluginTgz({ ...manifest(), cmd: { ...manifest().cmd, permissions: ["agents", "terminals"] } });
    await expect(store({ url: writeIndex([entryFor(tgz)], [], "p.json") }).s.install({ id: "jan.pomodoro" })).rejects.toThrow(/asks for or adds other things than the community index says/);
    const windows = { windows: [{ name: "w", title: "Pomodoro", role: "widget" }] };
    const withView = (m: object) => pluginTgz(m, { "dist/view.js": "" });
    const tgz2 = withView({ ...manifest(), cmd: { ...manifest().cmd, view: "dist/view.js", contributes: windows } });
    const summary = (role: string) => ({ contributes: { windows: [{ title: "Pomodoro", role }], commands: [], settings: [] } });
    await expect(store({ url: writeIndex([entryFor(tgz2, summary("window"))], [], "w.json"), stateDir: path.join(tmp, "s3") }).s.install({ id: "jan.pomodoro" })).rejects.toThrow(/other things than the community index says/);
    expect(await store({ url: writeIndex([entryFor(tgz2, summary("widget"))], [], "ok.json"), stateDir: path.join(tmp, "s4") }).s.install({ id: "jan.pomodoro" })).toMatchObject({ id: "jan.pomodoro" });
  });

  it("refuses a plugin missing a file its package.json names (an icon)", async () => {
    const tgz = pluginTgz({ ...manifest(), cmd: { ...manifest().cmd, icon: "icon.svg" } });
    const f = path.join(tmp, "noicon.tgz");
    fs.writeFileSync(f, tgz);
    await expect(store().s.install({ path: f })).rejects.toThrow(/is missing icon\.svg/);
  });

  it("refuses an incompatible API, a blocked plugin and an id the index lacks", async () => {
    const tgz = pluginTgz(manifest("jan.pomodoro", "1.0.0", "^2.0.0"));
    const { s } = store({ url: writeIndex([entryFor(tgz, { api: "^2.0.0" })], [{ id: "jan.evil", reason: "It sends your files away." }]) });
    await expect(s.install({ id: "jan.pomodoro" })).rejects.toThrow(/needs plugin API \^2.0.0, and this cmd has 1.0.0/);
    await expect(s.install({ id: "jan.nope" })).rejects.toThrow(/isn't in the community index/);
    const evil = path.join(tmp, "evil.tgz");
    fs.writeFileSync(evil, pluginTgz(manifest("jan.evil")));
    await expect(s.install({ path: evil })).rejects.toThrow(/is blocked: It sends your files away/);
    // Local installs check the API too.
    const local = path.join(tmp, "v2.tgz");
    fs.writeFileSync(local, tgz);
    await expect(s.install({ path: local })).rejects.toThrow(/Update cmd to install it/);
  });

  it("refuses unsafe and oversize archives without leaving anything", async () => {
    const { s } = store({ limits: { download: 64 * 1024 } });
    const traversal = path.join(tmp, "t.tgz");
    fs.writeFileSync(traversal, rawTgz(rawEntry("package/package.json", "0", Buffer.from(JSON.stringify(manifest()))), rawEntry("package/../../../x.js", "0", Buffer.from("x"))));
    await expect(s.install({ path: traversal })).rejects.toMatchObject({ code: "unsafe" });
    const link = path.join(tmp, "l.tgz");
    fs.writeFileSync(link, rawTgz(rawEntry("package/package.json", "0", Buffer.from(JSON.stringify(manifest()))), rawEntry("package/dist", "2", Buffer.alloc(0), "/")));
    await expect(s.install({ path: link })).rejects.toThrow(/has a link/);
    const big = path.join(tmp, "big.tgz");
    fs.writeFileSync(big, Buffer.alloc(100 * 1024));
    await expect(s.install({ path: big })).rejects.toMatchObject({ code: "too-large" });
    // Over the cap while downloading too, whatever the server says.
    const server = http.createServer((_q, res) => res.end(Buffer.alloc(200 * 1024)));
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    try {
      await expect(s.install({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}/p.tgz` })).rejects.toThrow(/over 0 MB|more than cmd downloads/);
    } finally {
      server.close();
    }
    expect(fs.readdirSync(path.join(tmp, "plugins"))).toEqual([]);
  });

  it("installs from a URL with its sha256, and from a folder (its shipped files only)", async () => {
    const tgz = pluginTgz();
    const f = path.join(tmp, "p.tgz");
    fs.writeFileSync(f, tgz);
    const { s } = store();
    await expect(s.install({ url: pathToFileURL(f).href, sha256: "a".repeat(64) })).rejects.toThrow(/doesn't match the sha256/);
    expect((await s.install({ url: pathToFileURL(f).href, sha256: sha256(tgz) })).version).toBe("1.0.0");
    const dir = path.join(tmp, "dev");
    fs.mkdirSync(path.join(dir, "dist"), { recursive: true });
    fs.mkdirSync(path.join(dir, "src"));
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(manifest("jan.dev")));
    fs.writeFileSync(path.join(dir, "dist", "main.js"), "export default {}");
    fs.writeFileSync(path.join(dir, "src", "main.ts"), "secret sources");
    const r = await s.install({ path: dir });
    expect(fs.readdirSync(r.path).sort()).toEqual(["dist", "package.json"]);
    await expect(s.install({ path: path.join(tmp, "nope") })).rejects.toThrow(/isn't there/);
  });

  it("refuses a plugin whose package.json is broken or whose files aren't built", async () => {
    const { s } = store();
    const f = path.join(tmp, "x.tgz");
    fs.writeFileSync(f, packTgz([{ path: "package.json", data: Buffer.from(JSON.stringify({ name: "x", version: "1" })) }]));
    await expect(s.install({ path: f })).rejects.toThrow(/package.json has problems/);
    fs.writeFileSync(f, packTgz([{ path: "package.json", data: Buffer.from(JSON.stringify(manifest())) }]));
    await expect(s.install({ path: f })).rejects.toThrow(/is missing dist\/main.js/);
  });

  it("updates in one move, keeping the old version until the new one is in place", async () => {
    const v1 = pluginTgz(manifest("jan.pomodoro", "1.0.0"), { "dist/old.js": "old" });
    const url = writeIndex([entryFor(v1)]);
    const { s, changes } = store({ url });
    await s.install({ id: "jan.pomodoro" });
    await expect(s.update("jan.pomodoro")).rejects.toMatchObject({ code: "up-to-date" });
    expect(s.updatesFor(s.installed())).toEqual({});
    const v2 = pluginTgz(manifest("jan.pomodoro", "1.1.0"));
    fs.writeFileSync(new URL(url), JSON.stringify({ version: 1, plugins: [entryFor(v2, { version: "1.1.0" })], blocked: [] }));
    await s.list({ refresh: true });
    expect(s.updatesFor(s.installed())).toEqual({ "jan.pomodoro": { version: "1.1.0", permissions: [] } });
    // A broken new version leaves the old one alone.
    const broken = pluginTgz(manifest("jan.pomodoro", "1.1.0"));
    fs.writeFileSync(new URL(url), JSON.stringify({ version: 1, plugins: [{ ...entryFor(v2, { version: "1.1.0" }), sha256: sha256(Buffer.from("x")) }], blocked: [] }));
    await s.list({ refresh: true });
    await expect(s.update("jan.pomodoro")).rejects.toThrow(/doesn't match/);
    expect(s.installed()[0]!.version).toBe("1.0.0");
    void broken;
    fs.writeFileSync(new URL(url), JSON.stringify({ version: 1, plugins: [entryFor(v2, { version: "1.1.0" })], blocked: [] }));
    await s.list({ refresh: true });
    const r = await s.update("jan.pomodoro");
    expect(r.version).toBe("1.1.0");
    expect(fs.existsSync(path.join(r.path, "dist", "old.js"))).toBe(false);
    expect(fs.readdirSync(path.join(tmp, "plugins"))).toEqual(["jan.pomodoro"]);
    expect(changes()).toBe(2);
  });

  it("uninstalls: the folder goes, the host rescans", async () => {
    const f = path.join(tmp, "p.tgz");
    fs.writeFileSync(f, pluginTgz());
    const { s, changes } = store();
    await s.install({ path: f });
    await s.uninstall("jan.pomodoro");
    expect(fs.readdirSync(path.join(tmp, "plugins"))).toEqual([]);
    expect(changes()).toBe(2);
    await expect(s.uninstall("jan.pomodoro")).rejects.toThrow(/isn't installed/);
    await expect(s.uninstall("../etc")).rejects.toThrow(/isn't installed/);
  });
});
