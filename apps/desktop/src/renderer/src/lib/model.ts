// View-model helpers: sidebar rows, agent trees, labels.

import { bucketOf, isActive, isWorker, kindLabel, needsAttention, placeAgainst, type Agent, type AppWindow, type Attention, type MagicStatus, type Pane, type GitPlace, type PaneId, type Workspace, type WorkspaceId } from "@cmd/protocol";
import type { DotState, IconName } from "@cmd/ui";
import type { State } from "./store.ts";
import { typeFor, viewFor } from "../windows/registry.ts";

/**
 * A sidebar row and, when it has a window, a layout item. Terminal rows have a
 * pane (window id = pane id); browser/file rows have `win`; a host agent whose
 * terminal is gone has neither.
 */
export interface SidebarRow {
  key: string;
  pane: Pane | null;
  /** Non-terminal window (browser, files). */
  win: AppWindow | null;
  agent: Agent | null;
  children: SidebarRow[];
  /** Most urgent agent in this subtree; drives sorting and the collapsed badge. */
  urgent: Agent | null;
}

/** A window's attention marker (a made window's notification), kept in its state until seen. */
export function windowAttention(w: AppWindow | null | undefined): Attention | null {
  const a = w?.state.attention as Attention | null | undefined;
  return a && typeof a.text === "string" ? a : null;
}

/** A made window's status line (data.ts status()). */
function widgetStatus(w: AppWindow): MagicStatus | null {
  const st = w.state.status as MagicStatus | null | undefined;
  return st && typeof st.text === "string" && st.text ? st : null;
}

const TONE_LIGHT: Record<NonNullable<MagicStatus["tone"]>, DotState> = { good: "success", warn: "warning", bad: "danger", dim: "off" };

const RANK = { needs: 0, unseen: 1, rest: 2 } as const;

/** The state as one workspace sees it: only its terminals, agents and windows. */
export function inWorkspace(s: State, workspaceId: WorkspaceId = s.workspaceId): State {
  const only = <K, V extends { workspaceId: WorkspaceId }>(m: Map<K, V>) => new Map([...m].filter(([, v]) => v.workspaceId === workspaceId));
  return { ...s, panes: only(s.panes), agents: only(s.agents), windows: only(s.windows) };
}

/** What waits in each workspace: something needing you, or done and unseen (for the workspace switcher). */
export function workspaceAttention(s: Pick<State, "agents" | "panes" | "windows">): Map<WorkspaceId, "needs" | "unseen"> {
  const out = new Map<WorkspaceId, "needs" | "unseen">();
  const mark = (id: WorkspaceId, v: "needs" | "unseen") => out.get(id) !== "needs" && out.set(id, v);
  const all = [...s.agents.values()];
  for (const a of all) {
    const b = bucketOf(a, all);
    if (b !== "rest") mark(a.workspaceId, b);
  }
  for (const p of s.panes.values()) if (p.attention && !p.agentId) mark(p.workspaceId, p.attention.urgent ? "needs" : "unseen");
  for (const w of s.windows.values()) {
    const a = windowAttention(w);
    if (a) mark(w.workspaceId, a.urgent ? "needs" : "unseen");
  }
  return out;
}

/**
 * The open workspaces by last activity, for ⌘O and the switcher menu: the latest of
 * when it was last shown, an agent in it changing state (started, finished, asking)
 * and something in it asking for attention. The shown one goes last: you came to
 * switch away from it. Ties keep switcher order.
 */
export function byActivity(s: Pick<State, "workspaces" | "agents" | "panes" | "windows">, shown?: WorkspaceId): Workspace[] {
  const at = new Map<WorkspaceId, number>();
  const bump = (id: WorkspaceId, t: number | null | undefined) => t && t > (at.get(id) ?? 0) && at.set(id, t);
  for (const sp of s.workspaces.values()) bump(sp.id, sp.lastActiveAt);
  for (const a of s.agents.values()) bump(a.workspaceId, a.stateSince);
  for (const p of s.panes.values()) bump(p.workspaceId, p.attention?.at);
  for (const w of s.windows.values()) bump(w.workspaceId, windowAttention(w)?.at);
  return [...s.workspaces.values()].sort(
    (a, b) => Number(a.id === shown) - Number(b.id === shown) || (at.get(b.id) ?? 0) - (at.get(a.id) ?? 0) || a.order - b.order,
  );
}

