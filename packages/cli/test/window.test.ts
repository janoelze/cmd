// `cmd window` and its hidden alias `cmd widget` (docs/63): both reach the same command, a new
// window folder is scaffolded as a window, and the top-level help never says "widget".
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { widgetCommand } from "../src/widget.ts";
import { WINDOW_HELP, windowCommand } from "../src/window.ts";

const main = path.join(import.meta.dirname, "../src/main.ts");
const run = (...args: string[]) => spawnSync(process.execPath, ["--no-warnings", main, ...args], { encoding: "utf8", env: { ...process.env, CMD_SOCKET: path.join(os.tmpdir(), "cmd-none.sock") } });

describe("cmd window", () => {
  it("the old widget command is the same function", () => {
    expect(widgetCommand).toBe(windowCommand);
  });

  it("both names dispatch to the window help", () => {
    const a = run("window", "--help");
    const b = run("widget", "--help");
    expect(a.status).toBe(0);
    expect(a.stdout.trim()).toBe(WINDOW_HELP);
    expect(b.stdout).toBe(a.stdout);
  });

  it("no widget in the top-level help, usage or window help", () => {
    expect(run("--help").stdout).toMatch(/window list/);
    expect(run("--help").stdout).not.toMatch(/widget/i);
    expect(WINDOW_HELP).not.toMatch(/widget/i);
    expect(`${run("window", "bogus").stderr}${run("window", "bogus").stdout}`).not.toMatch(/widget/i);
  });

  it("new scaffolds a window folder, from either name", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-window-cli-"));
    try {
      for (const name of ["window", "widget"]) {
        const dir = path.join(tmp, name);
        const r = run(name, "new", dir);
        expect(r.status).toBe(0);
        expect(r.stderr).toContain("cmd window check");
        expect(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).toContain('"kind": "widget"'); // the persisted manifest format
        expect(fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8")).not.toMatch(/widget/i);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
