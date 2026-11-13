// Plugins for the plugin host's tests, written to a temp folder: a package.json from a few
// fields and the files given. Core halves are plain ESM (no @cmd/api import: under vitest,
// imports go through Vite, which the host's resolve hook doesn't see).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Core } from "../src/kernel/core.ts";
import { fakeFactory } from "./fake-pty.ts";

export const tempDir = (name: string) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `cmd-${name}-`)));

/** A plugin folder: `<root>/<folder>` with a package.json for `id` (cmd block merged with `cmd`) and `files`. */
export function writePlugin(root: string, id: string, o: { cmd?: Record<string, unknown>; pkg?: Record<string, unknown>; files?: Record<string, string>; folder?: string } = {}): string {
  const dir = path.join(root, o.folder ?? id);
  fs.mkdirSync(dir, { recursive: true });
  const pkg = { name: id.split(".")[1], version: "1.0.0", engines: { cmd: "^1.0.0" }, ...o.pkg, cmd: { id, title: `Plugin ${id}`, ...o.cmd } };
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg, null, 2));
  for (const [f, text] of Object.entries(o.files ?? {})) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  return dir;
}

export interface Rig {
  core: Core;
  builtin: string;
  home: string;
  state: string;
  events: { type: string; [k: string]: unknown }[];
}

/** An in-memory core whose plugins live in temp folders (not started: call core.plugins.start()). */
export function rig(): Rig {
  const builtin = tempDir("plugins-builtin");
  const home = tempDir("plugins-home");
  const state = tempDir("plugins-state");
  const core = new Core({ socketPath: "/dev/null", dbPath: null, settingsPath: null, terminals: fakeFactory().factory, pollMs: 0, home: tempDir("plugins-ws") });
  core.plugins.configure({ builtin, home, state });
  core.plugins.watchLinked = false;
  const events: Rig["events"] = [];
  const broadcast = core.server.broadcast.bind(core.server);
  core.server.broadcast = (e) => (events.push(e as Rig["events"][number]), broadcast(e));
  return { core, builtin, home, state, events };
}

/** Start the rig's plugins and wait for their activations (start doesn't: it's a startup job). */
export async function startPlugins(r: Rig): Promise<void> {
  await r.core.plugins.start();
  await r.core.plugins.settled();
}

/** Lets queued microtasks (coalesced broadcasts) run. */
export const tick = () => new Promise<void>((r) => setImmediate(r));
