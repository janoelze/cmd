// The store wired into the plugins feature (plugins/feature.ts), through the RPC handlers: the
// community index read (its updates and blocklist reach plugins.list), install from the index
// (a .tgz served over file:) → listed and active, its core half answering → update to the
// index's newer version → uninstall; refusals as RPC errors; only installed plugins uninstall.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RPC_CODES } from "@cmd/protocol";
import { packTgz, sha256 } from "../src/plugins/archive.ts";
import { rig, startPlugins, tempDir, writePlugin, type Rig } from "./plugin-fixtures.ts";

let r: Rig;
afterEach(async () => {
  vi.unstubAllEnvs();
  await r?.core.close();
});

const ID = "jan.pomodoro";

/** The plugin's release .tgz at `version`: a core half that answers "version". */
const release = (version: string) =>
  packTgz([
    { path: "package.json", data: Buffer.from(JSON.stringify({ name: "pomodoro", version, engines: { cmd: "^1.0.0" }, cmd: { id: ID, title: "Pomodoro", main: "dist/main.js" } })) },
    { path: "dist/main.js", data: Buffer.from(`export default { activate(cmd) { cmd.rpc.handle("version", () => "${version}"); } };`) },
  ]);

/** An index on disk offering these versions (the last is the entry), with this blocklist; CMD_PLUGINS_INDEX names it (read when the store is made: call before the first plugins.* store call). */
function serve(dir: string, version: string, blocked: object[] = []) {
  const tgz = release(version);
  const asset = path.join(dir, `pomodoro-${version}.tgz`);
  fs.writeFileSync(asset, tgz);
  const entry = { id: ID, title: "Pomodoro", description: "A pomodoro timer.", author: "Jan", repo: "https://github.com/jan/pomodoro", version, api: "^1.0.0", asset: pathToFileURL(asset).href, sha256: sha256(tgz), permissions: [] };
  const index = path.join(dir, "index.json");
  fs.writeFileSync(index, JSON.stringify({ version: 1, plugins: [entry], blocked }));
  vi.stubEnv("CMD_PLUGINS_INDEX", pathToFileURL(index).href);
}

const info = (id = ID) => r.core.plugins.list().find((p) => p.id === id);

describe("the store through plugins.*", () => {
  it("installs from the index, updates, and uninstalls", async () => {
    r = rig();
    const web = tempDir("plugins-web");
    await startPlugins(r);
    serve(web, "1.0.0");

    const list = await r.core.call("plugins.registry", { refresh: true });
    expect(list.entries.map((e) => e.id)).toEqual([ID]);
    expect(list.fetchedAt).not.toBeNull();

    expect(await r.core.call("plugins.install", { id: ID })).toMatchObject({ id: ID, version: "1.0.0", source: "installed", state: "active" });
    expect(fs.existsSync(path.join(r.home, ID, "dist/main.js"))).toBe(true);
    expect(await r.core.call("plugins.call", { plugin: ID, method: "version", params: {} })).toBe("1.0.0");
    expect(info()!.update).toBeUndefined();

    // A newer release: plugins.list says so once the index is read, and update installs it.
    serve(web, "1.1.0");
    await r.core.call("plugins.registry", { refresh: true });
    expect(info()!.update).toEqual({ version: "1.1.0", permissions: [] });
    expect(await r.core.call("plugins.update", { id: ID })).toMatchObject({ version: "1.1.0", state: "active" });
    expect(info()!.update).toBeUndefined();
    expect(await r.core.call("plugins.call", { plugin: ID, method: "version", params: {} })).toBe("1.1.0");
    await expect(r.core.call("plugins.update", { id: ID })).rejects.toMatchObject({ code: RPC_CODES.conflict });

    await r.core.call("plugins.uninstall", { id: ID });
    expect(info()).toBeUndefined();
    expect(fs.existsSync(path.join(r.home, ID))).toBe(false);
    await expect(r.core.call("plugins.uninstall", { id: ID })).rejects.toMatchObject({ code: RPC_CODES.notFound });
  });

  it("turns off an installed plugin the index blocks, and refuses to install it", async () => {
    r = rig();
    const web = tempDir("plugins-web");
    await startPlugins(r);
    serve(web, "1.0.0");
    await r.core.call("plugins.install", { id: ID });
    expect(info()!.state).toBe("active");

    serve(web, "1.0.0", [{ id: ID, reason: "It sends your files somewhere." }]);
    await r.core.call("plugins.registry", { refresh: true });
    expect(info()).toMatchObject({ state: "blocked", error: "It sends your files somewhere." });
    await expect(r.core.call("plugins.call", { plugin: ID, method: "version", params: {} })).rejects.toThrow();

    await r.core.call("plugins.uninstall", { id: ID });
    await expect(r.core.call("plugins.install", { id: ID })).rejects.toMatchObject({ code: RPC_CODES.denied, message: expect.stringMatching(/is blocked: It sends your files somewhere\./) });
  });

  it("installs a .tgz from this Mac, and uninstalls only what was installed", async () => {
    r = rig();
    writePlugin(r.builtin, "cmd.builtin");
    const linked = writePlugin(tempDir("linked"), "jan.linked");
    await startPlugins(r);
    await r.core.call("plugins.link", { path: linked });

    const tgz = path.join(tempDir("plugins-tgz"), "pomodoro.tgz");
    fs.writeFileSync(tgz, release("2.0.0"));
    expect(await r.core.call("plugins.install", { path: tgz })).toMatchObject({ id: ID, version: "2.0.0", source: "installed", state: "active" });

    await expect(r.core.call("plugins.uninstall", { id: "cmd.builtin" })).rejects.toMatchObject({ code: RPC_CODES.denied, message: expect.stringMatching(/comes with cmd/) });
    await expect(r.core.call("plugins.uninstall", { id: "jan.linked" })).rejects.toMatchObject({ code: RPC_CODES.denied, message: expect.stringMatching(/unlink it instead/) });
    await expect(r.core.call("plugins.install", { path: path.join(tempDir("empty"), "nope.tgz") })).rejects.toMatchObject({ code: RPC_CODES.notFound });
  });

  it("refuses to install a plugin of cmd's own publisher, by id, from a folder or a .tgz", async () => {
    r = rig();
    writePlugin(r.builtin, "cmd.thing", { folder: "thing" });
    await startPlugins(r);
    const impostor = writePlugin(tempDir("impostor"), "cmd.thing");
    await expect(r.core.call("plugins.install", { id: "cmd.thing" })).rejects.toMatchObject({ code: RPC_CODES.invalidParams, message: expect.stringMatching(/comes with cmd/) });
    await expect(r.core.call("plugins.install", { path: impostor })).rejects.toMatchObject({ code: RPC_CODES.invalidParams, message: expect.stringMatching(/a plugin that comes with cmd/) });
    const tgz = path.join(tempDir("impostor-tgz"), "thing.tgz");
    fs.writeFileSync(tgz, packTgz([{ path: "package.json", data: fs.readFileSync(path.join(impostor, "package.json")) }]));
    await expect(r.core.call("plugins.install", { path: tgz })).rejects.toMatchObject({ code: RPC_CODES.invalidParams });
    expect(fs.existsSync(path.join(r.home, "cmd.thing"))).toBe(false);
    expect(r.core.plugins.list().map((p) => [p.id, p.source])).toEqual([["cmd.thing", "builtin"]]);
  });
});
