// Themes: plain data, not plugins (docs/62-themes.md). A theme is one JSON file in the shape
// @cmd/ui draws with (ThemeData here, `Theme` in @cmd/ui/themes/types: the two are kept the same
// by test/theme-shape.test.ts, as neither package may import the other). Here, what the core,
// the app, the CLI and the registry's CI share: the strict parser (parseTheme), the preview the
// index and the website draw a theme with, the community index's theme entries, and the
// themes.* methods and event (taken into Methods and CoreEvent like Workspace Actions).

import type { ParseResult } from "./plugin-check.ts";
import type { RegistryBlock } from "./plugins.ts";

// ── the shape ────────────────────────────────────────────

/** Terminal colours, as xterm.js takes them. */
export interface ThemeTerminalColors {
  /** Defaults to the theme's `well`, so terminals sit flush in their windows. */
  background?: string;
  foreground: string;
  cursor: string;
  selectionBackground: string;
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
}

/** Editor and Markdown syntax colours; unset ones come from the terminal palette. */
export interface ThemeSyntaxColors {
  keyword: string;
  string: string;
  number: string;
  comment: string;
  function: string;
  type: string;
  property: string;
  heading: string;
  punct: string;
  cursor: string;
  selection: string;
}

/** The colours every theme sets (each becomes --<kebab-case name>). */
export interface ThemeUiColors {
  bg: string;
  bgSidebar: string;
  bgElevated: string;
  well: string;
  text: string;
  textDim: string;
  icon: string;
  accent: string;
  link: string;
  match: string;
  ink: string;
  scrim: string;
  stateNeeds: string;
  stateDone: string;
  stateWorking: string;
  stateIdle: string;
}

/** A theme, as a file holds it and @cmd/ui registers it (its `Theme`). */
export interface ThemeData {
  id: string;
  title: string;
  appearance: "dark" | "light";
  colors: ThemeUiColors;
  terminal: ThemeTerminalColors;
  syntax?: Partial<ThemeSyntaxColors>;
  /** Other tokens, by name without the dashes: only those in THEME_VARS, each a colour or a number as it says. */
  vars?: Readonly<Record<string, string>>;
}

// ── names and limits ─────────────────────────────────────

/** Env var: moves the user's themes (~/.cmd/themes; tests and e2e use a throwaway). */
export const THEMES_ENV = { home: "CMD_THEMES_HOME" } as const;

/** A theme id: lowercase letters, digits and inner dashes, optionally after a publisher and a dot ("jan.sunrise", "sunrise"). */
export const THEME_ID = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*\.)?[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The largest theme file cmd reads or downloads. */
export const THEME_MAX_BYTES = 256 * 1024;

/**
 * The ids of the themes that come with cmd (@cmd/ui/themes/builtin; a test keeps the two the same).
 * A user theme with one of them is listed with an error and never applied: it can't stand in for a built-in.
 */
export const BUILTIN_THEME_IDS: readonly string[] = [
  "dark", "light", "pastel-dark", "pastel-light", "ayu-dark", "ayu-mirage", "ayu-light", "catppuccin-mocha", "catppuccin-latte",
  "dracula", "everforest-dark", "everforest-light", "github-dark", "github-light", "gruvbox-dark", "gruvbox-light",
  "kanagawa-wave", "kanagawa-dragon", "kanagawa-lotus", "nord", "one-dark", "rose-pine", "rose-pine-moon", "rose-pine-dawn",
  "solarized-dark", "solarized-light", "tokyo-night", "tokyo-night-storm", "tokyo-night-day",
];

/** A colour in a theme file: #rrggbb or #rrggbbaa. Nothing else (no names, functions or URLs) reaches a style. */
export const THEME_COLOR = /^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/;

/**
 * The tokens a theme may set beyond its colours (`vars`), and what each takes: a colour (THEME_COLOR) or a
 * number from 0 to 1. Every name is a token of @cmd/ui's (a test checks); anything else in `vars` is an error.
 */
export const THEME_VARS: Readonly<Record<string, "color" | "number">> = {
  "on-accent": "color",
  knob: "color",
  folder: "color",
  danger: "color",
  warning: "color",
  success: "color",
  info: "color",
  "text-faint": "color",
  "bg-hover": "color",
  "bg-selected": "color",
  separator: "color",
  "field-bg": "color",
  "popover-bg": "color",
  "code-bg": "color",
  "input-bg": "color",
  "control-bg": "color",
  "switch-off": "color",
  "window-bg": "color",
  "window-bar-bg": "color",
  "toolbar-bg": "color",
  "window-highlight": "color",
  "scrollbar-tint": "color",
  "tint-red": "color",
  "tint-orange": "color",
  "tint-yellow": "color",
  "tint-green": "color",
  "tint-teal": "color",
  "tint-blue": "color",
  "tint-purple": "color",
  "tint-pink": "color",
  "media-ink": "color",
  "window-dim": "number",
  "window-elevation": "number",
  "focus-glow": "number",
  "disabled-opacity": "number",
};

const COLORS: readonly (keyof ThemeUiColors)[] = ["bg", "bgSidebar", "bgElevated", "well", "text", "textDim", "icon", "accent", "link", "match", "ink", "scrim", "stateNeeds", "stateDone", "stateWorking", "stateIdle"];
const TERMINAL: readonly (keyof ThemeTerminalColors)[] = ["foreground", "cursor", "selectionBackground", "black", "red", "green", "yellow", "blue", "magenta", "cyan", "white", "brightBlack", "brightRed", "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite"];
const SYNTAX: readonly (keyof ThemeSyntaxColors)[] = ["keyword", "string", "number", "comment", "function", "type", "property", "heading", "punct", "cursor", "selection"];
const NUMBER = /^(?:0(?:\.\d{1,4})?|1(?:\.0{1,4})?)$/;

// ── parsing ──────────────────────────────────────────────

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
/** A one-line text: no control characters, at most `max` characters. */
const line = (v: unknown, max: number) => typeof v === "string" && v.trim() !== "" && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);