/** Is `p` the folder `root` or inside it (whole segments)? */
export function under(root: string, p: string): boolean {
  return p === root || p.startsWith(root.endsWith("/") ? root : root + "/");
}

/** The last build's rows by key (see intern). */
let lastRows = new Map<string, SidebarRow>();

/**
 * The previous build's row for this key when it's made of the same objects (pane, window,
 * agent, children, urgent), else this one: a store change rebuilds every row, and an
 * unchanged row that stays the same object lets memoised views (TileTitle) skip it.
 */
function intern(r: SidebarRow, next: Map<string, SidebarRow>): SidebarRow {
  const old = lastRows.get(r.key);
  const same =
    old && old.pane === r.pane && old.win === r.win && old.agent === r.agent && old.urgent === r.urgent && old.children.length === r.children.length && old.children.every((c, i) => c === r.children[i]);
  const row = same ? old : r;
  next.set(r.key, row);
  return row;
}

export function buildRows(s: State): SidebarRow[] {
  const next = new Map<string, SidebarRow>();
  const rows = buildRowsOf(s, (r) => intern(r, next));
  lastRows = next;
  return rows;
}

function buildRowsOf(s: State, intern: (r: SidebarRow) => SidebarRow): SidebarRow[] {
  const agents = [...s.agents.values()];
  // A host done while its workers run isn't done yet (docs/66).
  const bucket = (a: Agent | null) => bucketOf(a, agents);
  const childrenOf = new Map<string, Agent[]>();
  for (const a of agents) if (a.parentId && s.agents.has(a.parentId)) {
    childrenOf.set(a.parentId, [...(childrenOf.get(a.parentId) ?? []), a]);
  }

  const toRow = (pane: Pane | null, agent: Agent | null): SidebarRow => {
    const children = agent
      ? (childrenOf.get(agent.id) ?? []).map((c) => toRow(c.paneId ? s.panes.get(c.paneId) ?? null : null, c))
      : [];
    let urgent = agent;
    for (const c of children) {
      if (c.urgent && (!urgent || RANK[bucket(c.urgent)] < RANK[bucket(urgent)])) urgent = c.urgent;
    }
    return intern({ key: agent?.id ?? pane!.id, pane, win: null, agent, children, urgent });
  };

  const isChild = (a: Agent | null) => !!a?.parentId && s.agents.has(a.parentId);
  const roots: SidebarRow[] = [];
  for (const pane of s.panes.values()) {
    const agent = pane.agentId ? s.agents.get(pane.agentId) ?? null : null;
    if (!isChild(agent)) roots.push(toRow(pane, agent));
  }
  // Hosts whose terminal is gone but whose workers are still running.
  for (const a of agents) if (!a.paneId && !isChild(a)) roots.push(toRow(null, a));

  for (const w of s.windows.values()) {
    roots.push(intern({ key: w.id, pane: null, win: w, agent: null, children: [], urgent: null }));
  }

  // By sidebar section; within one, needs-input first (longest wait first), then
  // done-but-unseen (oldest first), then everything else by recency — same rule
  // as @cmd/protocol's sortRows.
  const activity = (r: SidebarRow) => Math.max(r.pane?.lastActivityAt ?? r.win?.updatedAt ?? 0, r.agent?.stateSince ?? 0);
  return roots.sort((a, b) => {
    const sa = SECTIONS.indexOf(sectionOf(a));
    const sb = SECTIONS.indexOf(sectionOf(b));
    if (sa !== sb) return sa - sb;
    const ga = isGlanceable(a.win);
    const gb = isGlanceable(b.win);
    if (ga !== gb) return ga ? 1 : -1;
    const ba = RANK[bucket(a.urgent)];
    const bb = RANK[bucket(b.urgent)];
    if (ba !== bb) return ba - bb;
    if (ba === RANK.rest) return activity(b) - activity(a);
    return a.urgent!.stateSince - b.urgent!.stateSince;
  });
}

/** Sidebar sections of the open rows, in display order. */
export const SECTIONS = ["needs", "agents", "windows"] as const;
export type Section = (typeof SECTIONS)[number];

/** A glanceable window (docs/16-widgets.md): its type says so; Magic windows also before the types load. They sort after the work windows. */
export function isGlanceable(w: AppWindow | null | undefined): boolean {
  return !!w && (w.kind === "magic" || typeFor(w.kind)?.role === "widget");
}

