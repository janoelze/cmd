import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { SearchStatus } from "@cmd/protocol";
import { Highlight, ICON, Icon, IconButton, iconNode, Menu, reducedMotion, timing, type IconName, type MenuItemProps } from "@cmd/ui";
import { IndexRing } from "../components/IndexRing.tsx";

export interface PaletteItem {
  id: string;
  /** "Commands", "Sessions", "Workspaces", "Windows"… */
  group: string;
  label: string;
  /** The icon before the label. */
  icon?: IconName;
  hint?: string;
  /** Second line (search results): agent · folder · when. */
  meta?: string;
  /** Matching passage; \x01…\x02 mark highlighted terms. */
  snippet?: string | null;
  run: () => void;
  /** ⌘↵ (Workspace picker: open in a new app window). */
  runAlt?: () => void;
  /**
   * What else the row can do (New…'s made windows: Rename…, Delete…), in a menu that a ⋯
   * on the row, a right-click or ⌃↵ opens. Choosing one leaves the palette open.
   */
  actions?: readonly (MenuItemProps | null)[];
}

const PREFIX: Record<string, string> = { ">": "Commands", "@": "Sessions" };
/** A group's name over search results, where it differs (the open sessions and windows). */
const HEADING: Record<string, string> = { Sessions: "Open" };
/** `?query` searches agent transcripts (async, in the core). */
export const SEARCH_PREFIX = "?";
/** `:12` (or `:12:5`, a column too) goes to that line in the selected text window (shell/palette.ts lineItems). */
export const LINE_PREFIX = ":";

/** Subsequence match; earlier and tighter matches score higher. */
function score(label: string, q: string): number {
  if (!q) return 1;
  const s = label.toLowerCase();
  const direct = s.indexOf(q);
  if (direct >= 0) return 100 - direct;
  let i = 0;
  let gaps = 0;
  for (const ch of q) {
    const j = s.indexOf(ch, i);
    if (j < 0) return 0;
    gaps += j - i;
    i = j + 1;
  }
  return Math.max(1, 50 - gaps);
}

/** A group's place in `groups`; unknown groups go last. */
const rank = (groups: string[], g: string) => (groups.indexOf(g) + 1 || groups.length + 1);

// Arrow keys drawn as Phosphor glyphs: the text arrows (↑↓↵) sit low and thin in the UI font.
const KEY_GLYPHS: Record<string, IconName> = { "↑": "arrow-up", "↓": "arrow-down", "←": "arrow-left", "→": "arrow-right", "↵": "arrow-elbow-down-left" };

/** Keys in a palette footer, e.g. <Keys k="⌘↵" />: one cap per key, the glyph centred in it, arrows drawn as icons. */
export function Keys({ k }: { k: string }) {
  return (
    <span className="palette-keys">
      {[...k].map((c, i) => (
        <kbd key={i} className="palette-key">
          {KEY_GLYPHS[c] ? <Icon name={KEY_GLYPHS[c]} size={ICON.disclosure} weight="bold" /> : c}
        </kbd>
      ))}
    </span>
  );
}

