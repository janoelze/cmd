// The declarations plugin authors get (scripts/stage-runtime.mjs emits them as here): they stand
// alone, without the kit (@cmd/ui isn't shipped), so a type the API takes from the kit would
// reach a plugin as `any`. IconName is checked (a name that isn't an icon fails to compile), and
// the view half's ToastOptions is the kit facade's.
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
    const source = [
      `import type { IconName, ToastOptions as UiToast } from "@cmd/api/ui";`,
      `import type { ToastOptions as ViewToast } from "@cmd/api/view";`,
      `export const good: IconName = "timer";`,
      // One ToastOptions for ui.toast (the view half's) and the kit's toast.
      `export const toast: ViewToast = { icon: "timer", tone: "success" };`,
      `export const same: UiToast = toast;`,
      `export const bad: IconName = "definitely-not-an-icon";`,
    ];
    fs.writeFileSync(path.join(plugin, "a.ts"), source.join("\n"));
    const react = path.dirname(createRequire(path.join(API, "package.json")).resolve("@types/react/package.json"));
    const config = { compilerOptions: { strict: true, module: "esnext", moduleResolution: "bundler", noEmit: true, skipLibCheck: true, types: [], paths: { "@cmd/api": [path.join(types, "index")], "@cmd/api/*": [path.join(types, "*")], react: [react] } }, include: ["a.ts"] };
    fs.writeFileSync(path.join(plugin, "tsconfig.json"), JSON.stringify(config));
    const r = spawnSync(process.execPath, [tsc, "-p", path.join(plugin, "tsconfig.json")], { encoding: "utf8" });
    expect(r.stdout.trim().split("\n")).toEqual([expect.stringMatching(/a\.ts\(6,14\): error TS2322: Type '"definitely-not-an-icon"' is not assignable to type 'IconName'/)]);
  });
});
