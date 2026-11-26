// Window type registry. Every kind of window (terminal, browser, files, text,
// and the ones plugins add, plugin:<id>/<name>) is a WindowType: what it is, what
// it can open, and how its state is created and updated. The core stores each
// window's state as opaque JSON, so new types need no protocol or storage changes.
// Types come and go (a plugin turned on or off): onChange hears it. Windows of a
// type that is gone stay, with their state, until it comes back.
//
// The UI half of a type (its view, title-bar meta, menus) is registered
// separately in the renderer (apps/desktop/src/renderer/src/windows/).

import type { WindowTypeInfo } from "@cmd/protocol";

/** Something to open: a folder/file path or a URL. */
export type OpenTarget = { type: "path"; path: string; isDir: boolean; ext: string; looksText: () => boolean } | { type: "url"; url: string; scheme: string };

export interface OpenRule {
  /** Opens folders. */
  folders?: boolean;
  /** Opens files with these extensions (lowercase, no dot; "makefile" matches the bare name). */
  extensions?: string[];
  /** Opens files that look like text (no NUL bytes, size ≤ TEXT_MAX_BYTES). Least specific. */
  text?: boolean;
  /** Opens URLs with these schemes ("http", "https"). */
  schemes?: string[];
  /** Tie-breaker between types matching equally specifically (higher wins). */
  priority?: number;
}

export interface WindowType<S extends Record<string, unknown> = Record<string, unknown>> {
  kind: string;
  /** "Browser", "Files", … */
  title: string;
  /** Phosphor icon name. */
  icon: string;
  /** An image to draw instead of `icon` (a plugin's: cmd-plugin://… or a generated data: URL). */
  iconUrl?: string;
  /** The plugin that adds it. */
  plugin?: string;
  /** Its plugin comes with cmd: Settings → Plugins and New… list it with cmd's own. */
  builtin?: boolean;
  /**
   * "window" (default): where you work; File menu, `open`, routing.
   * "widget": shows something at a glance; offered in New… (docs/16-widgets.md).
   */
  role?: "window" | "widget";
  /** One line for New…. */
  description?: string;
  /**
   * What kind of window it is. "developer": for seeing what cmd records and
   * does; offered only while the widgets.developer setting is on.
   */
  tags?: string[];
  /** What `open <target>` (shell, file tree, palette) can route to this type. */
  opens?: OpenRule;
  /** Turn a matched open target into create input. */
  fromTarget?(target: OpenTarget): Record<string, unknown>;
  /** Initial state and title from create input (throws on invalid input). */
  create(input: Record<string, unknown>): { state: S; title: string };
  /** Apply a state patch from the UI (navigation, …); return the new state and maybe a title. */
  update?(state: S, patch: Record<string, unknown>): { state: S; title?: string };
  /**
   * What a paired device may see of a window's state (remote/policy.ts): none unless a
   * type says, so a new type's state (a browser's history, a file's path) never leaks by default.
   */
  remoteState?(state: S): Record<string, unknown>;
}

export class WindowTypes {
  #types = new Map<string, WindowType>();
  #listeners = new Set<() => void>();

  register<S extends Record<string, unknown>>(type: WindowType<S>): void {
    if (this.#types.has(type.kind)) throw new Error(`window type already registered: ${type.kind}`);
    this.#types.set(type.kind, type as unknown as WindowType);
    this.#changed();
  }

  /** Take a type out (its plugin was turned off); its windows stay. */
  unregister(kind: string): void {
    if (this.#types.delete(kind)) this.#changed();
  }

  /** Types were registered or taken out (after start: plugins). Returns the function that stops listening. */
  onChange(fn: () => void): () => void {
    this.#listeners.add(fn);
    return () => void this.#listeners.delete(fn);
  }

  #changed(): void {
    for (const fn of [...this.#listeners]) fn();
  }

  get(kind: string): WindowType | undefined {
    return this.#types.get(kind);
  }

  all(): WindowType[] {
    return [...this.#types.values()];
  }

  /** Serializable description for the UI, CLI and shell integration. */
  info(): WindowTypeInfo[] {
    return this.all().map((t) => ({ kind: t.kind, title: t.title, icon: t.icon, ...(t.iconUrl ? { iconUrl: t.iconUrl } : {}), opens: t.opens ?? {}, role: t.role ?? "window", ...(t.description ? { description: t.description } : {}), ...(t.tags?.length ? { tags: t.tags } : {}) }));
  }

  /**
   * The type that should open a target: an explicit override first ("ext:kind"),
   * then the most specific rule (scheme / extension > folder > looks-like-text),
   * then priority. null = none of ours (use the default app).
   */
  resolve(target: OpenTarget, overrides: Record<string, string> = {}): WindowType | null {
    return this.candidates(target, overrides)[0] ?? null;
  }

  /** Every type that can open a target, the one `resolve` picks first (Open With). */
  candidates(target: OpenTarget, overrides: Record<string, string> = {}): WindowType[] {
    const scored: { t: WindowType; score: number }[] = [];
    const chosen = target.type === "path" && !target.isDir ? this.get(overrides[target.ext] ?? "") : undefined;
    for (const t of this.all()) {
      const r = t.opens;
      let specificity = 0;
      if (t === chosen) specificity = 4;
      else if (!r) continue;
      else if (target.type === "url") {
        if (r.schemes?.includes(target.scheme)) specificity = 3;
      } else if (target.isDir) {
        if (r.folders) specificity = 2;
      } else if (r.extensions?.includes(target.ext)) {
        specificity = 3;
      } else if (r.text && target.looksText()) {
        specificity = 1;
      }
      if (specificity) scored.push({ t, score: specificity * 1000 + (r?.priority ?? 0) });
    }
    // Stable: equal scores keep registration order, as resolve always did.
    return scored.sort((a, b) => b.score - a.score).map((x) => x.t);
  }
}

/** Parses the open.handlers setting: "md: browser, log: text" → { md: "browser", log: "text" }. */
export function parseOverrides(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of s.split(",")) {
    const [ext, kind] = part.split(":").map((x) => x?.trim().toLowerCase().replace(/^\./, ""));
    if (ext && kind) out[ext] = kind;
  }
  return out;
}

/** The open.handlers setting with `ext` set to `kind` (null: back to cmd's choice); the others kept in order. */
export function withOverride(s: string, ext: string, kind: string | null): string {
  const o = parseOverrides(s);
  delete o[ext];
  if (kind) o[ext] = kind;
  return Object.entries(o)
    .map(([e, k]) => `${e}: ${k}`)
    .join(", ");
}
