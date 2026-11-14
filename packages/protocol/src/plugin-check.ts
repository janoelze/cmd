// Checking what plugins bring (plugins.ts has the types): a manifest, the community index (its
// themes through themes.ts's parseThemeEntry), the API range a plugin asks for ("^1.2.0" or an
// exact "1.2.0": nothing else) and the icon a plugin without one gets. Shared by the core, the CLI (`cmd plugin validate`) and the
// registry's CI, so each says the same problems the same way.

import type { OpenRuleInfo } from "./model.ts";
import type { Def } from "./settings.ts";
import { ICON_NAMES } from "./icons.gen.ts";
import { parseThemeEntry, THEME_ID, type ThemeEntry } from "./themes.ts";
import { BUILTIN_PUBLISHER, isBuiltinId, LEGACY_KIND, PLUGIN_ID, PLUGIN_NAME, PLUGIN_PERMISSIONS, PLUGIN_SETTING, type PluginContributes, type PluginIcon, type PluginManifest, type PluginPermission, type PluginSettingContribution, type RegistryBlock, type RegistryContributes, type RegistryEntry, type RegistryIndex } from "./plugins.ts";

// ── semver ───────────────────────────────────────────────

/** "1.2.3" → [1, 2, 3]; null for anything else (no prereleases or build metadata: the API has none). */
export function parseVersion(v: string): [number, number, number] | null {
  const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

const cmp = (a: readonly number[], b: readonly number[]) => a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!;

/**
 * A range, as [lowest, first one past]: "^1.2.0" is 1.2.0 and newer with the same major (for
 * 0.x the same minor, npm's caret), "1.2.0" only that version. Nothing else: null.
 */
function bounds(range: string): [number[], number[]] | null {
  const r = typeof range === "string" ? range.trim() : "";
  const caret = r.startsWith("^");
  const v = parseVersion(caret ? r.slice(1) : r);
  if (!v) return null;
  const [a, b, c] = v;
  if (!caret) return [v, [a, b, c + 1]];
  return [v, a > 0 ? [a + 1, 0, 0] : b > 0 ? [0, b + 1, 0] : [0, 0, c + 1]];
}

/** Whether a range parses: "^1.0.0" or an exact "1.0.0". */
export function isVersionRange(range: string): boolean {
  return bounds(range) !== null;
}

/** Whether `version` (the API's, "1.0.0") is in `range` (a plugin's `engines.cmd`). A range or version that doesn't parse never satisfies. */
export function satisfiesApi(range: string, version: string): boolean {
  const v = parseVersion(version);
  const b = bounds(range);
  return !!v && !!b && cmp(v, b[0]) >= 0 && cmp(v, b[1]) < 0;
}

/** Whether a range `version` isn't in asks for a newer one ("^1.4.0" for 1.0.0): updating cmd would help. */
export function wantsNewerApi(range: string, version: string): boolean {
  const v = parseVersion(version);
  const b = bounds(range);
  return !!v && !!b && cmp(v, b[0]) < 0;
}

/** What the Library and `cmd plugin ls` say of a plugin whose range doesn't take this cmd's API. */
export const apiMismatch = (range: string, api: string) => (wantsNewerApi(range, api) ? "Needs a newer cmd" : "Made for an older cmd");

// ── icons ────────────────────────────────────────────────

/**
 * The icon a plugin's id makes when it names none: a rounded square in one of 12 hues with a
 * symmetric 5×5 pattern, the same everywhere (app, CLI, website). Plain colours, no tokens.
 */
export function generatedIcon(id: string): string {
  // FNV-1a for the hue, a second mix for the pattern's 15 bits.
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  const hue = (h % 12) * 30;
  let bits = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  bits = (bits ^ (bits >>> 13)) & 0x7fff;
  // At least a few cells and a few gaps, so no icon is a blank or a full square.
  const on = bits.toString(2).replace(/0/g, "").length;
  if (on < 4 || on > 12) bits ^= 0x5a5a & 0x7fff;
  const cells: string[] = [];
  for (let row = 0; row < 5; row++)
    for (let col = 0; col < 3; col++) {
      if (!((bits >>> (row * 3 + col)) & 1)) continue;
      for (const x of col === 2 ? [2] : [col, 4 - col]) cells.push(`<rect x="${12 + x * 8}" y="${12 + row * 8}" width="8" height="8"/>`);
    }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="hsl(${hue} 55% 46%)"/><g fill="#fff" fill-opacity="0.92">${cells.join("")}</g></svg>`;
}

/** generatedIcon as a data: URL, for an <img> or WindowTypeInfo.iconUrl. */
export const generatedIconUrl = (id: string) => `data:image/svg+xml,${encodeURIComponent(generatedIcon(id))}`;

/** An icon field: a Phosphor name or an image in the package (no "..", no dot-files); undefined when it is neither. */
function iconOf(v: unknown): PluginIcon | undefined {
  if (typeof v !== "string") return undefined;
  if (ICON_NAMES.has(v)) return { type: "name", name: v };
  if (relPath(v, [".svg", ".png"]) && !v.split("/").some((p) => p.startsWith("."))) return { type: "file", path: v };
  return undefined;
}

// ── manifest ─────────────────────────────────────────────

export type ParseResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => typeof v === "string" && v.trim() !== "";

/** A file inside the plugin's folder: relative, no "..", with one of these extensions. */
function relPath(v: unknown, exts: string[]): boolean {
  if (typeof v !== "string" || !v || v.startsWith("/") || v.includes("\\") || /^[a-z]+:/i.test(v)) return false;
  if (v.split("/").some((p) => p === ".." || p === "")) return false;
  return exts.some((e) => v.endsWith(e));
}

/** Collects problems at a path ("cmd.contributes.windows[0].icon: …"). */
class Check {
  errors: string[] = [];
  fail(at: string, msg: string) {
    this.errors.push(`${at}: ${msg}`);
  }
  unknownKeys(o: Obj, at: string, known: readonly string[]) {
    for (const k of Object.keys(o)) if (!known.includes(k)) this.fail(at ? `${at}.${k}` : k, `isn't a field cmd knows (${known.join(", ")})`);
  }
  string(o: Obj, k: string, at: string, required: boolean): string | undefined {
    const v = o[k];
    if (v === undefined) {
      if (required) this.fail(`${at}.${k}`, "is required");
      return undefined;
    }
    if (!str(v)) return this.fail(`${at}.${k}`, "must be a non-empty string"), undefined;
    return (v as string).trim();
  }
  icon(o: Obj, k: string, at: string, required: boolean): string | undefined {
    const v = this.string(o, k, at, required);
    if (v !== undefined && !ICON_NAMES.has(v)) this.fail(`${at}.${k}`, `"${v}" isn't a Phosphor icon name (phosphoricons.com)`);
    return v;
  }
  pluginIcon(o: Obj, k: string, at: string): PluginIcon | undefined {
    if (o[k] === undefined) return undefined;
    const icon = iconOf(o[k]);
    if (!icon) this.fail(`${at}.${k}`, `"${String(o[k])}" must be a Phosphor icon name (phosphoricons.com) or an .svg or .png in the package`);
    return icon;
  }
  array(o: Obj, k: string, at: string): unknown[] {
    const v = o[k];
    if (v === undefined) return [];
    if (!Array.isArray(v)) return this.fail(`${at}.${k}`, "must be an array"), [];
    return v;
  }
  unique(items: { name?: string; key?: string }[], at: string) {
    const seen = new Set<string>();
    items.forEach((it, i) => {
      const n = it.name ?? it.key;
      if (n === undefined) return;
      if (seen.has(n)) this.fail(`${at}[${i}]`, `"${n}" is listed twice`);
      seen.add(n);
    });
  }
}

