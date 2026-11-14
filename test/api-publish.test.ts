// The plugin API's npm package as an author gets it (scripts/api-pack.mjs, `pnpm api:pack`): only
// declarations, the few pure .js, README, LICENSE, CHANGELOG and package.json; its version is
// API_VERSION; installed under the alias @cmd/api into a plugin scaffolded by `cmd plugin new`, the
// plugin type-checks without skipLibCheck against those declarations (IconName a real union) and
// builds with the template's build.mjs. Offline: the package installs from its folder, and the
// template's other devDependencies are linked from the workspace.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API_VERSION } from "../packages/api/src/version.ts";
import { newPlugin, pluginTsconfig } from "../packages/cli/src/plugins.ts";

const root = path.join(import.meta.dirname, "..");
const tsc = path.join(path.dirname(createRequire(path.join(root, "package.json")).resolve("typescript/package.json")), "bin/tsc");
const fromWorkspace = (from: string, name: string) => path.dirname(createRequire(path.join(root, from, "package.json")).resolve(`${name}/package.json`));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cmd-api-publish-")));
const publish = path.join(tmp, "publish");
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

beforeAll(() => {
  execFileSync(process.execPath, [path.join(root, "scripts/api-pack.mjs"), "--out", publish], { stdio: "pipe" });
}, 60_000);

const run = (cmd: string, args: string[], cwd: string) => spawnSync(cmd, args, { cwd, encoding: "utf8", env: { ...process.env, npm_config_update_notifier: "false" } });
/** tsc on a project; its errors, and the files it read (relative to the project, or absolute outside it). */
function check(dir: string, config = "tsconfig.json") {
  const r = run(process.execPath, [tsc, "-p", config, "--skipLibCheck", "false", "--listFiles"], dir);
  const lines = r.stdout.trim().split("\n");
  return { errors: lines.filter((l) => /error TS/.test(l)), files: lines.filter((l) => l.startsWith("/")).map((f) => (f.startsWith(dir) ? path.relative(dir, f) : f)) };
}

describe("@endtime-instruments/cmd-api", () => {
  it("packs only declarations, the pure entries' .js, README, LICENSE, CHANGELOG and package.json", () => {
    const r = run("npm", ["pack", "--dry-run", "--json"], publish);
    expect(r.status, r.stderr).toBe(0);
    const files = (JSON.parse(r.stdout) as { files: { path: string }[] }[])[0]!.files.map((f) => f.path).sort();
    const dts = files.filter((f) => f.endsWith(".d.ts"));
    expect(files).toEqual([...dts, "CHANGELOG.md", "LICENSE", "README.md", "index.js", "package.json", "tokens.js", "view.js"].sort());
    expect(dts).toEqual(expect.arrayContaining(["index.d.ts", "view.d.ts", "react.d.ts", "ui.d.ts", "tokens.d.ts"]));
    for (const f of dts) for (const m of fs.readFileSync(path.join(publish, f), "utf8").matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)) expect(m[1], f).toMatch(/^(react|\.\/[\w.-]+\.js)$/);
    const pkg = JSON.parse(fs.readFileSync(path.join(publish, "package.json"), "utf8"));
    expect(pkg).toMatchObject({ name: "@endtime-instruments/cmd-api", version: API_VERSION, license: "MIT", sideEffects: false, publishConfig: { access: "public" } });
    expect(pkg.exports["./ui"]).toEqual({ types: "./ui.d.ts" }); // the kit is the host's: no module
    expect(fs.readFileSync(path.join(publish, "CHANGELOG.md"), "utf8")).toContain(`## ${API_VERSION}`);
    expect(fs.readFileSync(path.join(publish, "README.md"), "utf8")).not.toMatch(/\]\(\.\.?\//);
  });

  it("types and builds a plugin from `cmd plugin new`, installed as @cmd/api", () => {
    const dir = newPlugin("hello", { cwd: tmp, publisher: "test" });
    const pkgFile = path.join(dir, "package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
    expect(pkg.devDependencies["@cmd/api"]).toBe(`npm:@endtime-instruments/cmd-api@^${API_VERSION}`);
    // Every entry is used (tokens here); IconName is a real union: a name that isn't an icon is an error (an unused @ts-expect-error otherwise).
    fs.writeFileSync(path.join(dir, "src/icons.ts"), `import type { IconName } from "@cmd/api/ui";\nimport { token } from "@cmd/api/tokens";\nexport const accent: string = token("--accent");\nexport const good: IconName = "timer";\n// @ts-expect-error: not an icon\nexport const bad: IconName = "definitely-not-an-icon";\n`);
    fs.mkdirSync(path.join(dir, "node_modules/@types"), { recursive: true });
    fs.symlinkSync(fromWorkspace("packages/api", "@types/react"), path.join(dir, "node_modules/@types/react"));

    // Before `npm install`: tsconfig's `paths` fall back to the cmd's own declarations (here: the packed ones).
    fs.writeFileSync(path.join(dir, "tsconfig.json"), pluginTsconfig(publish));
    const before = check(dir);
    expect(before.errors).toEqual([]);
    expect(before.files).toContain(path.join(publish, "ui.d.ts"));

    // Installed under the alias (the folder as the registry would serve it), with no network.
    fs.writeFileSync(pkgFile, JSON.stringify({ ...pkg, devDependencies: { "@cmd/api": `file:${publish}` } }));
    const install = run("npm", ["install", "--offline", "--install-links", "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock"], dir);
    expect(install.status, install.stderr).toBe(0);
    fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2));
    for (const name of ["@types/react"]) if (!fs.existsSync(path.join(dir, "node_modules", name))) fs.symlinkSync(fromWorkspace("packages/api", name), path.join(dir, "node_modules", name));
    fs.symlinkSync(fromWorkspace("apps/relay", "esbuild"), path.join(dir, "node_modules/esbuild"));
    const after = check(dir);
    expect(after.errors).toEqual([]);
    const api = after.files.filter((f) => /@cmd\/api|packages\/api|publish\//.test(f));
    expect(api.sort()).toEqual(["index.d.ts", "icons.gen.d.ts", "react.d.ts", "tokens.d.ts", "ui-window.d.ts", "ui.d.ts", "version.d.ts", "view.d.ts"].map((f) => `node_modules/@cmd/api/${f}`).sort());
    // Without `paths`, through the package's exports.
    fs.writeFileSync(path.join(dir, "tsconfig.exports.json"), JSON.stringify({ extends: "./tsconfig.json", compilerOptions: { paths: {} } }));
    expect(check(dir, "tsconfig.exports.json").errors).toEqual([]);

    const build = run(process.execPath, ["build.mjs"], dir);
    expect(build.status, build.stderr).toBe(0);
    expect(fs.readFileSync(path.join(dir, "dist/main.js"), "utf8")).toMatch(/from "@cmd\/api"/);
    expect(fs.readFileSync(path.join(dir, "dist/view.js"), "utf8")).toMatch(/from "@cmd\/api\/ui"/);

    // The pure entries load in Node (a plugin's own tests); the host's are types only.
    const node = run(process.execPath, ["--input-type=module", "-e", `import { definePlugin, API_VERSION } from "@cmd/api"; import { defineView } from "@cmd/api/view"; import { token } from "@cmd/api/tokens"; const p = {}; console.log(definePlugin(p) === p && defineView(p) === p, API_VERSION, token("--accent"));`], dir);
    expect(node.stdout.trim()).toBe(`true ${API_VERSION} var(--accent)`);
  }, 60_000);
});
