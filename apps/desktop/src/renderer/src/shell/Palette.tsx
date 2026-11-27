import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { SearchStatus } from "@cmd/protocol";
import { Highlight, ICON, Icon, IconButton, iconNode, Menu, reducedMotion, Tabs, timing, type IconName, type MenuItemProps } from "@cmd/ui";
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

const PREFIX: Record<string, string> = { ">": "Commands", "@": "Windows" };
/** `:12` (or `:12:5`, a column too) goes to that line in the selected text window (shell/palette.ts lineItems). */
export const LINE_PREFIX = ":";
/** What is typed is searched (files, sessions, history) from this many characters on. */
const SEARCH_MIN = 2;

/** One of the command palette's tabs over what is typed. */
export interface PaletteTab {
  id: string;
  label: string;
  /** The groups of what `search` finds that it lists; none: the palette's own items (commands, windows). */
  groups?: readonly string[];
  /** Rows of two lines, the matching passage under the name (past sessions). */
  passages?: boolean;
  /** What it says before anything is typed, or when nothing matches. */
  hint?: string;
}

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

/** With no tab picked: the one shown (`was`) while it has rows, else the first that has. */
function autoTab(perTab: readonly PaletteItem[][], was: number): number {
  if (was >= 0 && perTab[was]?.length) return was;
  return perTab.findIndex((r) => r.length > 0);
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
  tabs,
  initialTab,
  onTab,
  searchStatus,
  dynamic,
  fallback,
  groups,
  placeholder = "Search commands, files and sessions…",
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
  /** The search over what is typed: it may `show` what it has so far, as each source answers, before it resolves. Its results are listed in `tabs`. */
  search?: (text: string, show: (items: PaletteItem[]) => void) => Promise<PaletteItem[] | void>;
  /**
   * Tabs under the field (the command palette): one without groups lists `items`, the others what
   * `search` finds, by group. Until one is picked, the first that has something is shown; ⇥ moves
   * on. A prefix of the palette's own (> @ :) shows the items' tab, whichever was picked.
   */
  tabs?: readonly PaletteTab[];
  /** The tab it opens on (⇧⌘F: past sessions; else the one picked last time). */
  initialTab?: string;
  /** A tab was picked (App remembers it for the next time it opens). */
  onTab?: (id: string) => void;
  /** Shown in the footer of a palette with tabs, e.g. "3,836 sessions indexed". */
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
  // What is typed is searched too, unless it starts with a prefix of the palette's own (> @ :).
  const tabbed = !!tabs?.length;
  const prefixed = !!PREFIX[query[0] ?? ""] || query.startsWith(LINE_PREFIX);
  const searchText = tabbed && search && !prefixed ? query.trim() : "";
  // The tab the user picked, kept across searches (and, through onTab, across openings).
  const [chosen, setChosen] = useState<string | null>(initialTab ?? null);

  useEffect(() => input.current?.focus(), []);
  // Leaving, it gives focus back at once (it's no longer taking input while it fades).
  const before = useRef(document.activeElement as HTMLElement | null);
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (closing && (!at || at === document.body || box.current?.contains(at))) before.current?.focus?.();
  }, [closing]);

  // Debounced search; stale responses are dropped. The last results stay
  // until the next ones arrive, so the list doesn't collapse with every key.
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!search || searchText.length < SEARCH_MIN) return (setFound(null), setPending(false));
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
  }, [searchText, search]);

  // The palette's own items: `own` is how many are the items' and dynamic's, not the fallback's.
  const [local, own] = useMemo((): [PaletteItem[], number] => {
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
  }, [items, query, recent, dynamic, fallback, groups]);

  // Each tab's rows; the one shown is the picked one, else the first with something in it.
  const shownAuto = useRef(-1);
  const perTab = useMemo(() => (tabs ?? []).map((t) => (t.groups ? (found ?? []).filter((it) => t.groups!.includes(it.group)) : local)), [tabs, found, local]);
  const tabIndex = !tabbed
    ? 0
    : prefixed
      ? Math.max(0, tabs!.findIndex((t) => !t.groups))
      : Math.max(0, chosen ? tabs!.findIndex((t) => t.id === chosen) : autoTab(perTab, shownAuto.current));
  // Unpicked, the tab shown stays while it has something: results arriving for another never move the list (or ↵) away.
  if (tabbed && !chosen && !prefixed) shownAuto.current = tabIndex;
  const tab = tabs?.[tabIndex];
  const results = tabbed ? perTab[tabIndex]! : local;
  const pickTab = (i: number) => {
    const n = tabs!.length;
    const id = tabs![((i % n) + n) % n]!.id;
    setChosen(id);
    onTab?.(id);
    input.current?.focus();
  };

  // The highlighted row: the first for a new query; once moved, the same item while results arrive above it.
  const moved = useRef<string | null>(null);
  const pick = (i: number) => (setActive(i), (moved.current = results[i]?.id ?? null));
  useEffect(() => ((moved.current = null), setActive(0)), [query, tabIndex]);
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

  const empty = tab?.groups
    ? searchText.length < SEARCH_MIN
      ? (tab.hint ?? "Type to search.")
      : found === null || pending
        ? "Searching…"
        : `Nothing in ${tab.label} matches.`
    : typeof emptyText === "function"
      ? emptyText(query.trim())
      : (emptyText ?? "Nothing matches.");
  // Only the fallback's rows for a typed query: say so above them.
  const onlyFallback = !tab?.groups && own === 0 && results.length > 0 && !!query.trim() && !!emptyText;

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
      <div ref={box} className={`palette ${tabbed ? "tabbed" : ""}`} data-sheet data-motion="pop" data-closing={closing || undefined} role="dialog" aria-label={label ?? placeholder} onMouseDown={(e) => e.stopPropagation()}>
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
            else if (e.key === "Tab" && tabbed) (e.preventDefault(), pickTab(tabIndex + (e.shiftKey ? -1 : 1)));
            else if (e.key === "ArrowDown") (e.preventDefault(), (byKey.current = true), pick(Math.min(active + 1, results.length - 1)));
            else if (e.key === "ArrowUp") (e.preventDefault(), (byKey.current = true), pick(Math.max(active - 1, 0)));
            // ⌃↵: the row's actions, as a Control-click would.
            else if (e.key === "Enter" && e.ctrlKey) (e.preventDefault(), openActions(active));
            // Its default would type a newline into whatever the item focuses (Go to Line's editor).
            else if (e.key === "Enter") (e.preventDefault(), run(results[active], e.metaKey));
          }}
        />
        {tabbed && (
          // Clicking a tab leaves the focus in the field, so typing goes on.
          <div className="palette-tabs" onMouseDown={(e) => e.preventDefault()}>
            <Tabs
              label="Show"
              value={tab!.id}
              onChange={(id) => pickTab(tabs!.findIndex((t) => t.id === id))}
              items={tabs!.map((t, i) => ({ id: t.id, label: t.label, badge: query.trim() ? perTab[i]!.length : undefined }))}
            />
            {pending && <span className="palette-pending">Searching…</span>}
          </div>
        )}
        <ul ref={list} className={`palette-list ${tab?.groups ? "palette-table" : ""}`} id={`${id}-list`} role="listbox" aria-label={label ?? placeholder}>
          {onlyFallback && (
            <li className="palette-empty" role="presentation">
              {empty}
            </li>
          )}
          {results.map((it, i) => (
            <li
              key={it.id}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              aria-label={it.label}
              aria-description={it.meta ?? (it.group || undefined)}
              className={`${i === active ? "on" : ""} ${it.meta && !tabbed ? "rich" : ""}`}
              onMouseEnter={() => ((byKey.current = false), pick(i))}
              onClick={(e) => run(it, e.metaKey)}
              onContextMenu={it.actions && ((e) => (e.preventDefault(), openActions(i)))}
            >
              {tab?.groups ? (
                // What search found, as a table (the list's columns): icon, name, the text that
                // matched (a file's line), where. A row without that text gives its name the room;
                // in Sessions the passage goes under the name.
                <>
                  <span className="palette-icon">{it.icon && iconNode(it.icon, ICON.row)}</span>
                  <span className="palette-label" data-wide={!it.snippet || tab.passages || undefined}>{it.label}</span>
                  {it.snippet && !tab.passages && <Highlight className="palette-inline" text={it.snippet} />}
                  {it.meta && <span className="palette-meta">{it.meta}</span>}
                  {it.snippet && tab.passages && <Highlight className="palette-snippet" text={it.snippet} />}
                </>
              ) : it.meta && !tabbed ? (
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
                  {it.meta && <span className="palette-meta">{it.meta}</span>}
                  {it.hint && <kbd>{it.hint}</kbd>}
                  {it.actions && <IconButton className="palette-more" icon="dots-three" size="sm" label="More" tabIndex={-1} onClick={(e) => (e.stopPropagation(), openActions(i))} />}
                </>
              )}
            </li>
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
                <Keys k="↵" /> {tab?.groups ? "open" : "run"}
              </span>
              {tabbed && (
                <span>
                  <Keys k="⇥" /> next tab
                </span>
              )}
              <span>
                <Keys k="&gt;" /> commands
              </span>
              <span>
                <Keys k="@" /> windows
              </span>
              {tabbed && (
                <span className="palette-status">
                  <IndexRing status={searchStatus ?? null} />
                  {searchStatus ? `${searchStatus.sessions.toLocaleString()} session${searchStatus.sessions === 1 ? "" : "s"} indexed` : ""}
                </span>
              )}
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
