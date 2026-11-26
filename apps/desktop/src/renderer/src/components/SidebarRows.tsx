// Sidebar rows: open windows and agents (SessionRow), past sessions from the
// transcript index (HistoryRow) and closed windows (ClosedRow), in the
// Navigator's ListSections.

import { childRails, Chip, Highlight, ICON, IconButton, iconOrImage, ListRow, ListRowActions, ListRowContent, ListRowEnd, ListRowIcon, Text, type ListRails } from "@cmd/ui";
import { memo, useMemo, type ReactNode } from "react";
import { isWorker, type Agent, type ClosedWindow, type GitPlace, type PaneId, type SearchHit, type WindowId } from "@cmd/protocol";
import { usePersisted, useStoreValue } from "../lib/store.ts";
import { DirtyDot, Slot } from "./Slot.tsx";
import { useFields } from "../shell/TileTitle.tsx";
import { showWorker } from "../shell/menus.ts";
import { ago, cleanTitle, isActive, labelOf, ledOf, project, shortPath, whereOf, windowIdOf, type SidebarRow } from "../lib/model.ts";
import { RemoteBadge } from "./Remote.tsx";
import { typeFor } from "../windows/registry.ts";
import { countRender } from "../lib/perf.ts";

/** "2h ago" → "2h": the column is narrow. */
export const shortAgo = (ts: number, now: number) => ago(ts, now).replace(/ ago$/, "");

/** The checkout (else folder) something works in: a child's chip shows only where its parent's differs. */
const placeOf = (x: { git?: GitPlace | null; cwd: string }) => x.git?.top ?? x.cwd;

/** A finished worker's tooltip: its answer or error, cut short. */
function workerTip(a: Agent): string | undefined {
  const said = a.state === "done" || a.state === "failed" ? a.lastMessage : null;
  if (!said) return undefined;
  const text = said.replace(/\s+/g, " ").trim();
  return text.length > 280 ? text.slice(0, 279) + "…" : text;
}

/** Memoised: the Navigator re-renders with every store change, its rows only when theirs does. */
export const SessionRow = memo(function SessionRow(props: {
  row: SidebarRow;
  depth: number;
  now: number;
  selected: PaneId | null;
  onSelect: (r: SidebarRow) => void;
  onMenu: (r: SidebarRow) => void;
  onClose: (r: SidebarRow) => void;
  shortcutOf: Map<string, number>;
  /** Search results: no children and no rails, active row of the keyboard selection. */
  flat?: boolean;
  /** The tree's lines into this row from its parent's (childRails); a root row has none. */
  rails?: ListRails;
  active?: boolean;
}) {
  countRender("SessionRow");
  const { row, depth, now, selected, onSelect } = props;
  const shortcut = props.shortcutOf.get(row.key);
  const [collapsed, setCollapsed] = usePersisted<string[]>("sidebar.collapsed", []);
  const open = !collapsed.includes(row.key);
  const setOpen = (o: boolean) => setCollapsed((c) => (o ? c.filter((k) => k !== row.key) : [...c, row.key].slice(-200)));
  const f = useFields(row, now)!;
  const kids = props.flat ? [] : row.children;
  // Collapsed, a row says how many of what it folds (workers' workers too, as its status counts them) still run, else how many finished.
  const folded = kids.flatMap(function all(c): SidebarRow[] {
    return [c, ...c.children.flatMap(all)];
  });
  const runningKids = folded.filter((c) => c.agent && isActive(c.agent)).length;
  const doneKids = folded.filter((c) => c.agent && ["done", "exited", "failed"].includes(c.agent.state)).length;
  // The tree is drawn as rails (a simple git graph): its node folds its children, a working child's rail is tinted.
  const live = kids.map((c) => !!c.agent && ledOf(c.agent) === "working").join();
  const rails = useMemo<ListRails | undefined>(() => (props.flat ? undefined : { ...(props.rails ?? { pass: [] }), stem: open && kids.length ? (live.includes("true") ? "live" : "line") : null }), [props.flat, props.rails, open, kids.length, live]);
  const kidRails = useMemo(() => (rails ? childRails(rails, live ? live.split(",").map((x) => x === "true") : []) : []), [rails, live]);
  const winId = windowIdOf(row);
  const isSel = !!winId && winId === selected;
  // Agents and terminals that want you get a second line for their status;
  // everything else is one line: name, then where it is.
  const tall = !!(f.light || f.tone);
  const workspaceId = row.agent?.workspaceId ?? row.pane?.workspaceId;
  const workspace = useStoreValue((s) => (workspaceId ? s.workspaces.get(workspaceId) : undefined));
  const parent = useStoreValue((s) => (row.agent?.parentId ? s.agents.get(row.agent.parentId) : undefined));
  const item = row.agent ?? row.pane;
  // Where it works, against its workspace; a child's only where it differs from its parent's (a worker in its own worktree).
  const where = tall && !row.win && item && (depth === 0 || !parent || placeOf(item) !== placeOf(parent)) ? whereOf(item.git, item.cwd, workspace) : null;
  const worker = isWorker(row.agent) ? row.agent : null;
  // A worker's type says what it is ("Explore"); the default one says nothing.
  const kind = worker && f.kind && f.kind !== "general-purpose" ? f.kind : undefined;

  return (
    <>
      <ListRow
        flipKey={row.key}
        depth={depth}
        rails={rails}
        selected={isSel}
        active={props.active}
        // A tree item named like its window's tile (labelOf), with its status as the description.
        role="treeitem"
        aria-label={labelOf(row)}
        aria-description={f.status?.text}
        aria-level={depth + 1}
        aria-selected={isSel}
        aria-expanded={kids.length > 0 ? open : undefined}
        onClick={() => onSelect(row)}
        onContextMenu={() => props.onMenu(row)}
        // A worker's result or error, at a glance; Show Worker has the rest.
        tip={worker ? workerTip(worker) : undefined}
        data-tip-side={worker ? "right" : undefined}
      >
        <ListRowIcon icon={iconOrImage(f.icon, f.iconUrl, ICON.small)} light={f.light} tone={f.tone} open={open} onToggle={kids.length > 0 ? () => setOpen(!open) : undefined} />
        <ListRowContent
          title={
            <>
              <Slot value={{ text: f.name }} fade />
              <DirtyDot on={!!f.dirty} />
            </>
          }
          kind={kind}
          place={f.place}
          // Status if there is one ("does this need me?"), else Place ("which one is it?").
          detail={tall ? <Slot value={f.status} fallback={f.place ? { text: f.place } : undefined} /> : undefined}
          // A failed worker says so in red, but quietly: its host reads the error and goes on.
          tone={(f.light ?? f.tone) === "needs" ? "needs" : worker?.state === "failed" ? "danger" : undefined}
        />
        <ListRowEnd>
          {kids.length > 0 && !open && (
            <Text size="2xs" tone="dim">
              {runningKids ? `${runningKids} running` : `${doneKids}/${folded.length}`}
            </Text>
          )}
          <RemoteBadge id={winId} compact />
          {where && (
            <Chip hue={where.hue} tip={where.tip}>
              {where.text}
            </Chip>
          )}
        </ListRowEnd>
        <ListRowActions>
          {shortcut && (
            <Text size="2xs" tone="dim">
              ⌘{shortcut}
            </Text>
          )}
          {worker && <IconButton size="sm" icon="info" iconSize={ICON.disclosure} label="Show Worker" onClick={() => showWorker(worker.id)} />}
          {winId && (
            <IconButton
              size="sm"
              icon="x"
              iconSize={ICON.disclosure}
              label="Close"
              onClick={(e) => {
                e.stopPropagation();
                props.onClose(row);
              }}
            />
          )}
        </ListRowActions>
      </ListRow>
      {open &&
        kids.map((c, i) => (
          <SessionRow key={c.key} {...props} row={c} depth={depth + 1} rails={kidRails[i]} active={false} />
        ))}
    </>
  );
});

