// Gets the plugin catalogue to the website (website/public/_data/, read by plugins/index.php):
// website/plugins-builtin.json (the included plugins), website/windows-builtin.json (the core's windows), registry/index.json (the community index's source, the bundled
// fallback for the community index, used while the live one can't be fetched), an included
// plugin's own icon file, the built-in themes' colours (themes-builtin.json, from
// packages/ui/src/themes) and, with --icons, the Phosphor icon set the page draws names with.
//
//   node scripts/website-catalog.mjs           copy the catalogue (website/deploy.sh runs this)
//   node scripts/website-catalog.mjs --check   exit 1 when the copies are stale
//   node scripts/website-catalog.mjs --icons   also rebuild phosphor.json from @phosphor-icons/core
//                                              (needs it installed; only when Phosphor is updated)
//
// Run it after `node scripts/plugins-catalog.mjs` changes website/plugins-builtin.json, and before a
// release is cut: the page shows what the committed copies say. No dependencies.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const root = path.join(import.meta.dirname, "..");
const out = path.join(root, "website", "public", "_data");
const check = process.argv.includes("--check");
let stale = false;

function put(name, data) {
  const file = path.join(out, name);
  const same = fs.existsSync(file) && fs.readFileSync(file).equals(Buffer.from(data));
  if (same) return;
  if (check) {
    console.error(`website/public/_data/${name} is stale: node scripts/website-catalog.mjs`);
    stale = true;
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  console.log(`wrote website/public/_data/${name}`);
}

const builtin = JSON.parse(fs.readFileSync(path.join(root, "website", "plugins-builtin.json"), "utf8"));
// An included plugin's icon is a path in the repo ("plugins/x/icon.svg"): the page serves a copy
// as plugin-icons/<id>.<ext> (svg or png only).
for (const p of builtin.plugins) {
  if (typeof p.icon !== "string" || !p.icon.includes("/")) continue;
  const ext = path.extname(p.icon).toLowerCase();
  const src = path.join(root, p.icon);
  if (![".svg", ".png"].includes(ext) || !fs.existsSync(src)) { delete p.icon; continue; }
  const name = `plugin-icons/${p.id.replace(/[^a-z0-9.-]/g, "_")}${ext}`;
  put(name, fs.readFileSync(src));
  p.icon = name;
}
put("builtin.json", JSON.stringify(builtin, null, 2) + "\n");
put("windows-builtin.json", fs.readFileSync(path.join(root, "website", "windows-builtin.json"), "utf8"));

// The themes that ship with cmd, in the order Settings lists them, with what the page draws their
// previews from. Each theme file is plain data (it imports only types), so it loads without the
// registry (which needs React); builtin.ts is read for the order only.
const themeDir = path.join(root, "packages", "ui", "src", "themes");
const order = [...fs.readFileSync(path.join(themeDir, "builtin.ts"), "utf8").match(/for \(const t of \[([\s\S]*?)\]\)/)[1].matchAll(/\w+/g)].map((m) => m[0]);
const byName = {};
for (const f of fs.readdirSync(themeDir)) {
  if (!f.endsWith(".ts") || ["builtin.ts", "registry.ts", "types.ts"].includes(f)) continue;
  Object.assign(byName, await import(path.join(themeDir, f)));
}
const themes = order.map((name) => {
  const t = byName[name];
  if (!t?.id || !t.colors || !t.terminal) throw new Error(`packages/ui/src/themes: ${name} is not a theme`);
  const term = t.terminal;
  const syn = t.syntax ?? {};
  return {
    id: t.id,
    title: t.title,
    appearance: t.appearance,
    preview: {
      background: term.background ?? t.colors.well,
      foreground: term.foreground,
      accent: t.colors.accent,
      colors: [term.red, term.green, term.yellow, term.blue, term.magenta, term.cyan, term.brightBlack, term.white],
      chrome: t.colors.bg,
      dim: t.colors.textDim,
      // Unset syntax colours come from the terminal palette, as in the app.
      syntax: {
        keyword: syn.keyword ?? term.magenta, string: syn.string ?? term.green, function: syn.function ?? term.blue,
        comment: syn.comment ?? term.brightBlack, number: syn.number ?? term.yellow, type: syn.type ?? term.cyan,
      },
    },
  };
});
put("themes-builtin.json", JSON.stringify({ version: 1, themes }, null, 2) + "\n");
put("index.fallback.json", fs.readFileSync(path.join(root, "registry", "index.json"), "utf8"));

if (process.argv.includes("--icons")) {
  let core = path.dirname(createRequire(import.meta.url).resolve("@phosphor-icons/core")); // its main file, in dist/
  while (!fs.existsSync(path.join(core, "assets", "regular"))) core = path.dirname(core);
  const dir = path.join(core, "assets", "regular");
  const set = {};
  for (const f of fs.readdirSync(dir).sort()) {
    const svg = fs.readFileSync(path.join(dir, f), "utf8");
    // Only the shapes: the page wraps them in its own <svg viewBox="0 0 256 256" fill="currentColor">.
    set[f.replace(/\.svg$/, "")] = svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  }
  put("phosphor.json", JSON.stringify(set) + "\n");
}

process.exit(stale ? 1 : 0);
