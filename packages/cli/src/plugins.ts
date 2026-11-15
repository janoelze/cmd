// `cmd plugin …`: the plugins, listed, turned on and off, installed, linked for
// development and called, over the plugins.* methods (protocol plugins.ts). `validate`,
// `pack` and `new` work on a plugin's folder here, without a core (pluginLocal): check its
// package.json, make its release .tgz with an entry for the community index, scaffold one
// from templates/plugin (whose build.mjs alone decides the bundle format).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { API_VERSION } from "@cmd/api";
import { apiMismatch, parsePluginManifest, PLUGIN_ID, PLUGIN_NAME, PLUGIN_PERMISSIONS, satisfiesApi, type PluginInfo, type PluginManifest, type RegistryEntry } from "@cmd/protocol";
import type { Connection } from "@cmd/protocol/node";
import { referencedFiles } from "@cmd/core/plugins/archive";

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
  plugin validate [DIR]               check a plugin's package.json
  plugin new NAME                     a new plugin's folder, ready to build (NAME or you.name)
  plugin pack [DIR] [--out FILE]      its release .tgz, sha256 and community index entry`;

const STATE = { active: "on", disabled: "off", failed: "failed", incompatible: "", blocked: "blocked" } as const;

/** A plugin's line in `cmd plugin ls`; an incompatible one in the Library's words. */
export function row(p: PluginInfo, api = API_VERSION): string {
  const state = p.state === "incompatible" ? apiMismatch(p.api, api) : STATE[p.state];
  return `  ${p.id.padEnd(28)} ${p.version.padEnd(9)} ${state.padEnd(22)} ${p.title}${p.source === "installed" ? "" : `  (${p.source})`}${p.error ? `\n${"".padEnd(30)}${p.error}` : ""}${p.update ? `\n${"".padEnd(30)}${p.update.version} is out: cmd plugin update ${p.id}` : ""}`;
}

/** What `validate` says about a folder: its problems, or what it is. 0 when it is a valid plugin. */
export function validatePlugin(dir: string, o: { quiet?: boolean } = {}): number {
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
  const missing = referencedFiles(json as Record<string, unknown>).filter((f) => !fs.existsSync(path.join(dir, f)));
  for (const f of missing) console.error(`${file}: ${f} isn't there (build the plugin first)`);
  if (o.quiet) return missing.length ? 1 : 0;
  console.log(`${m.id} ${m.version}: ${m.title}`);
  if (!satisfiesApi(m.api, API_VERSION)) console.log(`  needs plugin API ${m.api}; this cmd has ${API_VERSION}`);
  for (const p of m.permissions) console.log(`  ${p}: ${PLUGIN_PERMISSIONS[p]}`);
  return missing.length ? 1 : 0;
}

/** `validate`, `pack` and `new`: a plugin's folder, no core needed. Null for every other subcommand. */
export function pluginLocal(pos: string[], opt: Record<string, unknown>): Promise<number> | number | null {
  const [sub, arg] = pos;
  if (sub === "validate") return validatePlugin(path.resolve(arg ?? "."));
  if (sub === "pack") return packPlugin(path.resolve(arg ?? "."), { out: typeof opt.out === "string" ? opt.out : undefined }).then((r) => (r ? (console.log(r.report), 0) : 1));
  if (sub === "new") {
    if (!arg) throw new Error("usage: cmd plugin new NAME");
    const dir = newPlugin(arg, { cwd: process.cwd() });
    const rel = path.relative(process.cwd(), dir) || ".";
    console.log(`Made ${rel}. Next:\n  cd ${rel} && npm install && npm run build\n  cmd plugin link .`);
    return 0;
  }
  return null;
}

