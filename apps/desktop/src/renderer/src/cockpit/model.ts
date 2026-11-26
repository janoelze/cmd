// The Cockpit's view model (docs/64): its conversation is the core's (protocol CockpitItem);
// here are its attachments, monitors (phase 3) and its status column, built from the core's
// workspaces, agents, terminals and windows: workspaces by activity, each with its agents and
// what runs in its terminals, the quiet ones folded to a line. Pure, so stories and tests
// build it from fixtures.

import type { Agent, AppWindow, CockpitAttachment, CockpitGrants, CockpitMonitors, Pane, Workspace, WorkspaceId } from "@cmd/protocol";
import { kindLabel, workersRunning, workspaceIcon } from "@cmd/protocol";
import { iconOr, type DotState, type IconName } from "@cmd/ui";
import { agentStatus, byActivity, ledOf, workspaceAttention } from "../lib/model.ts";

/** A file going with a message: sent on as its path (the core's CockpitAttachment). */
export type Attachment = CockpitAttachment;

/** A monitor the Cockpit set itself: what it waits for, when it fires next (null: on an event, not a time). */
export interface CockpitMonitor {
  id: string;
  text: string;
  next: number | null;
}

/** The Cockpit's marks on agents' lines (shepherd grants, what it did unattended): "directed by the Cockpit · 2 min", else "Cockpit directs". */
export function withGrants(ws: StatusWorkspace[], g: CockpitGrants | null, now: number): StatusWorkspace[] {
  if (!g || (!g.grants.length && !g.directed.length)) return ws;
  const directed = new Map(g.directed.map((d) => [d.agentId, d.at]));
  const granted = new Set(g.grants.map((x) => x.agentId));
  const mark = (key: string) => (directed.has(key) ? `directed by the Cockpit · ${since(directed.get(key)!, now)}` : granted.has(key) ? "Cockpit directs" : undefined);
  return ws.map((w) => ({ ...w, lines: w.lines.map((l) => (mark(l.key) ? { ...l, mark: mark(l.key) } : l)) }));
}

/** A window's name as a step names it: a terminal with an agent by the agent (its name, else its kind: never "zsh"), a terminal's title or process, a window's title. */
export function windowLabel(s: Pick<StatusSource, "panes" | "agents" | "windows">, id: string): string | null {
  const pane = s.panes.get(id);
  if (pane) {
    const agent = pane.agentId ? s.agents.get(pane.agentId) : undefined;
    if (agent) return agent.name ?? kindLabel(agent.kind);
    return pane.title || pane.foreground || "Terminal";
  }
  const w = s.windows.get(id);
  return w ? w.title || w.kind : null;
}

/** The core's monitors as the status column lists them. */
export const monitorsOf = (m: CockpitMonitors | null): CockpitMonitor[] => (m?.monitors ?? []).map((x) => ({ id: x.id, text: x.label, next: x.next }));

/** Why monitors wait, in a line for the status column; null while they don't. */
export function monitorsHeld(m: CockpitMonitors | null, now: number): string | null {
  if (!m?.hold) return null;
  const waiting = m.waiting ? `${m.waiting} waiting · ` : "";
  return m.hold.why === "wakeups" ? `${waiting}${m.wakeups.limit} wake-ups this hour used, ${until(m.hold.until, now)}` : `${waiting}today's tokens are used`;
}

/** Where a click in the status column goes: a workspace, and a window to select there. */
export interface StatusTarget {
  workspaceId: WorkspaceId;
  windowId?: string;
}

export interface StatusLine {
  key: string;
  name: string;
  /** "working · 12 min", "needs you", "done 4 min". */
  state: string;
  /** What it says it does ("Running the tests"), when it says. */
  detail?: string;
  icon: IconName;
  light?: DotState;
  tone?: "needs" | "danger";
  target: StatusTarget;
  /** The Cockpit's mark on an agent: it may direct it without asking, or did lately while you were away. */
  mark?: string;
}

export interface StatusWorkspace {
  id: WorkspaceId;
  name: string;
  icon: IconName;
  /** Its checkout's branch, where that isn't its name. */
  branch: string | null;
  attention: "needs" | "unseen" | null;
  /** When anything last happened in it. */
  at: number | null;
  /** Its agents, then the commands running in its terminals. */
  lines: StatusLine[];
  /** Nothing running: one line, with what's open in it. */
  quiet: string | null;
}

/** The core's state the status column reads (the app's store, or the Cockpit's own mirror). */
export interface StatusSource {
  workspaces: Map<WorkspaceId, Workspace>;
  agents: Map<string, Agent>;
  panes: Map<string, Pane>;
  windows: Map<string, AppWindow>;
}

