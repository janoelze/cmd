// The catalogue of what ships with cmd, for the website's plugin page beside the community
// index: the core's window types (registered by registerBuiltins) and the built-in plugins
// (plugins/*/package.json; none yet is fine). Writes website/plugins-builtin.json; run it after adding
// a window type or a built-in plugin (test/registry.test.ts fails while it is stale).
//
//   node scripts/plugins-catalog.mjs           write website/plugins-builtin.json
//   node scripts/plugins-catalog.mjs --check   exit 1 when it is stale
//
// Each entry: { id, title, description?, icon?, kind: "core" | "included", widgets, commands }.
// `icon` is a Phosphor name, or a path in the repo for a plugin's own image; absent: the site
// draws generatedIcon(id). Developer widgets (shown only with a setting) are left out.

import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
export const OUT = path.join(root, "website", "plugins-builtin.json");

export async function catalog() {
  const { WindowTypes, registerBuiltins } = await import(path.join(root, "packages/core/src/windows/index.ts"));
  const { parsePluginManifest } = await import(path.join(root, "packages/protocol/src/plugin-check.ts"));
  const { API_VERSION } = await import(path.join(root, "packages/api/src/version.ts"));
  const types = new WindowTypes();
  registerBuiltins(types);
  const core = types
    .info()
    .filter((t) => !t.tags?.includes("developer"))
    .map((t) => ({
      id: t.kind,
      title: t.title,
      ...(t.description ? { description: t.description } : {}),
      icon: t.icon,
      kind: "core",
      widgets: t.role === "widget" ? [t.title] : [],
      commands: [],
    }));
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
      widgets: m.contributes.windows.filter((w) => w.role === "widget").map((w) => w.title),
      commands: m.contributes.commands.map((c) => c.title),
    });
  }
  return { version: 1, api: API_VERSION, plugins: [...core, ...included] };
}

export const render = (c) => JSON.stringify(c, null, 2) + "\n";

const isMain = process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename;
if (isMain) {
  const text = render(await catalog());
  if (process.argv.includes("--check")) {
    const ok = fs.existsSync(OUT) && fs.readFileSync(OUT, "utf8") === text;
    if (!ok) console.error("website/plugins-builtin.json is stale: node scripts/plugins-catalog.mjs");
    process.exit(ok ? 0 : 1);
  }
  fs.writeFileSync(OUT, text);
  console.log(`wrote website/plugins-builtin.json`);
}
