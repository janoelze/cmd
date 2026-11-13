// The community index's template (registry/): its vendored parser and archive reader are the
// app's own (scripts/registry-vendor.mjs), builtin.json is current (scripts/plugins-catalog.mjs),
// the schema names the permissions cmd knows, and scripts/validate.mjs passes a good index and
// names each problem of a bad one: sha256, id, version, permissions, contributions, order.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { PLUGIN_PERMISSIONS } from "../packages/protocol/src/index.ts";
import { packTgz, sha256 } from "../packages/core/src/plugins/archive.ts";
// @ts-expect-error: a plain .mjs script, no types
import { SOURCES, vendored } from "../scripts/registry-vendor.mjs";
// @ts-expect-error: a plain .mjs script, no types
import { catalog, OUT, render } from "../scripts/plugins-catalog.mjs";

const root = path.join(import.meta.dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-registry-test-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("registry template", () => {
  it("vendors the app's own parser and archive reader (node scripts/registry-vendor.mjs when stale)", () => {
    const want = vendored() as Record<string, string>;
    expect(Object.keys(want).sort()).toEqual((Object.values(SOURCES) as string[]).sort());
    for (const [name, text] of Object.entries(want)) expect(fs.readFileSync(path.join(root, "registry/scripts/vendor", name), "utf8"), `registry/scripts/vendor/${name} is stale: node scripts/registry-vendor.mjs`).toBe(text);
  });

  it("has a current builtin.json (node scripts/plugins-catalog.mjs when stale)", async () => {
    const c = await catalog();
    expect(fs.readFileSync(OUT, "utf8"), "registry/builtin.json is stale: node scripts/plugins-catalog.mjs").toBe(render(c));
    const terminal = c.plugins.find((p: { id: string }) => p.id === "terminal");
    expect(terminal).toMatchObject({ kind: "core", title: "Terminal", widgets: [], commands: [] });
    expect(c.plugins.some((p: { id: string; kind: string; widgets: string[] }) => p.kind === "core" && p.widgets.length)).toBe(true);
  });

  it("ships an empty index and a schema with cmd's permissions", () => {
    expect(JSON.parse(fs.readFileSync(path.join(root, "registry/index.json"), "utf8"))).toMatchObject({ version: 1, plugins: [], blocked: [] });
    const schema = JSON.parse(fs.readFileSync(path.join(root, "registry/schema.json"), "utf8"));
    expect(schema.$defs.entry.properties.permissions.items.enum).toEqual(Object.keys(PLUGIN_PERMISSIONS));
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
  const entry = { id: "jan.pomodoro", title: "Pomodoro", description: "A timer.", author: "Jan", repo: "https://github.com/jan/pomodoro", icon: "timer", version: "1.0.0", api: "^1.0.0", asset: pathToFileURL(asset).href, sha256: sha256(tgz), permissions: ["agents"], contributes: { windows: [], commands: ["Start Pomodoro"], settings: [], themes: [] } };

  let n = 0;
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

  it("names a broken index, a bad entry, the order, and refuses non-https assets in CI", () => {
    expect(run("{").out).toMatch(/isn't valid JSON/);
    expect(run({ version: 2, plugins: [] }).out).toMatch(/isn't an index version/);
    const bad = run(index({ ...entry, sha256: "XYZ" }), "--offline");
    expect(bad.out).toContain("plugins[0].sha256: must be 64 lowercase hex digits");
    expect(bad.code).toBe(1);
    expect(run(index({ ...entry, id: "jan.zz" }, { ...entry, id: "jan.aa" }), "--offline").out).toContain("keep the entries sorted by id");
    const strict = spawnSync(process.execPath, [path.join(root, "registry/scripts/validate.mjs"), "--index", run(index(entry)).file], { encoding: "utf8" });
    expect(strict.stderr).toContain("asset must be an https URL");
  });

  it("checks only new or changed releases against a base, and never lets a released asset change", () => {
    const base = run(index({ ...entry, sha256: "0".repeat(64) })).file;
    // Unchanged entries aren't downloaded: the base already had this (wrong) sha256.
    expect(run(index({ ...entry, sha256: "0".repeat(64) }), "--base", base).out).toContain("0 releases checked");
    const moved = run(index(entry), "--base", base);
    expect(moved.out).toContain("a released version's asset can't change");
    expect(moved.code).toBe(1);
  });
});