const SETTING_FIELDS: Record<Def["type"], readonly string[]> = {
  string: ["multiline", "placeholder", "code"],
  number: ["min", "max", "step", "unit"],
  boolean: [],
  enum: ["options", "labels"],
};

function parseSetting(c: Check, s: unknown, at: string): PluginSettingContribution | null {
  if (!isObj(s)) return c.fail(at, "must be an object"), null;
  const type = s.type as Def["type"];
  if (!(type in SETTING_FIELDS)) return c.fail(`${at}.type`, `must be "string", "number", "boolean" or "enum"`), null;
  c.unknownKeys(s, at, ["key", "title", "type", "default", "description", "details", ...SETTING_FIELDS[type]]);
  const key = c.string(s, "key", at, true);
  if (key !== undefined && !PLUGIN_SETTING.test(key)) c.fail(`${at}.key`, `"${key}" must be camelCase words joined by dots ("minutes", "break.length")`);
  const title = c.string(s, "title", at, true);
  const description = c.string(s, "description", at, true);
  const details = c.string(s, "details", at, false);
  const d = s.default;
  const out: Obj = { key, title, type, description, ...(details ? { details } : {}) };
  if (type === "string") {
    if (typeof d !== "string") c.fail(`${at}.default`, "must be a string");
    for (const f of ["multiline", "code"]) if (s[f] !== undefined && typeof s[f] !== "boolean") c.fail(`${at}.${f}`, "must be true or false");
    if (s.placeholder !== undefined && typeof s.placeholder !== "string") c.fail(`${at}.placeholder`, "must be a string");
  } else if (type === "number") {
    if (typeof d !== "number" || !Number.isFinite(d)) c.fail(`${at}.default`, "must be a number");
    for (const f of ["min", "max", "step"]) if (s[f] !== undefined && (typeof s[f] !== "number" || !Number.isFinite(s[f]))) c.fail(`${at}.${f}`, "must be a number");
    if (s.unit !== undefined && typeof s.unit !== "string") c.fail(`${at}.unit`, "must be a string");
    if (typeof d === "number" && ((typeof s.min === "number" && d < s.min) || (typeof s.max === "number" && d > s.max))) c.fail(`${at}.default`, "is outside min and max");
  } else if (type === "boolean") {
    if (typeof d !== "boolean") c.fail(`${at}.default`, "must be true or false");
  } else {
    const opts = s.options;
    if (!Array.isArray(opts) || !opts.length || !opts.every(str)) c.fail(`${at}.options`, "must be a non-empty array of strings");
    else if (typeof d !== "string" || !opts.includes(d)) c.fail(`${at}.default`, "must be one of options");
    if (s.labels !== undefined && (!isObj(s.labels) || !Object.values(s.labels).every((l) => typeof l === "string"))) c.fail(`${at}.labels`, "must map options to strings");
  }
  for (const f of SETTING_FIELDS[type]) if (s[f] !== undefined) out[f] = s[f];
  out.default = d;
  return out as PluginSettingContribution;
}

