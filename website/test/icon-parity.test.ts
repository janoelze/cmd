// Runs icon-parity.mjs (PHP vs TypeScript generatedIcon); skipped where php isn't installed.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { expect, it } from "vitest";

const hasPhp = spawnSync("php", ["-v"]).status === 0;

it.skipIf(!hasPhp)("draws the same generated icons in PHP as in the app", () => {
  const r = spawnSync("node", [path.join(import.meta.dirname, "icon-parity.mjs")], { encoding: "utf8" });
  expect(r.stderr + r.stdout).toContain("icon parity");
  expect(r.status).toBe(0);
});
