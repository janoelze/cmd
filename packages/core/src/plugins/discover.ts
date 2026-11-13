// Where plugins are and what their package.json says, without running anything: built-in
// ones (plugins/<name>/ beside packages/ in the code folder, the checkout or the shipped app),
// installed ones (~/.cmd/plugins/<id>/, CMD_PLUGINS_HOME moves it) and linked folders (per
// instance, plugins.json). One id is loaded once: linked over built-in over installed.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isBuiltinId, parsePluginManifest, PLUGIN_ID, PLUGINS_ENV, type PluginInfo, type PluginManifest } from "@cmd/protocol";
import { logger } from "@cmd/protocol/node";

const log = logger("plugins");

export type PluginSource = PluginInfo["source"];

/** Where to look, and where this instance keeps its choices (null: nowhere, or in memory). */
export interface PluginRoots {
  /** Built-in plugins: a folder of plugin folders. */
  builtin: string | null;
  /** Installed plugins: a folder of <id>/ folders. */
  home: string | null;
  /** This instance's plugin state ($CMD_HOME/plugins). */
  state: string | null;
}

/** The code folder's plugins/, the installed plugins (only for a core with a state dir, or CMD_PLUGINS_HOME), $CMD_HOME/plugins. */
export function defaultRoots(stateDir: string | null): PluginRoots {
  const env = process.env[PLUGINS_ENV.home];
  return {
    builtin: path.resolve(import.meta.dirname, "../../../../plugins"),
    home: env ? path.resolve(env) : stateDir ? path.join(os.homedir(), ".cmd", "plugins") : null,
    state: stateDir ? path.join(stateDir, "plugins") : null,
  };
}

/** A plugin folder as found: its manifest, or why it has none. */
export interface Found {
  id: string;
  dir: string;
  source: PluginSource;
  manifest: PluginManifest | null;
  /** package.json as read: a reload or rescan compares it. */
  raw: string;
  errors: string[];
}

/** One folder: its package.json read and checked. A broken one is still found (listed as failed, under its folder's name). */
export function readPlugin(dir: string, source: PluginSource): Found {
  const file = path.join(dir, "package.json");
  const fallbackId = path.basename(dir).toLowerCase();
  let raw = "";
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (err) {
    return { id: fallbackId, dir, source, manifest: null, raw, errors: [`package.json can't be read: ${(err as Error).message}`] };
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    return { id: fallbackId, dir, source, manifest: null, raw, errors: [`package.json isn't JSON: ${(err as Error).message}`] };
  }
  const r = parsePluginManifest(json);
  if (!r.ok) {
    const id = (json as { cmd?: { id?: unknown } })?.cmd?.id;
    return { id: typeof id === "string" && PLUGIN_ID.test(id) ? id : fallbackId, dir, source, manifest: null, raw, errors: r.errors };
  }
  return { id: r.value.id, dir, source, manifest: r.value, raw, errors: [] };
}

/** The plugin folders in `root` (each a folder with a package.json; dot-folders and node_modules, the built-in plugins' workspace's, skipped). */
function scan(root: string | null, source: PluginSource): Found[] {
  if (!root) return [];
  let names: fs.Dirent[];
  try {
    names = fs.readdirSync(root, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") log.warn(`couldn't read ${root}`, err);
    return [];
  }
  return names
    .filter((d) => (d.isDirectory() || d.isSymbolicLink()) && !d.name.startsWith(".") && d.name !== "node_modules" && fs.existsSync(path.join(root, d.name, "package.json")))
    .map((d) => readPlugin(path.join(root, d.name), source));
}

/**
 * Every plugin to load, by id: linked over built-in over installed. A built-in plugin's id can't be
 * taken by an installed one (nor can any id of cmd's publisher, cmd.*): only a linked folder stands
 * in for a built-in plugin, to develop it.
 */
export function discover(roots: PluginRoots, links: string[]): Map<string, Found> {
  const out = new Map<string, Found>();
  const installed = scan(roots.home, "installed").filter((f) => {
    if (!isBuiltinId(f.id)) return true;
    log.warn(`${f.id} in ${f.dir}: the publisher "cmd" is kept for the plugins that come with cmd, so it isn't loaded`);
    return false;
  });
  const all = [...links.map((d) => readPlugin(d, "linked")), ...scan(roots.builtin, "builtin"), ...installed];
  for (const f of all) {
    const had = out.get(f.id);
    if (had) {
      log.info(`${f.id}: using the ${had.source} one in ${had.dir}, not the ${f.source} one in ${f.dir}`);
      continue;
    }
    out.set(f.id, f);
  }
  return out;
}
