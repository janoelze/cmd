// Your themes through the themes feature (themes/feature.ts, store.ts): listed from the themes
// home (a broken file with its error, a built-in's id refused), watched (themes.changed when a file
// is saved by hand), installed from the community index (a file: index, sha256, id and appearance
// checked), from a file and from a URL with its sha256, uninstalled, and blocked by the index.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RPC_CODES, type UserTheme } from "@cmd/protocol";
import { sha256 } from "../src/plugins/archive.ts";
import { rig, tempDir, type Rig } from "./plugin-fixtures.ts";

const SUNRISE = fs.readFileSync(path.join(import.meta.dirname, "../../../apps/desktop/test/fixtures/themes/test.sunrise.json"));
const theme = JSON.parse(SUNRISE.toString("utf8")) as Record<string, unknown>;

let r: Rig;
let home: string;
beforeEach(() => {
  home = path.join(tempDir("themes"), "themes");
  vi.stubEnv("CMD_THEMES_HOME", home);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await r?.core.close();
});

const changes = () => r.events.filter((e) => e.type === "themes.changed").map((e) => (e.themes as UserTheme[]).map((t) => t.id));
const until = async (fn: () => boolean, ms = 10_000) => {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((res) => setTimeout(res, 20));
  }
};

/** An index on disk offering the Sunrise theme (`bytes` as its file), with this blocklist; CMD_PLUGINS_INDEX names it (read when the store is made). */
function serve(dir: string, o: { bytes?: Buffer; entry?: object; blocked?: object[] } = {}) {
  const bytes = o.bytes ?? SUNRISE;
  const asset = path.join(dir, "test.sunrise.json");
  fs.writeFileSync(asset, bytes);
  const t = theme as { colors: Record<string, string>; terminal: Record<string, string> };
  const entry = {
    id: "test.sunrise",
    title: "Sunrise",
    author: "Jan",
    description: "A warm light theme.",
    appearance: "light",
    repo: "https://github.com/jan/sunrise",
    version: "1.0.0",
    asset: pathToFileURL(asset).href,
    sha256: sha256(bytes),
    preview: { background: t.colors.well, foreground: t.terminal.foreground, accent: t.colors.accent, colors: [] },
    ...o.entry,
  };
  const index = path.join(dir, "index.json");
  fs.writeFileSync(index, JSON.stringify({ version: 1, plugins: [], themes: [entry], blocked: o.blocked ?? [] }));
  vi.stubEnv("CMD_PLUGINS_INDEX", pathToFileURL(index).href);
}