function parseOpens(c: Check, o: unknown, at: string): OpenRuleInfo | undefined {
  if (o === undefined) return undefined;
  if (!isObj(o)) return c.fail(at, "must be an object"), undefined;
  c.unknownKeys(o, at, ["folders", "extensions", "text", "schemes", "priority"]);
  for (const f of ["folders", "text"]) if (o[f] !== undefined && typeof o[f] !== "boolean") c.fail(`${at}.${f}`, "must be true or false");
  if (o.extensions !== undefined && (!Array.isArray(o.extensions) || !o.extensions.every((e) => typeof e === "string" && /^[a-z0-9_+-]+$/.test(e))))
    c.fail(`${at}.extensions`, `must be lowercase extensions without the dot (["pomo", "md"])`);
  if (o.schemes !== undefined && (!Array.isArray(o.schemes) || !o.schemes.every((e) => typeof e === "string" && /^[a-z][a-z0-9+.-]*$/.test(e)))) c.fail(`${at}.schemes`, `must be URL schemes without the colon (["https"])`);
  if (o.priority !== undefined && (typeof o.priority !== "number" || !Number.isInteger(o.priority))) c.fail(`${at}.priority`, "must be a whole number");
  return o as OpenRuleInfo;
}

/**
 * A plugin's package.json, checked: every problem, each with where it is, so `cmd plugin validate`,
 * the core and the registry's CI can say all of them at once. Unknown fields in the `cmd` block are
 * errors (a typo would otherwise do nothing). Doesn't check the API range against this cmd: that is
 * satisfiesApi's job, so an incompatible plugin can still be listed.
 */
