// The community index's template (registry/): its vendored parser and archive reader are the
// app's own (scripts/registry-vendor.mjs), builtin.json is current (scripts/plugins-catalog.mjs),
// its CI checks a pull request with the target branch's scripts, and scripts/validate.mjs passes a
// good index and names each problem of a bad one: sha256, id, version, permissions, contributions, order.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { packTgz, sha256 } from "../packages/core/src/plugins/archive.ts";
// @ts-expect-error: a plain .mjs script, no types
import { SOURCES, vendored } from "../scripts/registry-vendor.mjs";
// @ts-expect-error: a plain .mjs script, no types
import { catalog, OUT, render, windowsCatalog, WINDOWS_OUT } from "../scripts/plugins-catalog.mjs";

const root = path.join(import.meta.dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-registry-test-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

let n = 0;

describe("registry template", () => {
  it("vendors the app's own parser and archive reader (node scripts/registry-vendor.mjs when stale)", () => {
    const want = vendored() as Record<string, string>;
    expect(Object.keys(want).sort()).toEqual((Object.values(SOURCES) as string[]).sort());
    for (const [name, text] of Object.entries(want)) expect(fs.readFileSync(path.join(root, "registry/scripts/vendor", name), "utf8"), `registry/scripts/vendor/${name} is stale: node scripts/registry-vendor.mjs`).toBe(text);
  });

  it("has a current builtin.json (node scripts/plugins-catalog.mjs when stale)", async () => {
    const c = await catalog();
    expect(fs.readFileSync(OUT, "utf8"), "website/plugins-builtin.json is stale: node scripts/plugins-catalog.mjs").toBe(render(c));
    // Only plugins: core windows are not in the catalogue (the product page lists them).
    const timer = c.plugins.find((p: { id: string }) => p.id === "cmd.timer");
    expect(timer).toMatchObject({ kind: "included", title: "Timer", windows: ["Timer"], commands: [] });
    expect(c.plugins.filter((p: { kind: string }) => p.kind !== "included")).toEqual([]);
    // Every plugin says what it is, for the catalogue.
    expect(c.plugins.filter((p: { description?: string }) => !p.description).map((p: { id: string }) => p.id)).toEqual([]);
  });

  it("has a current windows-builtin.json (node scripts/plugins-catalog.mjs when stale)", async () => {
    const c = await windowsCatalog();
    expect(fs.readFileSync(WINDOWS_OUT, "utf8"), "website/windows-builtin.json is stale: node scripts/plugins-catalog.mjs").toBe(render(c));
    expect(c.windows.find((w: { id: string }) => w.id === "terminal")).toMatchObject({ title: "Terminal" });
    // Every window type says what it is, for the product page.
    expect(c.windows.filter((w: { description?: string }) => !w.description).map((w: { id: string }) => w.id)).toEqual([]);
  });

  it("ships an empty index", () => {
    expect(JSON.parse(fs.readFileSync(path.join(root, "registry/index.json"), "utf8"))).toEqual({ version: 1, plugins: [], themes: [], blocked: [] });
  });

  it("checks a pull request with the target branch's scripts, and refuses one that changes the index and the checks", () => {
    const yml = fs.readFileSync(path.join(root, "registry/.github/workflows/validate.yml"), "utf8");
    expect(yml).toContain("ref: ${{ github.event.pull_request.base.sha }}");
    expect(yml).toContain("node base/scripts/validate.mjs --index pr/index.json --base base/index.json");
    expect(yml).not.toMatch(/node pr\/scripts\/validate\.mjs.*--index pr/);
    // The step that refuses both at once, run as CI runs it.
    const step = /run: \|\n((?:\s{10}.*\n)+)/.exec(yml)![1]!.replace(/^ {10}/gm, "").replace('"${{ github.event.pull_request.base.sha }}"', "base");
    const repo = path.join(tmp, "pr");
    const git = (...a: string[]) => spawnSync("git", ["-C", repo, ...a], { encoding: "utf8" });
    fs.mkdirSync(path.join(repo, "scripts"), { recursive: true });
    git("init", "-q");
    for (const [f, t] of [["index.json", "{}"], ["scripts/validate.mjs", "//"]] as const) fs.writeFileSync(path.join(repo, f), t);
    git("add", ".");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base");
    git("branch", "base");
    const change = (files: string[]) => {
      git("checkout", "-q", "-B", `pr-${n++}`, "base");
      for (const f of files) fs.appendFileSync(path.join(repo, f), " ");
      git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "change");
      return spawnSync("bash", ["-e", "-c", step], { cwd: repo, encoding: "utf8" }).status;
    };
    expect(change(["index.json"])).toBe(0);
    expect(change(["scripts/validate.mjs"])).toBe(0);
    expect(change(["index.json", "scripts/validate.mjs"])).toBe(1);
  });
});

