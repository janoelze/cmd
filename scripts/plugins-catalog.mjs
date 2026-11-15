// What ships with cmd, for the website. Two files: website/plugins-builtin.json, the included
// plugins (plugins/*/package.json; none yet is fine) for the plugin page beside the community
// index; and website/windows-builtin.json, the core's window types (registered by registerBuiltins)
// for the product page's Windows list. Core windows are not plugins, so the two never mix. Run it
// after adding a window type or an included plugin (test/registry.test.ts fails while it is stale).
//
//   node scripts/plugins-catalog.mjs           write both files
//   node scripts/plugins-catalog.mjs --check   exit 1 when either is stale
//
// A plugin: { id, title, description?, icon?, kind: "included", windows, commands }.
// A window: { id, title, description?, icon }; developer windows (shown only with a setting) are left out.
// `icon` is a Phosphor name, or a path in the repo for a plugin's own image; absent: the site
// draws generatedIcon(id).

import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
export const OUT = path.join(root, "website", "plugins-builtin.json");
export const WINDOWS_OUT = path.join(root, "website", "windows-builtin.json");

export async function windowsCatalog() {
  const { WindowTypes, registerBuiltins } = await import(path.join(root, "packages/core/src/windows/index.ts"));
  const types = new WindowTypes();
  registerBuiltins(types);
  const windows = types
    .info()
    .filter((t) => !t.tags?.includes("developer"))
    .map((t) => ({ id: t.kind, title: t.title, ...(t.description ? { description: t.description } : {}), icon: t.icon }));
  return { version: 1, windows };
}

export async function catalog() {
  const { parsePluginManifest } = await import(path.join(root, "packages/protocol/src/plugin-check.ts"));
  const { API_VERSION } = await import(path.join(root, "packages/api/src/version.ts"));
  const dir = path.join(root, "plugins");
  const included = [];
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []) {
    const file = path.join(dir, name, "package.json");
    if (!fs.existsSync(file)) continue;
    const r = parsePluginManifest(JSON.parse(fs.readFileSync(file, "utf8")));
    if (!r.ok) throw new Error(`plugins/${name}/package.json: ${r.errors.join("; ")}`);
    const m = r.value;
    included.push({
      id: m.id,
      title: m.title,
      ...(m.description ? { description: m.description } : {}),
      ...(m.icon.type === "name" ? { icon: m.icon.name } : m.icon.type === "file" ? { icon: `plugins/${name}/${m.icon.path}` } : {}),
      kind: "included",
      windows: m.contributes.windows.map((w) => w.title),
      commands: m.contributes.commands.map((c) => c.title),
    });
  }
  return { version: 1, api: API_VERSION, plugins: included };
}

export const render = (c) => JSON.stringify(c, null, 2) + "\n";

const isMain = process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename;
if (isMain) {
  const files = [[OUT, render(await catalog())], [WINDOWS_OUT, render(await windowsCatalog())]];
  let stale = false;
  for (const [file, text] of files) {
    const name = path.relative(root, file);
    if (process.argv.includes("--check")) {
      if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== text) { console.error(`${name} is stale: node scripts/plugins-catalog.mjs`); stale = true; }
    } else {
      fs.writeFileSync(file, text);
      console.log(`wrote ${name}`);
    }
  }
  if (stale) process.exit(1);
}
