// `cmd plugin …`: the plugins, listed, turned on and off, installed, linked for
// development and called, over the plugins.* methods (protocol plugins.ts). `validate`
// checks a plugin's package.json here, without a core.

import fs from "node:fs";
import path from "node:path";
import { API_VERSION } from "@cmd/api";
import { parsePluginManifest, PLUGIN_PERMISSIONS, satisfiesApi, type PluginInfo } from "@cmd/protocol";
import type { Connection } from "@cmd/protocol/node";

type Client = Connection["client"];

export const PLUGINS_HELP = `  plugin [ls] [--json]                plugins and whether they run
  plugin info ID [--json]             one plugin: what it adds and what it may do
  plugin enable|disable|reload ID
  plugin install ID|DIR|URL           from the community index, a folder or a .tgz URL
  plugin uninstall|update ID
  plugin link DIR | unlink ID         load a plugin you develop from its folder
  plugin call ID METHOD [JSON]        call a method of its core half
  plugin run COMMAND-ID [JSON…]       run its command (plugin:<id>.<name>)
  plugin search [--refresh] [--json]  the community index
  plugin validate [DIR]               check a plugin's package.json`;

const STATE = { active: "on", disabled: "off", failed: "failed", incompatible: "needs another cmd", blocked: "blocked" } as const;

function row(p: PluginInfo): string {
  return `  ${p.id.padEnd(28)} ${p.version.padEnd(9)} ${STATE[p.state].padEnd(18)} ${p.title}${p.source === "installed" ? "" : `  (${p.source})`}${p.error ? `\n${"".padEnd(30)}${p.error}` : ""}${p.update ? `\n${"".padEnd(30)}${p.update.version} is out: cmd plugin update ${p.id}` : ""}`;
}

/** What `validate` says about a folder: its problems, or what it is. 0 when it is a valid plugin. */
export function validatePlugin(dir: string): number {
  const file = path.join(dir, "package.json");
  let json: unknown;
  try {
    json = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    console.error(`${file}: ${(e as Error).message}`);
    return 1;
  }
  const r = parsePluginManifest(json);
  if (!r.ok) {
    for (const e of r.errors) console.error(`${file}: ${e}`);
    return 1;
  }
  const m = r.value;
  const missing = [m.main, m.view, m.styles, ...m.contributes.themes.map((t) => t.path)].filter((f): f is string => !!f && !fs.existsSync(path.join(dir, f)));
  for (const f of missing) console.error(`${file}: ${f} isn't there (build the plugin first)`);
  console.log(`${m.id} ${m.version}: ${m.title}`);
  if (!satisfiesApi(m.api, API_VERSION)) console.log(`  needs plugin API ${m.api}; this cmd has ${API_VERSION}`);
  for (const p of m.permissions) console.log(`  ${p}: ${PLUGIN_PERMISSIONS[p]}`);
  return missing.length ? 1 : 0;
}

/** Every subcommand but `validate` (validatePlugin, which needs no core). */
export async function pluginsCommand(client: Client, pos: string[], opt: Record<string, unknown>): Promise<number> {
  const [sub = "ls", ...args] = pos;
  const out = (v: unknown) => (console.log(JSON.stringify(v, null, 2)), 0);
  const need = (what: string) => {
    if (!args[0]) throw new Error(`usage: cmd plugin ${sub} ${what}`);
    return args[0];
  };
  const show = (p: PluginInfo) => (opt.json ? out(p) : (console.log(row(p)), 0));
  switch (sub) {
    case "ls":
    case "list": {
      const l = await client.call("plugins.list", {});
      if (opt.json) return out(l);
      if (!l.enabled) console.log("Plugins are off (Settings → Plugins, or CMD_NO_PLUGINS)");
      if (!l.plugins.length) return console.log("No plugins yet. Find some: cmd plugin search"), 0;
      for (const p of l.plugins) console.log(row(p));
      return 0;
    }
    case "info": {
      const id = need("ID");
      const p = (await client.call("plugins.list", {})).plugins.find((x) => x.id === id);
      if (!p) return console.error(`No plugin ${id}`), 3;
      if (opt.json) return out(p);
      console.log(`${row(p)}\n  ${p.path}`);
      for (const w of p.contributes.windows) console.log(`  ${w.role}: ${w.title}`);
      for (const c of p.contributes.commands) console.log(`  command: ${c.title}`);
      for (const x of p.permissions) console.log(`  ${x}: ${PLUGIN_PERMISSIONS[x]}`);
      return 0;
    }
    case "enable":
    case "disable":
      return show(await client.call("plugins.setEnabled", { id: need("ID"), enabled: sub === "enable" }));
    case "reload":
      return show(await client.call("plugins.reload", { id: need("ID") }));
    case "install": {
      const what = need("ID|DIR|URL");
      const params = /^(https?|file):/.test(what) ? { url: what } : fs.existsSync(what) ? { path: path.resolve(what) } : { id: what };
      return show(await client.call("plugins.install", params));
    }
    case "uninstall":
      await client.call("plugins.uninstall", { id: need("ID") });
      return 0;
    case "update":
      return show(await client.call("plugins.update", { id: need("ID") }));
    case "link":
      return show(await client.call("plugins.link", { path: path.resolve(need("DIR")) }));
    case "unlink":
      await client.call("plugins.unlink", { id: need("ID") });
      return 0;
    case "call": {
      const [plugin, method, params] = args;
      if (!plugin || !method) throw new Error("usage: cmd plugin call ID METHOD [JSON]");
      return out(await client.call("plugins.call", { plugin, method, ...(params !== undefined ? { params: JSON.parse(params) as unknown } : {}) }));
    }
    case "run": {
      const id = need("COMMAND-ID");
      return out(await client.call("plugins.command", { id, args: args.slice(1).map((a) => JSON.parse(a) as unknown) }));
    }
    case "search": {
      const r = await client.call("plugins.registry", { refresh: !!opt.refresh });
      if (opt.json) return out(r);
      if (r.error) console.error(`${r.url} can't be read: ${r.error}`);
      for (const e of r.entries) console.log(`  ${e.id.padEnd(28)} ${e.version.padEnd(9)} ${e.title}: ${e.description}`);
      if (!r.entries.length) console.log("Nothing in the community index yet.");
      return 0;
    }
    default:
      throw new Error(`unknown: plugin ${sub} (cmd help)`);
  }
}