export function Palette({
  items,
  recent = [],
  onRun,
  onClose,
  closing,
  initialQuery = "",
  search,
  searchGroups = [],
  searchStatus,
  dynamic,
  fallback,
  groups,
  placeholder = "Type a command, @session, ?search…",
  footer,
  emptyText,
  label,
}: {
  items: PaletteItem[];
  /** Recently run item ids, most recent first; ranked first. */
  recent?: string[];
  onRun?: (id: string) => void;
  onClose: () => void;
  /** On its way out (fading, no longer taking input). */
  closing?: boolean;
  initialQuery?: string;
  /** The search for `?query`: it may `show` what it has so far, as each source answers, before it resolves. */
  search?: (text: string, show: (items: PaletteItem[]) => void) => Promise<PaletteItem[] | void>;
  /** Groups of `items` that `?query` matches too, listed before what `search` finds (open windows). */
  searchGroups?: string[];
  /** Shown in the footer while searching, e.g. "3,836 sessions indexed". */
  searchStatus?: SearchStatus | null;
  /** Extra items computed from the raw query (e.g. "Open <url>"), listed first. */
  dynamic?: (query: string) => PaletteItem[];
  /** Items computed from the raw query, listed last (e.g. "Make a window: …"). */
  fallback?: (query: string) => PaletteItem[];
  /**
   * Groups in the order they are listed, whatever the query: matches are
   * ranked within their group, and each group is labelled once (the New… picker).
   */
  groups?: string[];
  placeholder?: string;
  /** Replaces the footer's hints (pickers other than the command palette). */
  footer?: React.ReactNode;
  /**
   * When nothing matches. With `fallback`, it may take the query and is shown above the
   * fallback's rows when they are all there is (New…: "Nothing matches “x”. Press ↵ to make it with Magic.").
   */
  emptyText?: string | ((query: string) => string);
  /** Its accessible name ("Command Palette"); the placeholder if not given. */
  label?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [active, setActive] = useState(0);
  const [found, setFound] = useState<PaletteItem[] | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // The row whose actions are open, and its ⋯ (the menu's anchor).
  const [acting, setActing] = useState<PaletteItem | null>(null);
  const more = useRef<HTMLElement | null>(null);
  // Prefixes only where they mean something: ? with a search, > and @ with their groups.
  const searching = !!search && query.startsWith(SEARCH_PREFIX);
  const searchText = searching ? query.slice(1).trim() : "";

  useEffect(() => input.current?.focus(), []);
  // Leaving, it gives focus back at once (it's no longer taking input while it fades).
  const before = useRef(document.activeElement as HTMLElement | null);
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (closing && (!at || at === document.body || box.current?.contains(at))) before.current?.focus?.();
  }, [closing]);

  // Debounced transcript search; stale responses are dropped. The last results stay
  // until the next ones arrive, so the list doesn't collapse with every key.
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!searching || !search) return (setFound(null), setPending(false));
    if (!searchText) return (setFound([]), setPending(false));
    setPending(true);
    let live = true;
    const t = setTimeout(() => {
      const show = (r: PaletteItem[]) => live && setFound(r);
      void search(searchText, show).then(
        (r) => live && (r && setFound(r), setPending(false)),
        () => live && setPending(false),
      );
    }, 120);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [searching, searchText, search]);

  // `own`: how many results are the items' and dynamic's, not the fallback's.
  const [results, own] = useMemo((): [PaletteItem[], number] => {
    if (searching) {
      const q = searchText.toLowerCase();
      const here = q
        ? items
            .filter((it) => searchGroups.includes(it.group))
            .map((it) => ({ it, s: score(it.meta ? `${it.label} ${it.meta}` : it.label, q) }))
            .filter((x) => x.s > 0)
            .sort((a, b) => b.s - a.s)
            .slice(0, 8)
            .map((x) => x.it)
        : [];
      const xs = [...here, ...(found ?? [])];
      return [xs, xs.length];
    }
    const extra = dynamic?.(query) ?? [];
    const prefixed = PREFIX[query[0] ?? ""];
    const group = prefixed && items.some((it) => it.group === prefixed) ? prefixed : undefined;
    const q = (group ? query.slice(1) : query).trim().toLowerCase();
    const matched = items
      .filter((it) => !group || it.group === group)
      .map((it) => {
        // The second line (a workspace's folder) matches too: "src/cmd" finds it.
        const s = score(it.meta ? `${it.label} ${it.meta}` : it.label, q);
        const r = recent.indexOf(it.id);
        // Recent items first when the query is empty; a small boost otherwise.
        return { it, s: s > 0 && r >= 0 ? s + (q ? 10 : 1000) - r : s };
      })
      .filter((x) => x.s > 0)
      .sort((a, b) => (groups ? rank(groups, a.it.group) - rank(groups, b.it.group) : 0) || b.s - a.s)
      .slice(0, 50)
      .map((x) => x.it);
    return [[...extra, ...matched, ...(fallback?.(query) ?? [])], extra.length + matched.length];
  }, [items, query, recent, searching, searchText, searchGroups, found, dynamic, fallback, groups]);

  // The highlighted row: the first for a new query; once moved, the same item while results arrive above it.
  const moved = useRef<string | null>(null);
  const pick = (i: number) => (setActive(i), (moved.current = results[i]?.id ?? null));
  useEffect(() => ((moved.current = null), setActive(0)), [query]);
  useEffect(() => {
    if (!moved.current) return;
    const i = results.findIndex((it) => it.id === moved.current);
    // Gone (a row deleted from its actions): the row now in its place, or the last.
    setActive((a) => (i >= 0 ? i : Math.min(a, Math.max(0, results.length - 1))));
  }, [results]);
  // Keep the active row in view as ↑↓ move past the list's edge (not on hover: the list would move under the mouse).
  const byKey = useRef(false);
  useEffect(() => {
    if (byKey.current) list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
    byKey.current = false;
  }, [active]);

  const run = (it: PaletteItem | undefined, alt = false) => {
    if (!it) return;
    onClose();
    onRun?.(it.id);
    (alt && it.runAlt ? it.runAlt : it.run)();
  };

  const empty = searching
    ? searchText
      ? found === null || pending
        ? "Searching…"
        : "Nothing matches."
      : 'Search open windows and past Claude Code and Codex sessions. "Phrases" and -exclusions work.'
    : typeof emptyText === "function"
      ? emptyText(query.trim())
      : (emptyText ?? "Nothing matches. Type ? to search past agent sessions.");
  // Only the fallback's rows for a typed query: say so above them.
  const onlyFallback = !searching && own === 0 && results.length > 0 && !!query.trim() && !!emptyText;

  // A combobox over a listbox: scripts and VoiceOver find `option "New Terminal"`, and the highlighted one is selected.
  const id = useId();
  // Its size changes (results filtered, search's width) glide instead of snapping: from
  // the size it shows now (a change under way included) to the one it's laid out at.
  const box = useRef<HTMLDivElement>(null);
  const size = useRef<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // A change under way: what it shows now (the animation sets the size); else the size it had.
    const running = el.getAnimations().filter((a) => a.id === "resize");
    const shown = running.length ? el.getBoundingClientRect() : null;
    running.forEach((a) => a.cancel());
    const now = { w: el.offsetWidth, h: el.offsetHeight };
    const was = shown ? { w: shown.width, h: shown.height } : size.current;
    size.current = now;
    if (!was || (Math.abs(was.w - now.w) < 1 && Math.abs(was.h - now.h) < 1) || reducedMotion()) return;
    el.animate([{ width: `${was.w}px`, height: `${was.h}px` }, { width: `${now.w}px`, height: `${now.h}px` }], timing("change", { id: "resize" }));
  });
  const optionId = (i: number) => `${id}-${i}`;
  // A row's actions: the menu under its ⋯ (shown on the highlighted row, so it's picked first).
  const openActions = (i: number) => {
    const it = results[i];
    if (!it?.actions) return;
    pick(i);
    more.current = document.getElementById(optionId(i))?.querySelector<HTMLElement>(".palette-more") ?? null;
    setActing(it);
  };
  // Typing goes on in the field afterwards: focus is back there before a chosen action opens a
  // dialog (which gives it back on closing), and again after Escape gave it to the ⋯.
  const closeActions = () => {
    setActing(null);
    input.current?.focus();
    requestAnimationFrame(() => {
      const at = document.activeElement;
      if (!at || at === document.body || box.current?.contains(at)) input.current?.focus();
    });
  };
  return (
    <div className="palette-backdrop" onMouseDown={onClose} inert={closing || undefined}>
      <div ref={box} className={`palette ${searching ? "searching" : ""}`} data-sheet data-motion="pop" data-closing={closing || undefined} role="dialog" aria-label={label ?? placeholder} onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          className="palette-input"
          role="combobox"
          aria-expanded
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={results[active] ? optionId(active) : undefined}
          placeholder={placeholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown") (e.preventDefault(), (byKey.current = true), pick(Math.min(active + 1, results.length - 1)));
            else if (e.key === "ArrowUp") (e.preventDefault(), (byKey.current = true), pick(Math.max(active - 1, 0)));
            // ⌃↵: the row's actions, as a Control-click would.
            else if (e.key === "Enter" && e.ctrlKey) (e.preventDefault(), openActions(active));
            // Its default would type a newline into whatever the item focuses (Go to Line's editor).
            else if (e.key === "Enter") (e.preventDefault(), run(results[active], e.metaKey));
          }}
        />
        <ul ref={list} className="palette-list" id={`${id}-list`} role="listbox" aria-label={label ?? placeholder}>
          {onlyFallback && (
            <li className="palette-empty" role="presentation">
              {empty}
            </li>
          )}
          {results.map((it, i) => (
            <Fragment key={it.id}>
            {/* Search mixes kinds: each kind under its name. */}
            {searching && results[i - 1]?.group !== it.group && (
              <li className="palette-heading" role="presentation">
                {HEADING[it.group] ?? it.group}
              </li>
            )}
            <li
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              aria-label={it.label}
              aria-description={it.meta ?? (it.group || undefined)}
              className={`${i === active ? "on" : ""} ${it.meta ? "rich" : ""}`}
              onMouseEnter={() => ((byKey.current = false), pick(i))}
              onClick={(e) => run(it, e.metaKey)}
              onContextMenu={it.actions && ((e) => (e.preventDefault(), openActions(i)))}
            >
              {it.meta ? (
                <>
                {it.icon && <span className="palette-icon">{iconNode(it.icon, ICON.row)}</span>}
                <div className="palette-hit">
                  <div className="palette-hit-top">
                    <span className="palette-label">{it.label}</span>
                    <span className="palette-meta">{it.meta}</span>
                  </div>
                  {it.snippet && (
                    <div className="palette-snippet">
                      <Highlight text={it.snippet} />
                    </div>
                  )}
                </div>
                {it.actions && <IconButton className="palette-more" icon="dots-three" size="sm" label="More" tabIndex={-1} onClick={(e) => (e.stopPropagation(), openActions(i))} />}
                </>
              ) : (
                <>
                  <span className="palette-group">{!groups || results[i - 1]?.group !== it.group ? it.group : ""}</span>
                  {it.icon && <span className="palette-icon">{iconNode(it.icon, ICON.row)}</span>}
                  <span className="palette-label">{it.label}</span>
                  {it.hint && <kbd>{it.hint}</kbd>}
                  {it.actions && <IconButton className="palette-more" icon="dots-three" size="sm" label="More" tabIndex={-1} onClick={(e) => (e.stopPropagation(), openActions(i))} />}
                </>
              )}
            </li>
            </Fragment>
          ))}
          {results.length === 0 && (
            <li className="palette-empty" role="presentation">
              {empty}
            </li>
          )}
        </ul>
        <Menu anchor={more} open={!!acting} onClose={closeActions} items={acting?.actions ?? []} width="content" align="end" label={acting ? `${acting.label} actions` : undefined} />
        <footer className="palette-foot">
          {footer ?? (
            <>
              <span>
                <Keys k="↑↓" /> move
              </span>
              <span>
                <Keys k="↵" /> {searching ? "open" : "run"}
              </span>
              {searching ? (
                <span className="palette-status">
                  <IndexRing status={searchStatus ?? null} />
                  {searchStatus ? `${searchStatus.sessions.toLocaleString()} session${searchStatus.sessions === 1 ? "" : "s"} indexed` : ""}
                </span>
              ) : (
                <>
                  <span>
                    <Keys k="&gt;" /> commands
                  </span>
                  <span>
                    <Keys k="@" /> sessions
                  </span>
                  <span>
                    <Keys k="?" /> search
                  </span>
                </>
              )}
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