/** Needs you: an agent (or one of its workers) waiting for input. Else agents, then windows (glanceable ones last). */
export function sectionOf(r: SidebarRow): Section {
  if (r.urgent && bucketOf(r.urgent) === "needs") return "needs";
  return r.agent ? "agents" : "windows";
}

/** Waiting on you: an agent needing input, or a window's urgent attention marker (window outline). */
export function needsYou(r: SidebarRow): boolean {
  return sectionOf(r) === "needs" || (!r.agent && !!r.pane?.attention?.urgent) || !!windowAttention(r.win)?.urgent;
}

/** Has news you haven't seen: an agent's, a terminal's or another window's attention marker. */
export function wantsYou(r: SidebarRow): boolean {
  return !!r.pane && ((!!r.agent && needsAttention(r.agent, treeOf(r))) || (!r.agent && !!r.pane.attention)) || !!windowAttention(r.win);
}

/** The agents in a row's subtree, its own included. */
function treeOf(r: SidebarRow): Agent[] {
  return [...(r.agent ? [r.agent] : []), ...r.children.flatMap(treeOf)];
}

/**
 * Sidebar search over open rows, children included, as a flat list: every
 * whitespace-separated term must appear in the row's name, place, kind or cwd.
 */
export function filterRows(rows: SidebarRow[], query: string, now = Date.now()): SidebarRow[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return flatten(rows).filter((r) => {
    const f = fieldsOf(r, undefined, now);
    const hay = [f.name, f.place, f.kind, r.agent?.cwd, r.pane?.cwd, r.agent?.lastPrompt].filter(Boolean).join(" ").toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

/** The window a row stands for (terminal: pane id), if any. */
export function windowIdOf(r: SidebarRow): string | null {
  return r.win?.id ?? r.pane?.id ?? null;
}

export function hostOf(url: string | null): string {
  if (!url) return "";
  try {
    const u = new URL(url);
    return u.host || u.protocol.replace(":", "");
  } catch {
    return url;
  }
}

/** Rows in display order, children included (for ⌃⌘1–9 and ⌘[ / ⌘]). */
export function flatten(rows: SidebarRow[]): SidebarRow[] {
  return rows.flatMap((r) => [r, ...flatten(r.children)]);
}

const GENERIC_TITLES = new Set(["claude code", "claude", "codex", "gemini", "opencode", "amp", "zsh", "bash", "pwsh", "powershell", "windows powershell", "cmd", "command prompt"]);

/** Terminal title without agent spinner glyphs (✳ ◐ ⠋ …) and Windows' "Administrator: " prefix. */
export function cleanTitle(t: string | undefined): string {
  return (t ?? "").replace(/^[\s✳✻✽✶✢·•*◐◑◒◓⠀-⣿]+/u, "").replace(/^Administrator:\s*/i, "").trim();
}

/** A console title that's just a program's path ("C:\\Program Files\\PowerShell\\7\\pwsh.exe"): says nothing. */
const isProgramPath = (t: string) => /^(?:[a-z]:)?[\\/].*\.(?:exe|cmd|bat|com)$/i.test(t);

/** Live status a window reports (see windowActions.ts); terminals have none. */
export interface LiveStatus {
  label: string;
  key?: string;
  transient?: boolean;
  dirty?: boolean;
}

let cmdNames = false;
/**
 * Whether cmd names agents itself (AI naming on, a provider ready; the app
 * says so): an agent without a name then shows its kind until cmd's arrives,
 * instead of its terminal title and prompts, which change several times on the way.
 */
export function setCmdNames(on: boolean): void {
  cmdNames = on;
}

/** A window's title fields, the same for every type (docs/10-window-titles.md). */
export interface WindowFields {
  /** What it is about: short, no path. */
  name: string;
  /** What runs or is open in it: the process, or the type, lowercase. Absent when it equals the name. */
  kind?: string;
  /** Where it lives (folder, host); never equal to the name. */
  place?: string;
  /** Live state; `key` says which state, so a changed text with the same key updates in place. */
  status?: { text: string; key: string; transient?: boolean };
  dirty?: boolean;
  /** Agents only: the status light (Mark). Everything else shows `icon`. */
  light?: Led;
  /** Windows and terminals with news or a status: tints their icon (and gives a sidebar row its status line). */
  tone?: DotState;
  icon: IconName;
  /** An image to draw instead of `icon`: a plugin window type's own (WindowTypeInfo.iconUrl). */
  iconUrl?: string;
}

export function fieldsOf(r: SidebarRow, live: LiveStatus | undefined, now: number): WindowFields {
  let f: WindowFields;
  if (r.win) {
    const w = r.win;
    const type = typeFor(w.kind);
    const d = viewFor(w.kind)?.describe?.(w) ?? {};
    // Unseen news first (like a terminal's marker), then a made window's own status
    // line unless the window has something more pressing to say (stale, working).
    const attn = windowAttention(w);
    const ws = widgetStatus(w);
    const own = live && (live.key !== "updated" || !ws);
    f = {
      name: d.name || w.title || type?.title || w.kind,
      kind: d.kind === null ? undefined : (d.kind ?? type?.title ?? w.kind).toLowerCase(),
      place: d.place || undefined,
      status: attn
        ? { text: attn.text, key: `attention:${attn.kind}` }
        : own
          ? { text: live.label, key: live.key ?? live.label, transient: live.transient }
          : ws
            ? { text: ws.text, key: "widget-status" }
            : undefined,
      dirty: live?.dirty,
      tone: attn ? (attn.urgent ? "needs" : "unseen") : ws?.tone ? TONE_LIGHT[ws.tone] : undefined,
      icon: d.icon || type?.icon || "app-window",
      iconUrl: d.icon ? undefined : type?.iconUrl,
    };
  } else {
    const a = r.agent;
    const p = r.pane;
    const t = cleanTitle(p?.title);
    const generic = !t || GENERIC_TITLES.has(t.toLowerCase()) || t === p?.foreground || isProgramPath(t);
    const cwd = p?.cwd ?? a?.cwd;
    const attn = p?.attention ?? null;
    const worker = isWorker(a);
    // A host whose own turn is over while its workers go on isn't finished (docs/66).
    const team = a && !worker ? workersOf(r.children) : null;
    const waiting = !!team?.running && (a!.state === "done" || a!.state === "idle") && bucketOf(a) !== "needs";
    f = {
      // cmd's name for it (docs/32-session-names.md), else its kind while cmd's is on
      // the way; without AI naming, its terminal title, last prompt or spawn prompt.
      // A worker is named by its launch's description, else its type.
      name: a
        ? (a.name ?? (worker ? (a.spawn.agentType ?? null) : null) ?? (cmdNames ? null : ((!generic ? t : null) ?? a.lastPrompt ?? a.spawn.prompt)) ?? kindLabel(a.kind))
        : (!generic ? t : null) || p?.foreground || "Terminal",
      // A worker's kind is its type ("Explore"), not its host's program.
      kind: worker ? (a!.spawn.agentType ?? undefined) : p?.foreground || a?.kind || "terminal",
      // An agent's place is where it works: its worktree, when it moved out of its cwd's checkout (docs/35).
      place: a?.git && !(cwd === a.git.top || cwd?.startsWith(a.git.top + "/")) ? shortPath(a.git.top) : cwd ? shortPath(cwd) : undefined,
      // A terminal's attention marker (a bell, a notification, a finished command;
      // see packages/core/src/notifications/center.ts) shows like an agent's state until seen.
      status: a ? (waiting ? hostStatus(a, team!) : worker ? workerStatus(a, now) : agentStatus(a, now)) : attn ? { text: attn.text, key: `attention:${attn.kind}` } : undefined,
      light: a ? (waiting ? "working" : ledOf(a)) : undefined,
      tone: !a && attn ? (attn.urgent ? "needs" : "unseen") : undefined,
      icon: "terminal-window",
    };
  }
  // Rule 2: no repeats (a shell named after its process, a page titled with its host).
  if (f.kind?.toLowerCase() === f.name.toLowerCase()) f.kind = undefined;
  if (f.place === f.name) f.place = undefined;
  return f;
}

/** A window's accessible name: its title bar's name, kind and place ("zsh, ~"), for the tile, its sidebar row and scripts. */
export function labelOf(r: SidebarRow): string {
  const f = fieldsOf(r, undefined, Date.now());
  return [f.name, f.kind, f.place].filter(Boolean).join(", ");
}

/** An agent's status line: what it says it does, else its state ("Done 4m ago"). */
export function agentStatus(a: Agent, now: number): { text: string; key: string } {
  const text = (() => {
    switch (a.state) {
      case "needs_input":
        return a.detail ?? "Needs input";
      case "working":
        return a.detail ?? "Working…";
      case "done":
        return `Done ${ago(a.stateSince, now)}`;
      case "starting":
        return "Starting…";
      case "exited":
        return "Exited";
      case "failed":
        return a.detail ?? "Failed";
      default:
        return "idle";
    }
  })();
  return { text, key: a.state };
}

export { isActive };

/** A host's workers (docs/66) among its rows below it, nested ones too: how many there are and how many still run. */
export function workersOf(children: SidebarRow[]): { running: number; total: number } {
  let running = 0;
  let total = 0;
  for (const a of children.flatMap(treeOf)) {
    if (!isWorker(a)) continue;
    total++;
    if (isActive(a)) running++;
  }
  return { running, total };
}

/** "3 workers running", "2 of 3 workers running". */
export function workersText({ running, total }: { running: number; total: number }): string {
  if (running === total) return `${running} ${running === 1 ? "worker" : "workers"} running`;
  return `${running} of ${total} workers running`;
}

/** A host whose turn is over while its workers run: "Done · 3 workers running". */
function hostStatus(a: Agent, team: { running: number; total: number }): { text: string; key: string } {
  return { text: a.state === "done" ? `Done · ${workersText(team)}` : workersText(team), key: "workers" };
}

/** A worker's line: what it does, asks, or how it ended ("Failed: …", "Stopped"). */
export function workerStatus(a: Agent, now: number): { text: string; key: string } {
  switch (a.state) {
    case "failed":
      return { text: a.detail ? `Failed: ${a.detail}` : "Failed", key: a.state };
    case "exited":
      return { text: a.detail ?? "Stopped", key: a.state };
    default:
      return agentStatus(a, now);
  }
}

/** An agent's status light (StatusDot's agent states). Terminals without an agent show their icon. */
export type Led = "needs" | "unseen" | "done" | "working" | "idle" | "off";

export function ledOf(a: Agent): Led {
  const b = bucketOf(a);
  if (b === "needs") return "needs";
  if (b === "unseen") return "unseen";
  if (a.state === "done") return "done";
  if (a.state === "working" || a.state === "starting") return "working";
  if (a.state === "exited" || a.state === "failed") return "off";
  return "idle";
}

export function project(cwd: string): string {
  return shortPath(cwd).split("/").filter(Boolean).pop() ?? "~";
}

/**
 * Where something is, said only where it differs from its workspace (docs/35): no
 * chip in the workspace's own checkout; a linked worktree's branch; another
 * project's name. The hue is always the project's, so a project's worktrees
 * look alike. Outside a repository: the folder's name, only outside the workspace.
 */
export function whereOf(git: GitPlace | null | undefined, cwd: string | null | undefined, workspace: Pick<Workspace, "root" | "home" | "git"> | undefined): { text: string; hue: number; tip: string } | null {
  const at = placeAgainst(git, cwd, workspace);
  if (!at) return null;
  if ("folder" in at) {
    const text = project(at.folder);
    return text === "~" ? null : { text, hue: projectHue(text), tip: shortPath(at.folder) };
  }
  const g = at.git;
  const name = project(g.project);
  const text = g.linked ? (g.branch ?? project(g.top)) : name;
  // In the workspace's project, its main checkout (from a worktree's workspace) is just the project.
  const tip = g.linked ? `${name} · worktree on ${g.branch ?? "a detached HEAD"} · ${shortPath(g.top)}` : `${name}${at.sameProject ? " · main checkout" : ""} · ${shortPath(g.top)}`;
  return { text, hue: projectHue(name), tip };
}

/** A workspace's line under its name (picker, switcher): where it is, whose worktree it is, whether its folder is gone (docs/35). */
// The folder first: the switcher clips the start of a long detail, and keeps what's after it.
export const workspaceDetail = (sp: Workspace) => [shortPath(sp.root), sp.git?.linked ? `worktree of ${project(sp.git.project)}` : null, sp.gone ? "folder removed" : null].filter(Boolean).join(" · ");

/** Workspaces with a project's worktrees together, after its main checkout; otherwise in the order given. */
export function byProject(list: Workspace[]): Workspace[] {
  const key = (sp: Workspace) => sp.git?.project ?? sp.root;
  const first = new Map<string, number>();
  list.forEach((sp, i) => first.has(key(sp)) || first.set(key(sp), i));
  return list
    .map((sp, i) => ({ sp, i }))
    .sort((a, b) => first.get(key(a.sp))! - first.get(key(b.sp))! || Number(!!a.sp.git?.linked) - Number(!!b.sp.git?.linked) || a.i - b.i)
    .map((x) => x.sp);
}

/** Stable per-project hue (FNV-1a), as in the ghostty-agents fork. */
export function projectHue(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  return (h >>> 0) % 360;
}

/**
 * Names of the open windows that use one of these paths or something in them:
 * a terminal working there, a file browser rooted there, a file open in a
 * window. Moving the path leaves them with the old one (drag and drop asks first).
 */
export function windowsUsing(paths: string[], panes: Iterable<Pane>, windows: Iterable<AppWindow>): string[] {
  const inside = (p: string) => paths.some((q) => p === q || p.startsWith(q + "/"));
  const names: string[] = [];
  for (const p of panes) if (p.exitCode === null && inside(p.cwd)) names.push(p.title || "Terminal");
  for (const w of windows) {
    const p = w.state.path;
    if (typeof p === "string" && p && inside(p)) names.push(w.title || p.slice(p.lastIndexOf("/") + 1));
  }
  return names;
}

/**
 * The home folder a path is in: the user's (from the preload, so $HOME counts),
 * else any /Users/<name> (another account's, or no bridge: tests).
 */
export function homeOf(p: string): string | null {
  const home = (globalThis as { cmd?: { homeDir?: string } }).cmd?.homeDir;
  if (home && (p === home || p.startsWith(home + "/"))) return home;
  return /^\/Users\/[^/]+/.exec(p)?.[0] ?? null;
}

export function shortPath(p: string): string {
  const home = homeOf(p);
  return home ? "~" + p.slice(home.length) : p;
}

/** The folder a path is in, short ("~/src" for ~/src/cmd). */
export const parentOf = (p: string) => shortPath(p.split("/").slice(0, -1).join("/") || "/");

export function ago(ts: number, now: number): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function paneOfRow(r: SidebarRow): PaneId | null {
  return r.pane?.id ?? null;
}

// ── grid slots ───────────────────────────────────────────

/**
 * Tile order for the grid: the remembered order first (dropping closed panes),
 * then panes not placed yet, oldest first, so new terminals take the next slot.
 */
export function arrangeTiles<T extends { id: string; createdAt: number }>(order: string[], panes: T[]): T[] {
  const byId = new Map(panes.map((p) => [p.id, p]));
  const placed = order.map((id) => byId.get(id)).filter((p): p is T => !!p);
  const seen = new Set(placed.map((p) => p.id));
  const rest = panes.filter((p) => !seen.has(p.id)).sort((a, b) => a.createdAt - b.createdAt);
  return [...placed, ...rest];
}

/** Columns × rows for n tiles: as square as possible, wider than tall. */
export function gridShape(n: number): { cols: number; rows: number } {
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  return { cols, rows: Math.max(1, Math.ceil(n / cols)) };
}

/** Move `id` to index `to`, shifting the tiles in between (insert, not swap). */
export function moveInOrder(ids: string[], id: string, to: number): string[] {
  const from = ids.indexOf(id);
  if (from < 0) return ids;
  const target = Math.max(0, Math.min(to, ids.length - 1));
  if (from === target) return ids;
  const next = ids.filter((x) => x !== id);
  next.splice(target, 0, id);
  return next;
}


// ── focus after close ────────────────────────────────────

/** Record a visit: most recent first, no duplicates, capped. */
export function pushHistory(history: string[], id: string, cap = 50): string[] {
  return [id, ...history.filter((x) => x !== id)].slice(0, cap);
}

// ── resource usage ───────────────────────────────────────

export function formatBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(n >= 10 * 1024 ** 3 ? 0 : 1)} GB`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`;
  if (n < 1024) return `${n} B`;
  return `${Math.round(n / 1024)} KB`;
}

/** "412 MB · 3%" (CPU only when noticeable). */
export function usageLabel(u: { memory: number; cpu: number } | null): string | null {
  if (!u) return null;
  const cpu = u.cpu >= 1 ? ` · ${Math.round(u.cpu)}%` : "";
  return `${formatBytes(u.memory)}${cpu}`;
}
