// Builds the built-in plugins (plugins/<name>/) the way a plugin author builds theirs: with the
// esbuild configs of the template `cmd plugin new` writes (packages/cli/templates/plugin/build.mjs),
// src/main.ts → dist/main.js, src/view.tsx → dist/view.js, src/view.css → dist/view.css. dist/ is
// checked in, so the core, the app, tests and packaging load them as they are, with no build step;
// test/builtin-plugins.test.ts fails while a dist/ is not what its sources make.
//
//   node scripts/build-plugins.mjs           build every built-in plugin (pnpm plugins:build)
//   node scripts/build-plugins.mjs --check   exit 1 when a dist/ is stale
//   node scripts/build-plugins.mjs --watch   rebuild as you edit

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const root = path.join(import.meta.dirname, "..");
export const PLUGINS = path.join(root, "plugins");

/** Each built-in plugin's folder (one with a package.json). */
export function builtinPlugins() {
  if (!fs.existsSync(PLUGINS)) return [];
  return fs
    .readdirSync(PLUGINS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(PLUGINS, d.name, "package.json")))
    .map((d) => path.join(PLUGINS, d.name))
    .sort();
}

/** esbuild, borrowed from the workspace (as the test plugin does): plugins/ isn't a workspace package. */
const esbuild = () => createRequire(path.join(root, "apps/relay/package.json"))("esbuild");

/** The builds of one plugin: the template's configs, for the halves it has. */
async function configs(dir) {
  const { main, view } = await import(pathToFileURL(path.join(root, "packages/cli/templates/plugin/build.mjs")).href);
  return [main, view].filter((c) => fs.existsSync(path.join(dir, c.entryPoints[0]))).map((c) => ({ ...c, absWorkingDir: dir }));
}

/** What dist/ should hold, by path relative to the plugin: each half's bundle, and its stylesheet. */
export async function outputs(dir) {
  const out = {};
  for (const c of await configs(dir)) {
    const r = await esbuild().build({ ...c, write: false, logLevel: "silent" });
    out[c.outfile] = r.outputFiles[0].text;
  }
  const css = path.join(dir, "src/view.css");
  if (fs.existsSync(css)) out["dist/view.css"] = fs.readFileSync(css, "utf8");
  return out;
}

/** The files of dist/ that differ from what the sources make (or are missing, or left over), relative to the repo. */
export async function stale(dir) {
  const want = await outputs(dir);
  const bad = [];
  for (const [file, text] of Object.entries(want)) {
    const p = path.join(dir, file);
    if (!fs.existsSync(p) || fs.readFileSync(p, "utf8") !== text) bad.push(path.relative(root, p));
  }
  const dist = path.join(dir, "dist");
  for (const f of fs.existsSync(dist) ? fs.readdirSync(dist) : []) if (!(`dist/${f}` in want)) bad.push(path.relative(root, path.join(dist, f)));
  return bad;
}

async function write(dir) {
  const want = await outputs(dir);
  fs.rmSync(path.join(dir, "dist"), { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "dist"), { recursive: true });
  for (const [file, text] of Object.entries(want)) fs.writeFileSync(path.join(dir, file), text);
  console.log(`built ${path.relative(root, dir)} (${Object.keys(want).join(", ")})`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename;
if (isMain) {
  const dirs = builtinPlugins();
  if (process.argv.includes("--check")) {
    const bad = (await Promise.all(dirs.map(stale))).flat();
    if (bad.length) console.error(`stale built-in plugin builds (pnpm plugins:build):\n  ${bad.join("\n  ")}`);
    process.exit(bad.length ? 1 : 0);
  }
  for (const dir of dirs) await write(dir);
  if (process.argv.includes("--watch")) {
    for (const dir of dirs) {
      let timer;
      fs.watch(path.join(dir, "src"), { recursive: true }, () => {
        clearTimeout(timer);
        timer = setTimeout(() => write(dir).catch((err) => console.error(err.message)), 100);
      });
    }
    console.log("watching plugins/*/src");
  }
}