describe("themes.*", () => {
  it("installs from the index, lists, and uninstalls", async () => {
    r = rig();
    const web = tempDir("themes-web");
    serve(web);
    expect(await r.core.call("themes.list", {})).toEqual({ home, themes: [] });

    const reg = await r.core.call("themes.registry", { refresh: true });
    expect(reg.entries.map((e) => e.id)).toEqual(["test.sunrise"]);
    expect(reg.fetchedAt).not.toBeNull();
    // One index: plugins.registry reads the same copy and lists no themes as plugins.
    expect((await r.core.call("plugins.registry", {})).entries).toEqual([]);

    expect(await r.core.call("themes.install", { id: "test.sunrise" })).toMatchObject({ id: "test.sunrise", theme: { title: "Sunrise", appearance: "light" } });
    expect(fs.readFileSync(path.join(home, "test.sunrise.json"))).toEqual(SUNRISE);
    expect((await r.core.call("themes.list", {})).themes).toMatchObject([{ id: "test.sunrise", path: path.join(home, "test.sunrise.json"), theme: { id: "test.sunrise" } }]);
    expect(changes().at(-1)).toEqual(["test.sunrise"]);

    await r.core.call("themes.uninstall", { id: "test.sunrise" });
    expect(fs.existsSync(path.join(home, "test.sunrise.json"))).toBe(false);
    expect(changes().at(-1)).toEqual([]);
    await expect(r.core.call("themes.uninstall", { id: "test.sunrise" })).rejects.toMatchObject({ code: RPC_CODES.notFound });
    await expect(r.core.call("themes.uninstall", { id: "../../x" })).rejects.toMatchObject({ code: RPC_CODES.notFound });
    await expect(r.core.call("themes.install", { id: "jan.nothing" })).rejects.toMatchObject({ code: RPC_CODES.notFound });
  });

  it("refuses a download that isn't what the index says", async () => {
    r = rig();
    const web = tempDir("themes-web");
    serve(web, { entry: { sha256: "0".repeat(64) } });
    await expect(r.core.call("themes.install", { id: "test.sunrise" })).rejects.toThrow(/doesn't match the community index/);
    serve(web, { entry: { appearance: "dark" } });
    await r.core.call("themes.registry", { refresh: true });
    await expect(r.core.call("themes.install", { id: "test.sunrise" })).rejects.toThrow(/a light theme, not dark/);
    const other = Buffer.from(JSON.stringify({ ...theme, id: "test.dusk" }));
    serve(web, { bytes: other });
    await r.core.call("themes.registry", { refresh: true });
    await expect(r.core.call("themes.install", { id: "test.sunrise" })).rejects.toThrow(/is test\.dusk, not test\.sunrise/);
    const hostile = Buffer.from(JSON.stringify({ ...theme, colors: { ...(theme.colors as object), bg: "url(https://evil.example)" } }));
    serve(web, { bytes: hostile });
    await r.core.call("themes.registry", { refresh: true });
    await expect(r.core.call("themes.install", { id: "test.sunrise" })).rejects.toThrow(/isn't a theme cmd can use: colors\.bg: must be a colour/);
    const huge = Buffer.concat([SUNRISE, Buffer.alloc(300 * 1024, " ")]);
    serve(web, { bytes: huge });
    await r.core.call("themes.registry", { refresh: true });
    await expect(r.core.call("themes.install", { id: "test.sunrise" })).rejects.toThrow(/over 256 KB/);
    expect(fs.existsSync(home) ? fs.readdirSync(home) : []).toEqual([]);
  });

  it("installs a file from this Mac and a URL with its sha256, never a built-in's id", async () => {
    r = rig();
    const dir = tempDir("themes-src");
    const file = path.join(dir, "mine.json");
    fs.writeFileSync(file, SUNRISE);
    expect(await r.core.call("themes.install", { path: file })).toMatchObject({ id: "test.sunrise" });
    await r.core.call("themes.uninstall", { id: "test.sunrise" });
    const url = pathToFileURL(file).href;
    await expect(r.core.call("themes.install", { url, sha256: "0".repeat(64) })).rejects.toThrow(/doesn't match the sha256 given/);
    expect(await r.core.call("themes.install", { url, sha256: sha256(SUNRISE) })).toMatchObject({ id: "test.sunrise" });
    await expect(r.core.call("themes.install", { url: "http://example.com/x.json", sha256: sha256(SUNRISE) })).rejects.toMatchObject({ code: RPC_CODES.unavailable });
    fs.writeFileSync(file, JSON.stringify({ ...theme, id: "nord" }));
    await expect(r.core.call("themes.install", { path: file })).rejects.toThrow(/comes with cmd/);
  });

  it("lists a broken file, one named for another id and one with a built-in's id with why, and follows edits by hand", async () => {
    r = rig();
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, "broken.json"), "{ not json");
    fs.writeFileSync(path.join(home, "dracula.json"), JSON.stringify({ ...theme, id: "dracula" }));
    fs.writeFileSync(path.join(home, "other.json"), SUNRISE);
    fs.writeFileSync(path.join(home, "notes.txt"), "not a theme");
    const l = (await r.core.call("themes.list", {})).themes;
    expect(l.map((t) => [t.id, !!t.theme, t.error])).toEqual([
      ["broken", false, expect.stringMatching(/isn't valid JSON/)],
      ["dracula", true, expect.stringMatching(/comes with cmd/)],
      ["other", true, "Its id is “test.sunrise”, so name the file test.sunrise.json."],
    ]);

    // Installing starts the watch, as the startup job does in a core with a state dir.
    const src = path.join(tempDir("themes-src"), "x.json");
    fs.writeFileSync(src, JSON.stringify({ ...theme, id: "test.dusk" }));
    await r.core.call("themes.install", { path: src });
    fs.writeFileSync(path.join(home, "test.sunrise.json"), SUNRISE);
    await until(() => changes().some((c) => c.includes("test.sunrise")));
    fs.writeFileSync(path.join(home, "test.sunrise.json"), JSON.stringify({ ...theme, title: "Sunrise 2" }));
    await until(() => r.events.some((e) => e.type === "themes.changed" && (e.themes as UserTheme[]).some((t) => t.theme?.title === "Sunrise 2")));
  }, 30_000);

  it("turns off an installed theme the index blocks, and refuses to install it", async () => {
    r = rig();
    const web = tempDir("themes-web");
    serve(web);
    await r.core.call("themes.install", { id: "test.sunrise" });
    serve(web, { blocked: [{ kind: "theme", id: "test.sunrise", reason: "It hides the cursor." }] });
    await r.core.call("themes.registry", { refresh: true });
    expect((await r.core.call("themes.list", {})).themes).toMatchObject([{ id: "test.sunrise", blocked: "It hides the cursor." }]);
    expect(r.events.filter((e) => e.type === "themes.changed").at(-1)).toMatchObject({ themes: [{ blocked: "It hides the cursor." }] });
    await r.core.call("themes.uninstall", { id: "test.sunrise" });
    await expect(r.core.call("themes.install", { id: "test.sunrise" })).rejects.toMatchObject({ code: RPC_CODES.denied, message: expect.stringMatching(/blocked: It hides the cursor/) });
    // A plugin's block of the same id isn't a theme's.
    serve(web, { blocked: [{ id: "test.sunrise", reason: "A plugin." }] });
    await r.core.call("themes.registry", { refresh: true });
    expect(await r.core.call("themes.install", { id: "test.sunrise" })).toMatchObject({ id: "test.sunrise" });
  });
});