export function parsePluginManifest(json: unknown): ParseResult<PluginManifest> {
  const c = new Check();
  if (!isObj(json)) return { ok: false, errors: ["package.json must be a JSON object"] };
  const name = c.string(json, "name", "package.json", true);
  if (name !== undefined && !/^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/.test(name)) c.fail("name", `"${name}" isn't a valid npm package name`);
  const version = c.string(json, "version", "package.json", true);
  if (version !== undefined && !parseVersion(version)) c.fail("version", `"${version}" must be a version like 1.0.0`);
  const description = c.string(json, "description", "package.json", false);
  const license = c.string(json, "license", "package.json", false);
  const homepage = c.string(json, "homepage", "package.json", false);
  const author = typeof json.author === "string" ? json.author : isObj(json.author) && typeof json.author.name === "string" ? json.author.name : undefined;
  let api: string | undefined;
  if (!isObj(json.engines) || json.engines.cmd === undefined) c.fail("engines.cmd", `is required: the plugin API versions it works with ("^1.0.0")`);
  else if (typeof json.engines.cmd !== "string" || !isVersionRange(json.engines.cmd)) c.fail("engines.cmd", `"${String(json.engines.cmd)}" isn't a version range: "^1.0.0" (or an exact "1.0.0")`);
  else api = json.engines.cmd.trim();
  // `scripts` is never run (install scripts included): plugins arrive prebuilt.
  const m = json.cmd;
  if (!isObj(m)) return { ok: false, errors: [...c.errors, `cmd: is required: the plugin's block ({ "id": "you.name", "title": … })`] };
  c.unknownKeys(m, "cmd", ["id", "title", "icon", "main", "view", "styles", "permissions", "contributes"]);
  const id = c.string(m, "id", "cmd", true);
  if (id !== undefined && !PLUGIN_ID.test(id)) c.fail("cmd.id", `"${id}" must be "<publisher>.<name>", lowercase letters, digits and dashes ("jan.pomodoro")`);
  const title = c.string(m, "title", "cmd", true);
  const icon: PluginIcon = c.pluginIcon(m, "icon", "cmd") ?? { type: "generated" };
  // A core half may be TypeScript: the core runs on Node, which strips types (a view half the app imports can't be).
  const files: Record<string, string[]> = { main: [".js", ".mjs", ".ts", ".mts"], view: [".js", ".mjs"], styles: [".css"] };
  const paths: Obj = {};
  for (const [k, exts] of Object.entries(files)) {
    if (m[k] === undefined) continue;
    if (!relPath(m[k], exts)) c.fail(`cmd.${k}`, `must be a path inside the plugin's folder ending in ${exts.join(" or ")}`);
    else paths[k] = m[k];
  }
  const permissions: PluginPermission[] = [];
  c.array(m, "permissions", "cmd").forEach((p, i) => {
    if (typeof p !== "string" || !Object.hasOwn(PLUGIN_PERMISSIONS, p)) c.fail(`cmd.permissions[${i}]`, `"${String(p)}" isn't one of ${Object.keys(PLUGIN_PERMISSIONS).join(", ")}`);
    else if (!permissions.includes(p as PluginPermission)) permissions.push(p as PluginPermission);
  });
  const contributes: PluginContributes = { windows: [], commands: [], settings: [] };
  const cb = m.contributes;
  if (cb !== undefined && !isObj(cb)) c.fail("cmd.contributes", "must be an object");
  else if (cb) {
    // Themes aren't plugins (themes.ts): a plugin that still lists them is told so.
    if (cb.themes !== undefined) c.fail("cmd.contributes.themes", "themes aren't part of plugins: share a theme as its own .json (cmd theme validate)");
    c.unknownKeys(cb, "cmd.contributes", ["windows", "commands", "settings", "themes"]);
    c.array(cb, "windows", "cmd.contributes").forEach((w, i) => {
      const at = `cmd.contributes.windows[${i}]`;
      if (!isObj(w)) return c.fail(at, "must be an object");
      c.unknownKeys(w, at, ["name", "title", "icon", "role", "description", "opens", "legacyKind"]);
      const name = c.string(w, "name", at, true);
      if (name !== undefined && !PLUGIN_NAME.test(name)) c.fail(`${at}.name`, `"${name}" must be lowercase letters, digits and dashes`);
      const role = w.role ?? "window";
      if (role !== "window" && role !== "widget") c.fail(`${at}.role`, `must be "window" or "widget"`);
      const t = c.string(w, "title", at, true);
      const ic = c.pluginIcon(w, "icon", at) ?? icon;
      const desc = c.string(w, "description", at, false);
      const opens = parseOpens(c, w.opens, `${at}.opens`);
      const legacy = c.string(w, "legacyKind", at, false);
      if (legacy !== undefined && !LEGACY_KIND.test(legacy)) c.fail(`${at}.legacyKind`, `"${legacy}" must be lowercase letters, digits and dashes (a kind cmd's own windows had)`);
      if (name && t) contributes.windows.push({ name, title: t, icon: ic, role: role as "window" | "widget", ...(desc ? { description: desc } : {}), ...(opens ? { opens } : {}), ...(legacy && LEGACY_KIND.test(legacy) ? { legacyKind: legacy } : {}) });
    });
    c.array(cb, "commands", "cmd.contributes").forEach((x, i) => {
      const at = `cmd.contributes.commands[${i}]`;
      if (!isObj(x)) return c.fail(at, "must be an object");
      c.unknownKeys(x, at, ["name", "title", "keys", "icon"]);
      const name = c.string(x, "name", at, true);
      if (name !== undefined && !PLUGIN_NAME.test(name)) c.fail(`${at}.name`, `"${name}" must be lowercase letters, digits and dashes`);
      const t = c.string(x, "title", at, true);
      const ic = c.icon(x, "icon", at, false);
      const keys = typeof x.keys === "string" ? [x.keys] : x.keys;
      if (keys !== undefined && (!Array.isArray(keys) || !keys.every(str))) c.fail(`${at}.keys`, `must be a shortcut or a list of them ("CmdOrCtrl+Alt+P")`);
      if (name && t) contributes.commands.push({ name, title: t, ...(Array.isArray(keys) && keys.length ? { keys: keys as string[] } : {}), ...(ic ? { icon: ic } : {}) });
    });
    c.array(cb, "settings", "cmd.contributes").forEach((s, i) => {
      const r = parseSetting(c, s, `cmd.contributes.settings[${i}]`);
      if (r) contributes.settings.push(r);
    });
    c.unique(contributes.windows, "cmd.contributes.windows");
    c.unique(contributes.commands, "cmd.contributes.commands");
    c.unique(contributes.settings, "cmd.contributes.settings");
  }
  if (contributes.windows.length && !paths.view) c.fail("cmd.view", "is required when the plugin contributes windows: they are drawn by its view half");
  if (c.errors.length) return { ok: false, errors: c.errors };
  return {
    ok: true,
    value: {
      id: id!,
      name: name!,
      version: version!,
      title: title!,
      ...(description ? { description } : {}),
      ...(license ? { license } : {}),
      ...(author ? { author } : {}),
      ...(homepage ? { homepage } : {}),
      icon,
      api: api!,
      ...(paths as Pick<PluginManifest, "main" | "view" | "styles">),
      permissions,
      contributes,
    },
  };
}