const kb = (n: number) => (n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** A GitHub repository's https URL from package.json's `repository` (a string or { url }), else homepage. */
function repoOf(pkg: Record<string, unknown>): string | null {
  const r = pkg.repository;
  const raw = typeof r === "string" ? r : r && typeof r === "object" && typeof (r as { url?: unknown }).url === "string" ? (r as { url: string }).url : null;
  if (raw) {
    const gh = /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(raw) ?? /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(raw);
    if (gh) return `https://github.com/${gh[1]}`;
    if (/^https:\/\//.test(raw)) return raw.replace(/\.git$/, "");
  }
  return typeof pkg.homepage === "string" && /^https:\/\//.test(pkg.homepage) ? pkg.homepage : null;
}

export interface Packed {
  file: string;
  bytes: number;
  files: number;
  sha256: string;
  /** The community index entry for it; `asset` is the GitHub release's URL when the repository is on GitHub. */
  entry: RegistryEntry;
  /** The entry as index.json writes it (the icon a name or URL). */
  json: Record<string, unknown>;
  report: string;
}

/**
 * `cmd plugin pack`: the release .tgz of a built plugin (its shipped files under package/, the same bytes
 * for the same files), with its size, sha256 and a ready index entry. Null after printing the problems.
 */
export async function packPlugin(dir: string, o: { out?: string } = {}): Promise<Packed | null> {
  if (validatePlugin(dir, { quiet: true }) !== 0) return null;
  const { LIMITS, packTgz, sha256, shippedFiles } = await import("@cmd/core/plugins/archive");
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as Record<string, unknown>;
  const m = (parsePluginManifest(pkg) as { ok: true; value: PluginManifest }).value;
  const files = shippedFiles(dir, pkg);
  const total = files.reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0);
  const tgz = packTgz(files.map((f) => ({ path: f, data: fs.readFileSync(path.join(dir, f)) })));
  const name = `${m.name.replace(/^@/, "").replace(/\//g, "-")}-${m.version}.tgz`;
  const file = path.resolve(o.out ?? path.join(dir, name));
  fs.writeFileSync(file, tgz);
  const hash = sha256(tgz);
  const repo = repoOf(pkg);
  const entry: RegistryEntry = {
    id: m.id,
    title: m.title,
    description: m.description ?? m.title,
    author: m.author ?? "Your Name",
    repo: repo ?? "https://github.com/you/your-plugin",
    ...(m.homepage ? { homepage: m.homepage } : {}),
    icon: m.icon,
    version: m.version,
    api: m.api,
    asset: `${repo?.startsWith("https://github.com/") ? repo : "https://github.com/you/your-plugin"}/releases/download/v${m.version}/${path.basename(file)}`,
    sha256: hash,
    permissions: m.permissions,
    contributes: { windows: m.contributes.windows.map((w) => ({ title: w.title, role: w.role })), commands: m.contributes.commands.map((c) => c.title), settings: m.contributes.settings.map((s) => s.title) },
  };
  // In index.json the icon is a name or an https URL, not the parsed shape.
  const json: Record<string, unknown> = { ...entry, icon: m.icon.type === "name" ? m.icon.name : undefined };
  if (m.icon.type === "file" && repo?.startsWith("https://github.com/")) json.icon = `${repo.replace("https://github.com/", "https://raw.githubusercontent.com/")}/HEAD/${m.icon.path}`;
  const notes = [
    !m.author && "Add \"author\" to package.json: the index shows who made it.",
    !repo && "Add \"repository\" (its GitHub URL) to package.json: the index links to the source, and the asset URL follows from it.",
    !m.description && "Add \"description\" to package.json: one line for Settings → Plugins.",
    tgz.length > LIMITS.download && `It is over ${LIMITS.download / 1024 / 1024} MB, more than cmd downloads.`,
    total > LIMITS.unpacked && `It is over ${LIMITS.unpacked / 1024 / 1024} MB unpacked, more than cmd installs.`,
    files.length > LIMITS.files && `It has more than ${LIMITS.files} files, more than cmd installs.`,
  ].filter(Boolean);
  const report = [
    `${m.id} ${m.version}: ${path.relative(process.cwd(), file) || file}, ${kb(tgz.length)} (${files.length} files, ${kb(total)} unpacked)`,
    `sha256 ${hash}`,
    ...notes.map((n) => `note: ${n}`),
    "",
    `Attach it to the v${m.version} release of ${repo ?? "the plugin's repository"}, then add this to plugins in index.json in the community index (https://github.com/janoelze/cmd-community#submit-a-plugin):`,
    JSON.stringify(json, null, 2),
  ].join("\n");
  return { file, bytes: tgz.length, files: files.length, sha256: hash, entry, json, report };
}

/** The scaffold's template: shipped beside the CLI's sources. */
export const TEMPLATE_DIR = path.join(import.meta.dirname, "..", "templates", "plugin");

/**
 * The @cmd/api types of the cmd this CLI belongs to: declarations staged into the app
 * (packages/api/types, scripts/stage-runtime.mjs), else the sources of the checkout it runs from.
 */
export function apiTypesDir(root = path.resolve(import.meta.dirname, "../../..")): string {
  const staged = path.join(root, "packages", "api", "types");
  return fs.existsSync(path.join(staged, "index.d.ts")) ? staged : path.join(root, "packages", "api", "src");
}

/**
 * A new plugin's tsconfig.json. @cmd/api's types are a devDependency (npm's
 * @endtime-instruments/cmd-api under the alias @cmd/api); `paths` tries that installed package
 * first and falls back to the running cmd's copy (`types`), so the folder type-checks before
 * `npm install` and offline, and uses the npm types once they are installed.
 */
export function pluginTsconfig(types = apiTypesDir()): string {
  const config = {
    compilerOptions: {
      target: "ES2023",
      module: "ESNext",
      moduleResolution: "bundler",
      lib: ["ES2023", "DOM", "DOM.Iterable"],
      jsx: "react-jsx",
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      allowImportingTsExtensions: true,
      types: [],
      // react: for the fallback's declarations, which live outside this folder.
      paths: { "@cmd/api": ["./node_modules/@cmd/api/index", path.join(types, "index")], "@cmd/api/*": ["./node_modules/@cmd/api/*", path.join(types, "*")], react: ["./node_modules/@types/react"] },
    },
    include: ["src"],
  };
  return [
    "// @cmd/api's types: the devDependency in node_modules once installed, else (before `npm install`,",
    "// offline) those of the cmd that made this folder. With the package installed you can drop `paths`.",
    JSON.stringify(config, null, 2),
    "",
  ].join("\n");
}

/** The publisher part of an id when none is given: the user's name, lowercase, dashes for the rest. */
function publisher(): string {
  const p = os.userInfo().username.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return p || "you";
}

/**
 * `cmd plugin new NAME`: a plugin's folder from templates/plugin, named NAME in `cwd`. NAME is the plugin's
 * name ("pomodoro", its id then "<your user name>.pomodoro") or its id ("jan.pomodoro"). Returns the folder.
 */
export function newPlugin(name: string, o: { cwd: string; publisher?: string }): string {
  const id = name.includes(".") ? name.toLowerCase() : `${o.publisher ?? publisher()}.${name.toLowerCase()}`;
  const short = id.split(".")[1]!;
  if (!PLUGIN_ID.test(id) || !PLUGIN_NAME.test(short)) throw new Error(`“${name}” can't be a plugin's name: lowercase letters, digits and dashes (pomodoro, or jan.pomodoro).`);
  const dir = path.join(o.cwd, short);
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error(`${dir} isn't empty. Pick another name or folder.`);
  const title = short.split("-").map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ");
  const vars: Record<string, string> = { id, name: short, title, api: API_VERSION };
  const fill = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (all, k: string) => vars[k] ?? all);
  const copy = (from: string, to: string) => {
    fs.mkdirSync(to, { recursive: true });
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
      const target = path.join(to, e.name === "_gitignore" ? ".gitignore" : e.name);
      if (e.isDirectory()) copy(path.join(from, e.name), target);
      else fs.writeFileSync(target, fill(fs.readFileSync(path.join(from, e.name), "utf8")));
    }
  };
  copy(TEMPLATE_DIR, dir);
  fs.writeFileSync(path.join(dir, "tsconfig.json"), pluginTsconfig());
  return dir;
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
    case "update": {
      const had = (await client.call("plugins.list", {})).plugins.find((p) => p.id === need("ID"));
      // What the new version asks for that this one didn't: said before it is installed.
      const asks = had?.update?.permissions ?? [];
      if (asks.length) console.log(`${had!.title} ${had!.update!.version} asks for more:\n${asks.map((x) => `  ${x}: ${PLUGIN_PERMISSIONS[x]}`).join("\n")}`);
      return show(await client.call("plugins.update", { id: need("ID") }));
    }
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
