// The built-in plugins as they ship (plugins/<name>/, scripts/build-plugins.mjs): each one's
// package.json is a valid manifest with an id cmd.<folder>, and its checked-in dist/ is what its
// sources make with the template's esbuild configs (pnpm plugins:build after changing one).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parsePluginManifest } from "../packages/protocol/src/index.ts";
// @ts-expect-error: a script, no types
import { builtinPlugins, stale } from "../scripts/build-plugins.mjs";

const dirs = builtinPlugins() as string[];

describe("built-in plugins", () => {
  it("are there", () => expect(dirs.length).toBeGreaterThan(0));

  for (const dir of dirs) {
    const name = path.basename(dir);
    it(`${name}: its package.json is a valid manifest, id cmd.${name}`, () => {
      const r = parsePluginManifest(JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")));
      expect(r.ok ? [] : r.errors).toEqual([]);
      expect(r.ok && r.value.id).toBe(`cmd.${name}`);
    });

    it(`${name}: dist/ is current (pnpm plugins:build)`, async () => {
      expect(await stale(dir)).toEqual([]);
    });
  }
});
