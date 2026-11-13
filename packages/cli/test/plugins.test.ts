// `cmd plugin new` and `cmd plugin pack`: a scaffolded plugin's manifest passes the parser, and a
// packed plugin's entry passes the index's and installs through the store (pack → install).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parsePluginManifest, parseRegistryIndex } from "@cmd/protocol";
import { createPluginStore } from "@cmd/core/plugins/store";
import { newPlugin, packPlugin } from "../src/plugins.ts";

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
    expect(files).toEqual([".gitignore", "README.md", "build.mjs", "package.json", "src", "src/main.ts", "src/view.tsx"]);
    for (const f of files.filter((x) => x.includes("."))) expect(fs.readFileSync(path.join(dir, f), "utf8")).not.toMatch(/\{\{\w+\}\}/);
    const r = parsePluginManifest(JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")));
    expect(r.ok && r.value).toMatchObject({ id: "jan.focus-timer", name: "focus-timer", title: "Focus Timer", api: "^1.0.0" });
    // The bundle leaves cmd's own modules to cmd.
    expect(fs.readFileSync(path.join(dir, "build.mjs"), "utf8")).toContain(`"@cmd/api", "@cmd/api/*", "react", "react/jsx-runtime"`);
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
    expect(p.json).toMatchObject({ id: "jan.pomodoro", repo: "https://github.com/jan/pomodoro", asset: "https://github.com/jan/pomodoro/releases/download/v0.1.0/pomodoro-0.1.0.tgz", icon: "puzzle-piece", contributes: { windows: ["Pomodoro"], commands: ["Say Hello"] } });
    expect(p.report).toContain(`sha256 ${p.sha256}`);
    // Packing again makes the same bytes.
    expect((await packPlugin(dir))!.sha256).toBe(p.sha256);
    const idx = parseRegistryIndex({ version: 1, plugins: [p.json], blocked: [] });
    expect(idx.ok && idx.problems).toEqual([]);
    // Round trip: the same entry, its asset served from disk, installs through the store.
    const index = path.join(tmp, "index.json");
    fs.writeFileSync(index, JSON.stringify({ version: 1, plugins: [{ ...p.json, asset: pathToFileURL(p.file).href }], blocked: [] }));
    const store = createPluginStore({ pluginsHome: path.join(tmp, "home"), stateDir: path.join(tmp, "state"), indexUrl: () => pathToFileURL(index).href });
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