/**
 * A theme file's JSON, checked strictly: every problem with where it is. Unknown fields are errors (a
 * typo would otherwise do nothing), colours are #rrggbb or #rrggbbaa, `vars` only names THEME_VARS.
 * Doesn't check the id against the built-ins: listing does (BUILTIN_THEME_IDS).
 */
export function parseTheme(json: unknown): ParseResult<ThemeData> {
  if (!isObj(json)) return { ok: false, errors: ["a theme must be a JSON object"] };
  const errors: string[] = [];
  const fail = (at: string, msg: string) => void errors.push(`${at}: ${msg}`);
  const unknown = (o: Obj, at: string, known: readonly string[]) => {
    for (const k of Object.keys(o)) if (!known.includes(k)) fail(at ? `${at}.${k}` : k, `isn't a field cmd knows (${known.join(", ")})`);
  };
  unknown(json, "", ["$schema", "id", "title", "appearance", "colors", "terminal", "syntax", "vars"]);
  if (typeof json.id !== "string" || !THEME_ID.test(json.id) || json.id.length > 80) fail("id", `must be lowercase letters, digits and dashes, optionally after a publisher and a dot ("jan.sunrise")`);
  if (!line(json.title, 80)) fail("title", "must be a name of at most 80 characters");
  if (json.appearance !== "dark" && json.appearance !== "light") fail("appearance", `must be "dark" or "light"`);
  const colors = (o: unknown, at: string, keys: readonly string[], required: readonly string[]) => {
    if (!isObj(o)) return fail(at, "must be an object");
    unknown(o, at, keys);
    for (const k of keys) {
      if (o[k] === undefined) {
        if (required.includes(k)) fail(`${at}.${k}`, "is required");
      } else if (typeof o[k] !== "string" || !THEME_COLOR.test(o[k] as string)) fail(`${at}.${k}`, `must be a colour like "#1e1e2e" (or "#1e1e2e80" with alpha)`);
    }
  };
  colors(json.colors, "colors", COLORS, COLORS);
  colors(json.terminal, "terminal", ["background", ...TERMINAL], TERMINAL);
  if (json.syntax !== undefined) colors(json.syntax, "syntax", SYNTAX, []);
  if (json.vars !== undefined) {
    if (!isObj(json.vars)) fail("vars", "must be an object");
    else
      for (const [k, v] of Object.entries(json.vars)) {
        const kind = Object.hasOwn(THEME_VARS, k) ? THEME_VARS[k] : undefined;
        if (!kind) fail(`vars.${k}`, `isn't a token a theme can set (${Object.keys(THEME_VARS).join(", ")})`);
        else if (typeof v !== "string" || !(kind === "color" ? THEME_COLOR : NUMBER).test(v)) fail(`vars.${k}`, kind === "color" ? `must be a colour like "#1e1e2e"` : `must be a number from 0 to 1, as a string ("0.5")`);
      }
  }
  if (errors.length) return { ok: false, errors };
  const pick = <T>(o: Obj, keys: readonly string[]) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])) as T;
  return {
    ok: true,
    value: {
      id: json.id as string,
      title: (json.title as string).trim(),
      appearance: json.appearance as "dark" | "light",
      colors: pick<ThemeUiColors>(json.colors as Obj, COLORS),
      terminal: pick<ThemeTerminalColors>(json.terminal as Obj, ["background", ...TERMINAL]),
      ...(json.syntax !== undefined ? { syntax: pick<Partial<ThemeSyntaxColors>>(json.syntax as Obj, SYNTAX) } : {}),
      ...(json.vars !== undefined ? { vars: { ...(json.vars as Record<string, string>) } } : {}),
    },
  };
}