/** A time since, short: "now", "40 s", "12 min", "2 h", "3 d". */
export function since(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 10) return "now";
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} d`;
}

/** A time ahead, short: "now" once it's due, else "in 9 min". */
export function until(at: number, now: number): string {
  return at <= now + 10_000 ? "now" : `in ${since(now, at)}`;
}

/** An agent's state and for how long, as the column says it. */
export function agentLine(a: Agent, now: number): string {
  const d = since(a.stateSince, now);
  switch (a.state) {
    case "needs_input":
      return "needs you";
    case "working":
      return `working · ${d}`;
    case "done":
      return `done ${d === "now" ? "now" : d}`;
    case "starting":
      return "starting";
    case "failed":
      return "failed";
    case "exited":
      return "exited";
    default:
      return `idle · ${d}`;
  }
}

/** The file's kind, from its name. */
export function attachmentKind(name: string): Attachment["kind"] {
  if (/\.(png|jpe?g|gif|webp|avif|heic|bmp|tiff?|svg)$/i.test(name)) return "image";
  if (/\.pdf$/i.test(name)) return "pdf";
  return "file";
}

export const attachmentOf = (path: string): Attachment => {
  const name = path.slice(path.lastIndexOf("/") + 1) || path;
  return { path, name, kind: attachmentKind(name) };
};

const shellName = (p: Pane) => p.shell.slice(p.shell.lastIndexOf("/") + 1);
/** A terminal running something other than its shell, with no agent in it: a command or a server. */
const running = (p: Pane) => !p.agentId && p.exitCode === null && !!p.foreground && p.foreground !== shellName(p) && !/^-?(zsh|bash|fish|sh)$/.test(p.foreground);

const count = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : null);

/** The status column: open workspaces by activity, each with its agents and running commands. */
export function statusOf(s: StatusSource, now: number): StatusWorkspace[] {
  const attention = workspaceAttention(s);
  return byActivity(s).flatMap((ws) => {
    if (ws.closedAt !== null) return [];
    const agents = [...s.agents.values()].filter((a) => a.workspaceId === ws.id && a.state !== "exited" && !a.parentId);
    const panes = [...s.panes.values()].filter((p) => p.workspaceId === ws.id);
    const windows = [...s.windows.values()].filter((w) => w.workspaceId === ws.id);
    const lines: StatusLine[] = [
      ...agents
        .sort((a, b) => Number(b.state === "needs_input") - Number(a.state === "needs_input") || b.stateSince - a.stateSince)
        .map((a): StatusLine => {
          const st = agentStatus(a, now);
          // A host whose turn ended while its workers (docs/66) still run isn't done: it answers them in a turn of its own.
          const workers = a.state === "done" || a.state === "idle" ? workersRunning(a, s.agents.values()) : 0;
          return {
            key: a.id,
            name: a.name ?? a.kind,
            state: workers ? `working · ${workers} ${workers === 1 ? "worker" : "workers"}` : agentLine(a, now),
            detail: a.detail && (a.state === "working" || a.state === "needs_input") ? st.text : undefined,
            icon: "robot",
            light: workers ? "working" : ledOf(a),
            tone: a.state === "needs_input" ? "needs" : a.state === "failed" ? "danger" : undefined,
            target: { workspaceId: ws.id, windowId: a.paneId ?? undefined },
          };
        }),
      ...panes.filter(running).map(
        (p): StatusLine => ({ key: p.id, name: p.title && p.title !== p.foreground ? p.title : p.foreground, state: `running · ${since(p.createdAt, now)}`, icon: "terminal-window", target: { workspaceId: ws.id, windowId: p.id } }),
      ),
    ];
    // Its own checkout's branch, from a terminal or agent working in it.
    const git = [...panes.map((p) => p.git), ...agents.map((a) => a.git)].find((g) => g && g.top === ws.root);
    const branch = git?.branch && git.branch !== ws.name ? git.branch : null;
    const last = Math.max(ws.lastActiveAt, ...agents.map((a) => a.stateSince), ...panes.map((p) => p.lastActivityAt));
    const quiet = lines.length ? null : ([count(panes.length, "terminal", "terminals"), count(windows.length, "window", "windows")].filter(Boolean).join(" · ") || "nothing open");
    return [{ id: ws.id, name: ws.name, icon: iconOr(workspaceIcon(ws), "folder"), branch, attention: attention.get(ws.id) ?? null, at: last > 0 ? last : null, lines, quiet }];
  });
}