describe("registry/scripts/validate.mjs", () => {
  const manifest = { name: "pomodoro", version: "1.0.0", description: "A timer.", engines: { cmd: "^1.0.0" }, cmd: { id: "jan.pomodoro", title: "Pomodoro", main: "dist/main.js", permissions: ["agents"], contributes: { commands: [{ name: "start", title: "Start Pomodoro" }] } } };
  const tgz = packTgz([
    { path: "package.json", data: Buffer.from(JSON.stringify(manifest)) },
    { path: "dist/main.js", data: Buffer.from("export default {}") },
  ]);
  const asset = path.join(tmp, "pomodoro-1.0.0.tgz");
  fs.writeFileSync(asset, tgz);
  const entry = { id: "jan.pomodoro", title: "Pomodoro", description: "A timer.", author: "Jan", repo: "https://github.com/jan/pomodoro", icon: "timer", version: "1.0.0", api: "^1.0.0", asset: pathToFileURL(asset).href, sha256: sha256(tgz), permissions: ["agents"], contributes: { windows: [], commands: ["Start Pomodoro"], settings: [] } };

  const run = (index: unknown, ...args: string[]) => {
    const f = path.join(tmp, `index-${n++}.json`);
    fs.writeFileSync(f, typeof index === "string" ? index : JSON.stringify(index));
    const r = spawnSync(process.execPath, [path.join(root, "registry/scripts/validate.mjs"), "--index", f, "--allow-local", ...args], { encoding: "utf8" });
    return { code: r.status, out: r.stdout + r.stderr, file: f };
  };
  const index = (...plugins: object[]) => ({ version: 1, plugins, blocked: [] });

  it("passes a good index, its release downloaded and checked", () => {
    const r = run(index(entry));
    expect(r.out).toContain("1 release checked");
    expect(r.code).toBe(0);
  });

  it("names a wrong sha256, id, version, permissions and contributions", () => {
    expect(run(index({ ...entry, sha256: "0".repeat(64) })).out).toMatch(/sha256 is [0-9a-f]{64}, not 0{64}/);
    const r = run(index({ ...entry, id: "jan.other", version: "1.0.1", permissions: [], contributes: { commands: [] } }));
    expect(r.code).toBe(1);
    expect(r.out).toContain("the asset is jan.pomodoro, not jan.other");
    expect(r.out).toContain("the asset is version 1.0.0, not 1.0.1");
    expect(r.out).toContain("the asset's permissions are [agents], the entry says []");
    expect(r.out).toContain("contributes.commands is [Start Pomodoro] in the asset, [] in the entry");
  });

  it("names a window whose role isn't the entry's", () => {
    const m = { ...manifest, cmd: { ...manifest.cmd, view: "dist/view.js", contributes: { windows: [{ name: "w", title: "Pomodoro", role: "widget" }] } } };
    const t = packTgz([
      { path: "package.json", data: Buffer.from(JSON.stringify(m)) },
      { path: "dist/main.js", data: Buffer.from("") },
      { path: "dist/view.js", data: Buffer.from("") },
    ]);
    const f = path.join(tmp, "windows.tgz");
    fs.writeFileSync(f, t);
    const e = { ...entry, asset: pathToFileURL(f).href, sha256: sha256(t), contributes: { windows: [{ title: "Pomodoro", role: "window" }], commands: [] } };
    expect(run(index(e)).out).toContain("contributes.windows is [Pomodoro (widget)] in the asset, [Pomodoro (window)] in the entry");
    expect(run(index({ ...e, contributes: { windows: [{ title: "Pomodoro", role: "widget" }], commands: [] } })).code).toBe(0);
  });

  it("names a broken index, a bad entry, the order, and refuses non-https assets in CI", () => {
    expect(run("{").out).toMatch(/isn't valid JSON/);
    expect(run({ version: 2, plugins: [] }).out).toMatch(/isn't an index version/);
    const bad = run(index({ ...entry, sha256: "XYZ" }), "--offline");
    expect(bad.out).toContain("plugins[0].sha256: must be 64 lowercase hex digits");
    expect(bad.code).toBe(1);
    expect(run(index({ ...entry, id: "jan.zz" }, { ...entry, id: "jan.aa" }), "--offline").out).toContain("keep the entries sorted by id");
    const strict = spawnSync(process.execPath, [path.join(root, "registry/scripts/validate.mjs"), "--index", run(index(entry)).file], { encoding: "utf8" });
    expect(strict.stderr).toContain("plugins[0].asset: must be an https URL");
  });

  it("checks only new or changed releases against a base, and never lets a released asset change", () => {
    const base = run(index({ ...entry, sha256: "0".repeat(64) })).file;
    // Unchanged entries aren't downloaded: the base already had this (wrong) sha256.
    expect(run(index({ ...entry, sha256: "0".repeat(64) }), "--base", base).out).toContain("0 releases checked");
    const moved = run(index(entry), "--base", base);
    expect(moved.out).toContain("a released version's asset can't change");
    expect(moved.code).toBe(1);
  });

  describe("themes", () => {
    const fixture = fs.readFileSync(path.join(root, "apps/desktop/test/fixtures/themes/test.sunrise.json"));
    const theme = JSON.parse(fixture.toString("utf8"));
    const file = path.join(tmp, "test.sunrise.json");
    fs.writeFileSync(file, fixture);
    const t = theme as { id: string; appearance: string; colors: Record<string, string>; terminal: Record<string, string> };
    const preview = { background: t.terminal.background ?? t.colors.well, foreground: t.terminal.foreground, accent: t.colors.accent, colors: ["red", "green", "yellow", "blue", "magenta", "cyan", "brightBlack", "white"].map((k) => t.terminal[k]) };
    const themeEntry = { id: "test.sunrise", title: "Sunrise", author: "Jan", description: "A warm light theme.", appearance: "light", repo: "https://github.com/jan/sunrise", version: "1.0.0", asset: pathToFileURL(file).href, sha256: sha256(fixture), preview };
    const themes = (...entries: object[]) => ({ version: 1, plugins: [], themes: entries, blocked: [] });

    it("passes a good theme entry, its file downloaded and checked", () => {
      const r = run(themes(themeEntry));
      expect(r.out).toContain("1 themes");
      expect(r.out).toContain("1 release checked");
      expect(r.code).toBe(0);
    });

    it("names a wrong sha256, id, appearance and preview", () => {
      expect(run(themes({ ...themeEntry, sha256: "0".repeat(64) })).out).toMatch(/the file's sha256 is [0-9a-f]{64}, not 0{64}/);
      const r = run(themes({ ...themeEntry, id: "test.dusk", appearance: "dark", preview: { ...preview, colors: [...preview.colors].reverse() } }));
      expect(r.code).toBe(1);
      expect(r.out).toContain("the file's id is test.sunrise, not test.dusk");
      expect(r.out).toContain("the file is a light theme, the entry says dark");
      expect(r.out).toContain("preview must be what the file gives");
    });

    it("names a file that isn't a theme, and an entry for a built-in's id", () => {
      const broken = path.join(tmp, "broken.json");
      const bytes = Buffer.from(JSON.stringify({ ...theme, colors: { ...theme.colors, bg: "url(https://x)" }, extra: 1 }));
      fs.writeFileSync(broken, bytes);
      const r = run(themes({ ...themeEntry, asset: pathToFileURL(broken).href, sha256: sha256(bytes) }));
      expect(r.out).toContain("colors.bg: must be a colour");
      expect(r.out).toContain("extra: isn't a field cmd knows");
      expect(run(themes({ ...themeEntry, id: "nord" }), "--offline").out).toContain(`themes[0].id: "nord" is the id of a theme that comes with cmd`);
      expect(run(themes({ ...themeEntry, id: "b.b" }, { ...themeEntry, id: "a.a" }), "--offline").out).toContain("themes: keep the entries sorted by id");
    });
  });
});