/** A theme file's bytes: at most THEME_MAX_BYTES, UTF-8 JSON, then parseTheme. */
export function parseThemeFile(bytes: Uint8Array | string): ParseResult<ThemeData> {
  const size = typeof bytes === "string" ? new TextEncoder().encode(bytes).length : bytes.length;
  if (size > THEME_MAX_BYTES) return { ok: false, errors: [`it is over ${THEME_MAX_BYTES / 1024} KB, more than a theme can be`] };
  let json: unknown;
  try {
    json = JSON.parse(typeof bytes === "string" ? bytes : new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { ok: false, errors: ["it isn't valid JSON"] };
  }
  return parseTheme(json);
}

// ── the preview ──────────────────────────────────────────

/**
 * The terminal colours a preview shows, in this order (the index's `preview.colors` and the website's
 * swatches): red, green, yellow, blue, magenta, cyan, bright black, white.
 */
export const PREVIEW_COLORS = ["red", "green", "yellow", "blue", "magenta", "cyan", "brightBlack", "white"] as const satisfies readonly (keyof ThemeTerminalColors)[];
/** The swatches' names, in PREVIEW_COLORS' order. */
export const PREVIEW_COLOR_NAMES = ["Red", "Green", "Yellow", "Blue", "Magenta", "Cyan", "Bright black", "White"] as const;

/** What a theme looks like in a few colours: the index's `preview`, the Library's and the website's cards. */
export interface ThemePreview {
  /** The terminal's background (the theme's `well` when it sets none). */
  background: string;
  foreground: string;
  accent: string;
  /** The terminal colours in PREVIEW_COLORS' order. */
  colors: string[];
}

/** A theme's preview, as `cmd theme validate` writes it into an index entry and the registry's CI expects it. */
export function themePreview(t: ThemeData): ThemePreview {
  return { background: t.terminal.background ?? t.colors.well, foreground: t.terminal.foreground, accent: t.colors.accent, colors: PREVIEW_COLORS.map((k) => t.terminal[k]) };
}

// ── the community index ──────────────────────────────────

/** A theme in the community index (its top-level `themes`): where its file is and the file's sha256. */
export interface ThemeEntry {
  id: string;
  title: string;
  author: string;
  description: string;
  appearance: "dark" | "light";
  /** Its source repository (https URL). */
  repo: string;
  version: string;
  /** The https URL of the theme's .json. */
  asset: string;
  /** Hex sha256 of `asset`; installing refuses anything else. */
  sha256: string;
  preview: ThemePreview;
}

/** One index theme entry, checked: its problems pushed to `errors` (each "<at>.<field>: …"), null when it has any. `assetOk` says which asset URLs this index may name. */
export function parseThemeEntry(e: unknown, at: string, errors: string[], assetOk: (url: unknown) => boolean): ThemeEntry | null {
  const before = errors.length;
  const fail = (k: string, msg: string) => void errors.push(`${at}${k ? `.${k}` : ""}: ${msg}`);
  if (!isObj(e)) return fail("", "must be an object"), null;
  const known = ["id", "title", "author", "description", "appearance", "repo", "version", "asset", "sha256", "preview"];
  for (const k of Object.keys(e)) if (!known.includes(k)) fail(k, `isn't a field cmd knows (${known.join(", ")})`);
  if (typeof e.id !== "string" || !THEME_ID.test(e.id)) fail("id", `isn't a theme id ("jan.sunrise")`);
  else if (BUILTIN_THEME_IDS.includes(e.id)) fail("id", `"${e.id}" is the id of a theme that comes with cmd`);
  for (const k of ["title", "author"]) if (!line(e[k], 80)) fail(k, "must be a non-empty line of at most 80 characters");
  if (!line(e.description, 300)) fail("description", "must be a non-empty line of at most 300 characters");
  if (e.appearance !== "dark" && e.appearance !== "light") fail("appearance", `must be "dark" or "light"`);
  if (typeof e.repo !== "string" || !/^https:\/\/\S+$/.test(e.repo)) fail("repo", "must be an https URL");
  if (typeof e.version !== "string" || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(e.version)) fail("version", "must be a version like 1.0.0");
  if (!assetOk(e.asset) || !/\.json$/i.test(new URL(String(e.asset), "https://x/").pathname)) fail("asset", "must be the https URL of the theme's .json");
  if (typeof e.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(e.sha256)) fail("sha256", "must be 64 lowercase hex digits");
  const p = e.preview;
  if (!isObj(p)) fail("preview", "must be { background, foreground, accent, colors }");
  else {
    for (const k of Object.keys(p)) if (!["background", "foreground", "accent", "colors"].includes(k)) fail(`preview.${k}`, "isn't a field cmd knows (background, foreground, accent, colors)");
    for (const k of ["background", "foreground", "accent"]) if (typeof p[k] !== "string" || !THEME_COLOR.test(p[k] as string)) fail(`preview.${k}`, `must be a colour like "#1e1e2e"`);
    if (!Array.isArray(p.colors) || p.colors.length > 8 || !p.colors.every((c) => typeof c === "string" && THEME_COLOR.test(c))) fail("preview.colors", "must be at most 8 colours: the terminal's red, green, yellow, blue, magenta, cyan, bright black and white");
  }
  if (errors.length > before) return null;
  const pv = p as Obj;
  return {
    id: e.id as string,
    title: (e.title as string).trim(),
    author: (e.author as string).trim(),
    description: (e.description as string).trim(),
    appearance: e.appearance as "dark" | "light",
    repo: e.repo as string,
    version: e.version as string,
    asset: e.asset as string,
    sha256: e.sha256 as string,
    preview: { background: pv.background as string, foreground: pv.foreground as string, accent: pv.accent as string, colors: [...(pv.colors as string[])] },
  };
}

// ── what the core reports ────────────────────────────────

/** A theme file in the themes home, as the app, the CLI and the Library see it. */
export interface UserTheme {
  /** From the file's name (<id>.json). */
  id: string;
  /** The file. */
  path: string;
  /** The parsed theme; absent when the file is broken. */
  theme?: ThemeData;
  /** Why it isn't applied: the file is broken, names another id, or would stand in for a built-in. */
  error?: string;
  /** The community index blocks it: why. Not applied either. */
  blocked?: string;
}

/** What the store knows of the index's themes. */
export interface ThemeRegistryList {
  /** The index's address (PLUGINS_INDEX_URL: one index for plugins and themes). */
  url: string;
  entries: ThemeEntry[];
  /** The index's blocks of themes. */
  blocked: RegistryBlock[];
  /** When it was last read; null: never. */
  fetchedAt: number | null;
  /** It couldn't be read: the entries are the last good ones. */
  error?: string;
}

// ── methods, events ──────────────────────────────────────

/** Themes' events, part of CoreEvent (rpc.ts). */
export type ThemesEvent =
  /** A theme file came, went or changed (installed, uninstalled, edited by hand), or a block reached it: every user theme, as themes.list. */
  { type: "themes.changed"; themes: UserTheme[] };

/** Themes' RPC methods, part of `Methods` (rpc.ts). */
export interface ThemesMethods {
  /** Your themes (the themes home's <id>.json files); changes arrive as themes.changed. `home`: where they are (null: a core without one). */
  "themes.list": { params: {}; result: { home: string | null; themes: UserTheme[] } };
  /** The community index's themes (the same index and copy as plugins.registry, the method), read again when `refresh` or at most daily. */
  "themes.registry": { params: { refresh?: boolean }; result: ThemeRegistryList };
  /**
   * Install a theme: from the index by id (its file, sha256 checked, its id and appearance the entry's), a file on this
   * Mac, or a URL with its sha256. Checked with parseTheme; refused when blocked or when its id is a built-in's.
   */
  "themes.install": { params: { id: string } | { path: string } | { url: string; sha256: string }; result: UserTheme };
  /** Delete a theme file from the themes home; a setting that named it falls back to the built-in. */
  "themes.uninstall": { params: { id: string }; result: null };
}
