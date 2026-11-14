// `cmd theme validate`: a theme file's problems, or its sha256 and an index entry whose preview is
// what the file gives and which the index parser takes; `cmd theme ls`'s rows.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseRegistryIndex } from "@cmd/protocol";
import { themeRow, validateTheme } from "../src/themes.ts";

const FIXTURE = path.join(import.meta.dirname, "../../../apps/desktop/test/fixtures/themes/test.sunrise.json");
let tmp: string;
let out: string[];
let err: string[];
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-theme-cli-"));
  out = [];
  err = [];
  vi.spyOn(console, "log").mockImplementation((...a) => void out.push(a.join(" ")));
  vi.spyOn(console, "error").mockImplementation((...a) => void err.push(a.join(" ")));
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("cmd theme validate", () => {
  it("prints the sha256 and an index entry the index takes", () => {
    expect(validateTheme(FIXTURE)).toBe(0);
    const text = out.join("\n");
    const sha = createHash("sha256").update(fs.readFileSync(FIXTURE)).digest("hex");
    expect(text).toContain(`sha256 ${sha}`);
    const entry = JSON.parse(text.slice(text.indexOf("{")));
    expect(entry).toMatchObject({ id: "test.sunrise", appearance: "light", sha256: sha, preview: { background: "#fffdf9", colors: ["#c2452d", "#5f8f3e", "#b7811c", "#3f6fb0", "#a1508f", "#2f8a8a", "#86705a", "#efe3d2"] } });
    const r = parseRegistryIndex({ version: 1, plugins: [], themes: [entry] });
    expect(r.ok && r.problems).toEqual([]);
  });

  it("names every problem, and a built-in's id", () => {
    const f = path.join(tmp, "bad.json");
    fs.writeFileSync(f, JSON.stringify({ id: "x", title: "X", appearance: "dim", colors: {}, terminal: {} }));
    expect(validateTheme(f)).toBe(1);
    expect(err.join("\n")).toContain("appearance: must be");
    expect(err.join("\n")).toContain("colors.bg: is required");
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(FIXTURE, "utf8")), id: "nord" }));
    err = [];
    expect(validateTheme(f)).toBe(1);
    expect(err.join("\n")).toContain(`"nord" is a theme that comes with cmd`);
  });
});

describe("cmd theme ls", () => {
  it("says what each theme is, and why one isn't used", () => {
    expect(themeRow({ id: "test.sunrise", path: "/t/test.sunrise.json", theme: { title: "Sunrise", appearance: "light" } as never })).toMatch(/test\.sunrise +light +Sunrise$/);
    expect(themeRow({ id: "x", path: "/t/x.json", error: "It isn't a theme cmd can use." })).toMatch(/x +broken[\s\S]*It isn't a theme/);
    expect(themeRow({ id: "y", path: "/t/y.json", blocked: "It hides the cursor." })).toMatch(/y +blocked[\s\S]*hides the cursor/);
  });
});