// ── the community index ──────────────────────────────────

/** Whether the index blocks this version of a plugin (or of a theme, `kind`), and why. A theme's version null: an installed file, which only a block of every version reaches. */
export function blockedBy(index: Pick<RegistryIndex, "blocked">, id: string, version: string | null, kind: "plugin" | "theme" = "plugin"): RegistryBlock | null {
  return index.blocked.find((b) => (b.kind ?? "plugin") === kind && b.id === id && (!b.versions || (version !== null && satisfiesApi(b.versions, version)))) ?? null;
}

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

/** Whether an index at `url` is on this Mac (file:, or http to localhost): only such an index may name assets on this Mac. */
export function isLocalIndex(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "file:" || (u.protocol === "http:" && LOOPBACK.includes(u.hostname));
  } catch {
    return false;
  }
}

/** https; a local index may also name file: and http to this Mac (tests, `cmd plugin pack`'s index). */
const assetUrl = (v: unknown, local: boolean) => {
  if (typeof v !== "string") return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || (local && isLocalIndex(v));
  } catch {
    return false;
  }
};

function parseEntry(c: Check, e: unknown, at: string, local: boolean): RegistryEntry | null {
  if (!isObj(e)) return c.fail(at, "must be an object"), null;
  const before = c.errors.length;
  c.unknownKeys(e, at, ["id", "title", "description", "author", "repo", "homepage", "icon", "version", "api", "asset", "sha256", "permissions", "contributes"]);
  const id = c.string(e, "id", at, true);
  if (id !== undefined && !PLUGIN_ID.test(id)) c.fail(`${at}.id`, `"${id}" isn't a plugin id ("jan.pomodoro")`);
  else if (id !== undefined && isBuiltinId(id)) c.fail(`${at}.id`, `"${id}": the publisher "${BUILTIN_PUBLISHER}" is kept for the plugins that come with cmd`);
  const title = c.string(e, "title", at, true);
  const description = c.string(e, "description", at, true);
  const author = c.string(e, "author", at, true);
  const repo = c.string(e, "repo", at, true);
  if (repo !== undefined && !/^https:\/\//.test(repo)) c.fail(`${at}.repo`, "must be an https URL");
  const homepage = c.string(e, "homepage", at, false);
  let icon: PluginIcon = { type: "generated" };
  if (e.icon !== undefined) {
    const v = e.icon;
    if (typeof v === "string" && ICON_NAMES.has(v)) icon = { type: "name", name: v };
    else if (typeof v === "string" && /^https:\/\/[^\s]+\.(svg|png)$/i.test(v)) icon = { type: "file", path: new URL(v).pathname.split("/").pop()!, url: v };
    else c.fail(`${at}.icon`, "must be a Phosphor icon name or the https URL of an .svg or .png");
  }
  const version = c.string(e, "version", at, true);
  if (version !== undefined && !parseVersion(version)) c.fail(`${at}.version`, `"${version}" must be a version like 1.0.0`);
  const api = c.string(e, "api", at, true);
  if (api !== undefined && !isVersionRange(api)) c.fail(`${at}.api`, `"${api}" isn't a version range`);
  if (!assetUrl(e.asset, local)) c.fail(`${at}.asset`, local ? "must be the URL of a .tgz: https, file: or http to this Mac" : "must be an https URL of a .tgz");
  if (typeof e.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(e.sha256)) c.fail(`${at}.sha256`, "must be 64 lowercase hex digits");
  const permissions = c.array(e, "permissions", at);
  permissions.forEach((p, i) => {
    if (typeof p !== "string" || !Object.hasOwn(PLUGIN_PERMISSIONS, p)) c.fail(`${at}.permissions[${i}]`, `"${String(p)}" isn't a permission`);
  });
  const contributes: RegistryContributes = { windows: [], commands: [], settings: [] };
  if (e.contributes !== undefined) {
    if (!isObj(e.contributes)) c.fail(`${at}.contributes`, "must be an object");
    else {
      c.unknownKeys(e.contributes, `${at}.contributes`, ["windows", "commands", "settings"]);
      const windows = c.array(e.contributes, "windows", `${at}.contributes`);
      if (!windows.every((w) => isObj(w) && str(w.title) && (w.role === "widget" || w.role === "window") && Object.keys(w).length === 2))
        c.fail(`${at}.contributes.windows`, 'must be a list of { "title", "role": "widget" or "window" }');
      else contributes.windows = windows.map((w) => ({ title: (w as { title: string }).title, role: (w as { role: "widget" | "window" }).role }));
      for (const k of ["commands", "settings"] as const) {
        const list = c.array(e.contributes, k, `${at}.contributes`);
        if (!list.every((x) => typeof x === "string")) c.fail(`${at}.contributes.${k}`, "must be a list of titles");
        else contributes[k] = list as string[];
      }
    }
  }
  if (c.errors.length > before) return null;
  return {
    id: id!,
    title: title!,
    description: description!,
    author: author!,
    repo: repo!,
    ...(homepage ? { homepage } : {}),
    icon,
    version: version!,
    api: api!,
    asset: e.asset as string,
    sha256: e.sha256 as string,
    permissions: permissions as PluginPermission[],
    contributes,
  };
}

/**
 * The community index, checked. A broken index (not version 1, no lists) is not ok; a broken
 * entry is left out and named in `problems`, so one bad entry doesn't empty the Library (the
 * registry's CI fails on any problem). An id listed twice keeps its first entry. `local`: the
 * index is on this Mac (isLocalIndex), so its assets may be too.
 */
export function parseRegistryIndex(json: unknown, o: { local?: boolean } = {}): { ok: true; index: RegistryIndex; problems: string[] } | { ok: false; errors: string[] } {
  if (!isObj(json)) return { ok: false, errors: ["the index must be a JSON object"] };
  if (json.version !== 1) return { ok: false, errors: [`version: ${JSON.stringify(json.version)} isn't an index version this cmd reads (1)`] };
  if (!Array.isArray(json.plugins)) return { ok: false, errors: ["plugins: must be an array"] };
  if (json.blocked !== undefined && !Array.isArray(json.blocked)) return { ok: false, errors: ["blocked: must be an array"] };
  if (json.themes !== undefined && !Array.isArray(json.themes)) return { ok: false, errors: ["themes: must be an array"] };
  const c = new Check();
  c.unknownKeys(json, "", ["$schema", "version", "plugins", "themes", "blocked"]);
  const plugins: RegistryEntry[] = [];
  json.plugins.forEach((e, i) => {
    const r = parseEntry(c, e, `plugins[${i}]`, !!o.local);
    if (!r) return;
    if (plugins.some((p) => p.id === r.id)) return c.fail(`plugins[${i}]`, `"${r.id}" is listed twice`);
    plugins.push(r);
  });
  const themes: ThemeEntry[] = [];
  ((json.themes as unknown[] | undefined) ?? []).forEach((e, i) => {
    const r = parseThemeEntry(e, `themes[${i}]`, c.errors, (v) => assetUrl(v, !!o.local));
    if (!r) return;
    if (themes.some((t) => t.id === r.id)) return c.fail(`themes[${i}]`, `"${r.id}" is listed twice`);
    themes.push(r);
  });
  const blocked: RegistryBlock[] = [];
  ((json.blocked as unknown[] | undefined) ?? []).forEach((b, i) => {
    const at = `blocked[${i}]`;
    if (!isObj(b)) return c.fail(at, "must be an object");
    if (b.kind !== undefined && b.kind !== "plugin" && b.kind !== "theme") return c.fail(`${at}.kind`, 'must be "plugin" or "theme" (absent: a plugin)');
    const theme = b.kind === "theme";
    if (typeof b.id !== "string" || !(theme ? THEME_ID : PLUGIN_ID).test(b.id)) return c.fail(at, theme ? "needs the id of a theme" : "needs the id of a plugin");
    if (!str(b.reason)) return c.fail(`${at}.reason`, "is required: what people are told");
    if (b.versions !== undefined && (typeof b.versions !== "string" || !isVersionRange(b.versions))) return c.fail(`${at}.versions`, 'must be a version range: "^1.0.0" or an exact "1.0.0"');
    blocked.push({ ...(theme ? { kind: "theme" as const } : {}), id: b.id, reason: (b.reason as string).trim(), ...(b.versions ? { versions: b.versions as string } : {}) });
  });
  return { ok: true, index: { version: 1, plugins, themes, blocked }, problems: c.errors };
}
