// `cmd plugin new` and `cmd plugin pack`: a scaffolded plugin's manifest passes the parser, and a
// packed plugin's entry passes the index's and installs through the store (pack → install).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { API_VERSION } from "@cmd/api";
import { parsePluginManifest, parseRegistryIndex } from "@cmd/protocol";
import { createPluginStore } from "@cmd/core/plugins/store";
import { apiTypesDir, newPlugin, packPlugin, TEMPLATE_DIR } from "../src/plugins.ts";

let tmp: string;
beforeEach(() => void (tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-plugin-cli-"))));
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** Stand-ins for what `npm run build` makes. */
function build(dir: string) {
  fs.mkdirSync(path.join(dir, "dist"), { recursive: true });
  fs.writeFileSync(path.join(dir, "dist", "main.js"), "export default { activate() {} };\n");
  fs.writeFileSync(path.join(dir, "dist", "view.js"), "export default { activate() {} };\n");
}

describe("cmd plugin new", () => {
  it("scaffolds a plugin whose manifest is valid", () => {
    const dir = newPlugin("focus-timer", { cwd: tmp, publisher: "jan" });
    expect(dir).toBe(path.join(tmp, "focus-timer"));
    const files = fs.readdirSync(dir, { recursive: true }).map(String).sort();
    expect(files).toEqual([".gitignore", "README.md", "build.mjs", "package.json", "src", "src/main.ts", "src/view.tsx", "tsconfig.json"]);
    for (const f of files.filter((x) => x.includes("."))) expect(fs.readFileSync(path.join(dir, f), "utf8")).not.toMatch(/\{\{\w+\}\}/);
    const r = parsePluginManifest(JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")));
    expect(r.ok && r.value).toMatchObject({ id: "jan.focus-timer", name: "focus-timer", title: "Focus Timer", api: "^1.0.0" });
    // The bundle leaves cmd's own modules to cmd.
    expect(fs.readFileSync(path.join(dir, "build.mjs"), "utf8")).toContain(`"@cmd/api", "@cmd/api/*", "react", "react/jsx-runtime"`);
  });

  it("types @cmd/api from the npm package once installed, else from this cmd", () => {
    const dir = newPlugin("typed", { cwd: tmp, publisher: "jan" });
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    expect(pkg.devDependencies["@cmd/api"]).toBe(`npm:@endtime-instruments/cmd-api@^${API_VERSION}`);
    const text = fs.readFileSync(path.join(dir, "tsconfig.json"), "utf8");
    expect(text).toMatch(/^\/\/ @cmd\/api's types: the devDependency in node_modules once installed/);
    const config = JSON.parse(text.replace(/^\/\/.*$/gm, ""));
    const types = apiTypesDir();
    expect(types).toBe(path.resolve(import.meta.dirname, "../../api/src")); // a checkout: the sources
    // tsc tries each in order: the installed package first (packages/api/test/publish.test.ts builds against it).
    expect(config.compilerOptions.paths).toEqual({ "@cmd/api": ["./node_modules/@cmd/api/index", path.join(types, "index")], "@cmd/api/*": ["./node_modules/@cmd/api/*", path.join(types, "*")], react: ["./node_modules/@types/react"] });
    for (const entry of ["index", "view", "react", "ui", "tokens"]) expect(fs.existsSync(path.join(types, `${entry}.ts`)), entry).toBe(true);
    // A packaged cmd: the declarations staged beside the CLI.
    const staged = path.join(tmp, "app");
    fs.mkdirSync(path.join(staged, "packages/api/types"), { recursive: true });
    fs.writeFileSync(path.join(staged, "packages/api/types/index.d.ts"), "");
    expect(apiTypesDir(staged)).toBe(path.join(staged, "packages/api/types"));
  });

  it("builds with the bundle format the app loads (the test plugin's configs)", async () => {
    // apps/desktop/test/fixtures/plugins/hello is what the app's tests load and the e2e installs.
    const fixture = await import(pathToFileURL(path.resolve(import.meta.dirname, "../../../apps/desktop/test/fixtures/plugins/hello/build.mjs")).href);
    const template = await import(pathToFileURL(path.join(TEMPLATE_DIR, "build.mjs")).href);
    expect(template.main).toEqual(fixture.main);
    expect(template.view).toEqual(fixture.view);
    expect(template.view).toMatchObject({ format: "esm", bundle: true, jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' } });
    expect(template.view.external).toContain("react-dom/client");
    expect(template.view).not.toHaveProperty("splitting");
  });

  it("takes a full id, and refuses bad names and full folders", () => {
    expect(path.basename(newPlugin("ann.notes", { cwd: tmp }))).toBe("notes");
    expect(() => newPlugin("Not OK", { cwd: tmp, publisher: "jan" })).toThrow(/can't be a plugin's name/);
    expect(() => newPlugin("ann.notes", { cwd: tmp })).toThrow(/isn't empty/);
  });
});

describe("cmd plugin pack", () => {
  it("packs a built plugin into a .tgz whose index entry is valid and installs", async () => {
    const dir = newPlugin("pomodoro", { cwd: tmp, publisher: "jan" });
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ ...pkg, author: "Jan", repository: "github:jan/pomodoro" }));
    build(dir);
    const p = (await packPlugin(dir))!;
    expect(p.file).toBe(path.join(dir, "pomodoro-0.1.0.tgz"));
    expect(p.files).toBe(4); // package.json, README.md, dist/main.js, dist/view.js: not src/
    expect(p.json).toMatchObject({ id: "jan.pomodoro", repo: "https://github.com/jan/pomodoro", asset: "https://github.com/jan/pomodoro/releases/download/v0.1.0/pomodoro-0.1.0.tgz", icon: "puzzle-piece", contributes: { windows: [{ title: "Pomodoro", role: "widget" }], commands: ["Say Hello"] } });
    expect(p.report).toContain(`sha256 ${p.sha256}`);
    // Packing again makes the same bytes.
    expect((await packPlugin(dir))!.sha256).toBe(p.sha256);
    const idx = parseRegistryIndex({ version: 1, plugins: [p.json], blocked: [] });
    expect(idx.ok && idx.problems).toEqual([]);
    // Round trip: the same entry, its asset served from disk, installs through the store.
    const index = path.join(tmp, "index.json");
    fs.writeFileSync(index, JSON.stringify({ version: 1, plugins: [{ ...p.json, asset: pathToFileURL(p.file).href }], blocked: [] }));
    const store = createPluginStore({ pluginsHome: path.join(tmp, "home"), stateDir: path.join(tmp, "state"), indexUrl: pathToFileURL(index).href });
    const r = await store.install({ id: "jan.pomodoro" });
    expect(fs.readdirSync(r.path, { recursive: true }).map(String).sort()).toEqual(["README.md", "dist", "dist/main.js", "dist/view.js", "package.json"]);
  });

  it("refuses a plugin that isn't built", async () => {
    const dir = newPlugin("unbuilt", { cwd: tmp, publisher: "jan" });
    const err = console.error;
    console.error = () => {};
    try {
      expect(await packPlugin(dir)).toBeNull();
    } finally {
      console.error = err;
    }
  });
});

describe("cmd plugin ls", () => {
  it("says an incompatible plugin needs a newer or an older cmd, in the Library's words", async () => {
    const { row } = await import("../src/plugins.ts");
    const p = { id: "jan.pomodoro", title: "Pomodoro", version: "1.0.0", source: "installed", state: "incompatible", api: "^2.0.0" } as never;
    expect(row(p, "1.0.0")).toContain("Needs a newer cmd");
    expect(row({ ...(p as object), api: "^0.9.0" } as never, "1.0.0")).toContain("Made for an older cmd");
  });
});

describe("cmd plugin update", () => {
  it("says what the new version asks for that the installed one doesn't, before updating", async () => {
    const { pluginsCommand } = await import("../src/plugins.ts");
    const p = { id: "jan.pomodoro", title: "Pomodoro", version: "1.0.0", source: "installed", state: "active", api: "^1.0.0", update: { version: "1.1.0", permissions: ["network"] } };
    const calls: string[] = [];
    const client = { call: async (m: string) => (calls.push(m), m === "plugins.list" ? { plugins: [p] } : { ...p, version: "1.1.0", update: undefined }) };
    const lines: string[] = [];
    const log = console.log;
    console.log = (s: string) => void lines.push(s);
    try {
      expect(await pluginsCommand(client as never, ["update", "jan.pomodoro"], {})).toBe(0);
    } finally {
      console.log = log;
    }
    expect(lines[0]).toBe("Pomodoro 1.1.0 asks for more:\n  network: Connects to the internet.");
    expect(calls).toEqual(["plugins.list", "plugins.update"]);
  });
});