/** A past session from the transcript index; click switches to it or resumes it. */
export function HistoryRow(p: { hit: SearchHit; now: number; onOpen: (h: SearchHit) => void; active?: boolean; rich?: boolean }) {
  const h = p.hit;
  const where = [h.cwd ? project(h.cwd) : null, h.branch].filter(Boolean).join(" · ");
  let detail: ReactNode = where || h.agent;
  if (p.rich && h.snippet) detail = <Highlight text={h.snippet} />;
  return (
    <ListRow
      className="history"
      flipKey={`h-${h.agent}-${h.sessionId}`}
      active={p.active}
      role="treeitem"
      aria-label={h.title || "(untitled session)"}
      aria-description={where || h.agent}
      aria-level={1}
      aria-selected={false}
      data-tip-side="right"
      tip={[h.title, h.cwd ? shortPath(h.cwd) : null, `${h.agent} · ${h.sessionId}`].filter(Boolean).join("\n")}
      onClick={() => p.onOpen(h)}
    >
      <ListRowIcon icon="clock-counter-clockwise" tone="dim" />
      <ListRowContent title={h.title || "(untitled session)"} place={!p.rich && where ? where : undefined} detail={p.rich ? detail : undefined} />
      <ListRowEnd>
        {h.updatedAt && (
          <Text size="xs" tone="dim">
            {shortAgo(h.updatedAt, p.now)}
          </Text>
        )}
      </ListRowEnd>
    </ListRow>
  );
}

/** A closed window, reopened where it was on click (⇧⌘T reopens the newest). */
export function ClosedRow(p: { win: ClosedWindow; now: number; onOpen: (id: WindowId) => void }) {
  const w = p.win;
  // A terminal keeps its last title, an agent's spinner glyph (✳ ⠋ …) included.
  const title = (w.kind === "terminal" ? cleanTitle(w.title) : w.title) || "Untitled";
  return (
    <ListRow
      className="history"
      flipKey={`c-${w.id}`}
      role="treeitem"
      aria-label={title}
      aria-description="Closed"
      aria-level={1}
      aria-selected={false}
      data-tip-side="right"
      tip={[title, w.cwd ? shortPath(w.cwd) : null, "Click to reopen"].filter(Boolean).join("\n")}
      onClick={() => p.onOpen(w.id)}
    >
      <ListRowIcon icon={w.kind === "terminal" ? "terminal-window" : iconOrImage(typeFor(w.kind)?.icon ?? "app-window", typeFor(w.kind)?.iconUrl, ICON.small)} tone="dim" />
      <ListRowContent title={title} place={w.cwd ? project(w.cwd) : undefined} />
      <ListRowEnd>
        <Text size="xs" tone="dim">
          {shortAgo(w.closedAt, p.now)}
        </Text>
      </ListRowEnd>
    </ListRow>
  );
}
