// Theme registry and the active theme: applyTheme writes a theme's tokens on
// :root and tells listeners (terminals, editors). Which theme is active is the
// app's business (the desktop picks it from the theme.* settings and tells the
// native window, apps/desktop/src/renderer/src/lib/theme.ts); the UI Workbench picks one
// from a menu.

import { useSyncExternalStore } from "react";
import type { SyntaxColors, TerminalColors, Theme } from "./types.ts";
import { LIGHT_VARS } from "../tokens.gen.ts";
import { themeTints } from "./tints.ts";

export { isTint, themeTints, TINTS, type TintName } from "./tints.ts";

const themes = new Map<string, Theme>();
/** The list as allThemes returns it, made again when a theme comes or goes (a theme file's), and who follows that. */
let list: Theme[] = [];
const listListeners = new Set<() => void>();
const listChanged = () => {
  list = [...themes.values()];
  listListeners.forEach((fn) => fn());
};

/** Add a theme (built-in, or one of your theme files); returns how to take it back. */
export function registerTheme(theme: Theme): () => void {
  themes.set(theme.id, theme);
  listChanged();
  return () => {
    if (themes.get(theme.id) === theme) unregisterTheme(theme.id);
  };
}

/** Take a theme away (its file was removed); one in use stays applied until the next applyTheme. */
export function unregisterTheme(id: string): void {
  if (themes.delete(id)) listChanged();
}

/** Themes came or went: the theme popups list them again, and the app picks its theme again (a setting may name the new one). */
export function onThemesChange(fn: () => void): () => void {
  listListeners.add(fn);
  return () => listListeners.delete(fn);
}

/** Every registered theme, kept current. */
export function useThemes(): Theme[] {
  return useSyncExternalStore(onThemesChange, allThemes);
}

export function themeFor(id: string): Theme | undefined {
  return themes.get(id);
}

export function allThemes(): Theme[] {
  return list;
}

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The terminal colours with defaults filled in. */
export function terminalColors(t: Theme): Required<TerminalColors> {
  return { ...t.terminal, background: t.terminal.background ?? t.colors.well };
}

/** The syntax colours with defaults from the terminal palette filled in. */
function syntaxColors(t: Theme): SyntaxColors {
  const p = t.terminal;
  return {
    keyword: p.magenta,
    string: p.green,
    number: p.yellow,
    comment: p.brightBlack,
    function: p.blue,
    type: p.cyan,
    property: p.brightBlue,
    heading: t.colors.text,
    punct: t.colors.textDim,
    cursor: p.cursor,
    selection: p.selectionBackground,
    ...t.syntax,
  };
}

/** Every CSS custom property a theme sets, name → value. */
export function themeVars(t: Theme): Record<string, string> {
  const vars: Record<string, string> = {};
  if (t.appearance === "light") for (const [k, v] of Object.entries(LIGHT_VARS)) vars[`--${k}`] = v;
  for (const [k, v] of Object.entries(t.colors)) vars[`--${kebab(k)}`] = v;
  for (const [k, v] of Object.entries(syntaxColors(t))) vars[`--syn-${k}`] = v;
  // Git states in file windows, from the terminal palette.
  const p = t.terminal;
  for (const [k, v] of Object.entries({ added: p.green, modified: p.yellow, deleted: p.red, conflict: p.magenta })) vars[`--git-${k}`] = v;
  // Chart series, in order (--chart-N, theme.tokens.json): the terminal's colours.
  [p.blue, p.green, p.yellow, p.magenta, p.cyan, p.red].forEach((c, i) => (vars[`--chart-${i + 1}`] = c));
  // What a person can colour a window with (--tint-*).
  for (const [k, v] of Object.entries(themeTints(t))) vars[`--tint-${k}`] = v;
  for (const [k, v] of Object.entries(t.vars ?? {})) vars[`--${k}`] = v;
  return vars;
}

// ── the active theme ───────────────────────────────────

let current: Theme | undefined;
let applied: string[] = [];
const listeners = new Set<() => void>();

/** The theme in use; the built-in dark one until settings arrive. */
export function currentTheme(): Theme {
  return current ?? themes.get("dark") ?? themes.values().next().value!;
}

export function onThemeChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useTheme(): Theme {
  return useSyncExternalStore(onThemeChange, currentTheme);
}

/** The theme for an appearance choice: unknown ids (a removed theme) fall back to the built-in of that appearance. */
export function resolveTheme(appearance: "dark" | "light", darkId: string, lightId: string): Theme {
  const t = themes.get(appearance === "dark" ? darkId : lightId);
  return t?.appearance === appearance ? t : (themes.get(appearance) ?? currentTheme());
}

/** Keep the theme in localStorage for the next launch's first frame (not when the URL says it: see bootTheme). */
let remember = true;

/** Make this the active theme: its tokens on :root, listeners told. */
export function applyTheme(t: Theme): void {
  const root = document.documentElement.style;
  const vars = themeVars(t);
  for (const name of applied) if (!(name in vars)) root.removeProperty(name);
  for (const [name, value] of Object.entries(vars)) root.setProperty(name, value);
  applied = Object.keys(vars);
  document.documentElement.dataset.appearance = t.appearance;
  root.colorScheme = t.appearance;
  if (t === current) return;
  current = t;
  // The next launch paints its first frame in this theme (see boot).
  if (remember)
    try {
      localStorage.setItem("cmd.theme", t.id);
    } catch {}
  else {
    const url = new URL(location.href); // a reload (⌘R) starts in it too
    url.searchParams.set("theme", t.id);
    history.replaceState(history.state, "", url);
  }
  listeners.forEach((fn) => fn());
}

/** Before settings arrive: the theme the last run used, so the first frame isn't the wrong one. */
export function bootTheme(): void {
  // The desktop app loads its pages with ?theme= (the main process keeps the last one), which
  // spares the first frame localStorage: opening it blocks ~15 ms. Other pages (the web app) keep it there.
  let id = new URLSearchParams(location.search).get("theme");
  if (id) remember = false;
  else
    try {
      id = localStorage.getItem("cmd.theme");
    } catch {}
  applyTheme((id && themes.get(id)) || currentTheme());
}
