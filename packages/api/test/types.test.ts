// The declarations plugin authors get (scripts/stage-runtime.mjs emits them as here): they stand
// alone, without the kit (@cmd/ui isn't shipped), so a type the API takes from the kit would
// reach a plugin as `any`. IconName is checked: a name that isn't an icon fails to compile.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { afterAll, describe, expect, it } from "vitest";

const API = path.join(import.meta.dirname, "..");
const tsc = path.join(path.dirname(createRequire(import.meta.url).resolve("typescript/package.json")), "bin/tsc");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-api-types-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("@cmd/api's declarations", () => {
  it("stand alone, and IconName is a real union", () => {
    const types = path.join(tmp, "types");
    execFileSync(process.execPath, [tsc, "-p", path.join(API, "tsconfig.json"), "--noEmit", "false", "--declaration", "--emitDeclarationOnly", "--outDir", types]);
    for (const f of fs.readdirSync(types)) expect(fs.readFileSync(path.join(types, f), "utf8"), f).not.toMatch(/from "@cmd\/ui"/);
    const plugin = path.join(tmp, "plugin");
    fs.mkdirSync(plugin);
    fs.writeFileSync(path.join(plugin, "a.ts"), `import type { IconName } from "@cmd/api/ui";\nexport const good: IconName = "timer";\nexport const bad: IconName = "definitely-not-an-icon";\n`);
    const react = path.dirname(createRequire(path.join(API, "package.json")).resolve("@types/react/package.json"));
    const config = { compilerOptions: { strict: true, module: "esnext", moduleResolution: "bundler", noEmit: true, skipLibCheck: true, types: [], paths: { "@cmd/api": [path.join(types, "index")], "@cmd/api/*": [path.join(types, "*")], react: [react] } }, include: ["a.ts"] };
    fs.writeFileSync(path.join(plugin, "tsconfig.json"), JSON.stringify(config));
    const r = spawnSync(process.execPath, [tsc, "-p", path.join(plugin, "tsconfig.json")], { encoding: "utf8" });
    expect(r.stdout.trim().split("\n")).toEqual([expect.stringMatching(/a\.ts\(3,14\): error TS2322: Type '"definitely-not-an-icon"' is not assignable to type 'IconName'/)]);
  });
});
