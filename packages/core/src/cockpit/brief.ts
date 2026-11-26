// The global brief (docs/64, Seeing everything): every open workspace in a line or two, what the
// Cockpit knows without looking: its name, branch and uncommitted changes, its agents (name,
// state and for how long), running commands and servers, when anything last happened, and
// today's journal headline. Workspaces with nothing running and nothing in the last day are a
// count. Told in full at a conversation's start and as what changed in each turn after: each
// workspace has a key without times, so a turn hears only about workspaces that really changed.

import type { ActionRun, Agent, Method, Pane, Params, Result, Workspace, WorkspaceId } from "@cmd/protocol";
import { isWorker, kindLabel, workersRunning } from "@cmd/protocol";

/** What the brief is made from, read in one go (gather). */
export interface BriefSnapshot {
  workspaces: Workspace[];
  panes: Pane[];
  agents: Agent[];
  git: Map<WorkspaceId, { branch: string | null; changed: number } | null>;
  runs: Map<WorkspaceId, { name: string; run: ActionRun }[]>;
  headline: Map<WorkspaceId, string | null>;
  /** Agent integration (`agents.integration`): whether agents in cmd's terminals have cmd's tools. Unknown: left out. */
  integration?: boolean;
}

/** The line about agent integration at the top of the brief: what agents can do with cmd's windows, or where it is turned on. */
export const integrationLine = (on: boolean) =>
  on
    ? "- Agent integration is on: agents in cmd's terminals have cmd's tools (the \"cmd\" MCP server: look, read, open, page, wait…), so they can use cmd's windows themselves, browsers included."
    : "- Agent integration is off: agents in cmd's terminals can't use cmd's windows or tools (no browser pages, no reading other terminals). The person turns it on in Settings → AI & Agents → Setup; you can't change settings.";

/** One workspace in the brief: `key` (no times) says whether it changed since it was last told. */
export interface BriefLine {
  id: WorkspaceId;
  name: string;
  quiet: boolean;
  key: string;
  text: string;
}

/** Local midnight of today's work day (04:00 to 04:00, as the journal's). */
export function workDay(now = new Date()): number {
  const d = new Date(now.getTime() - 4 * 3600_000);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Quiet after this long with nothing running. */
const QUIET_MS = 24 * 3600_000;
const SHELLS = /^-?(zsh|bash|fish|sh|login)$/;

const ago = (ms: number, now: number) => {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)}m ago` : s < 86400 ? `${Math.round(s / 3600)}h ago` : `${Math.round(s / 86400)}d ago`;
};
const span = (ms: number, now: number) => ago(ms, now).replace(/ ago$/, "").replace("just now", "<1m");
const oneLine = (s: string | null | undefined, max = 100) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** An agent as the person names it: Claude “Parser”. */
export const agentName = (a: Pick<Agent, "kind" | "name">) => `${kindLabel(a.kind)}${a.name ? ` “${a.name}”` : ""}`;

const STATE: Record<string, string> = { needs_input: "needs input", working: "working", done: "done", idle: "idle", failed: "failed", starting: "starting" };

/** Read what the brief needs through the core's methods; a part that fails is left out. */
export async function gather(call: <M extends Method>(m: M, p: Params<M>) => Promise<Result<M>>, workspaces: Workspace[], integration?: boolean): Promise<BriefSnapshot> {
  const safe = <T,>(p: Promise<T>) => p.catch(() => null);
  const [panes, agents] = await Promise.all([safe(call("pane.list", {})), safe(call("agent.list", {}))]);
  const snap: BriefSnapshot = { workspaces, panes: panes ?? [], agents: agents ?? [], git: new Map(), runs: new Map(), headline: new Map(), ...(integration === undefined ? {} : { integration }) };
  const date = workDay();
  await Promise.all(
    workspaces.map(async (ws) => {
      const [git, actions, day] = await Promise.all([
        ws.home ? null : safe(call("git.status", { path: ws.root })),
        safe(call("actions.list", { workspaceId: ws.id })),
        safe(call("journal.day", { workspaceId: ws.id, date, write: "never" })),
      ]);
      snap.git.set(ws.id, git ? { branch: git.branch, changed: Object.keys(git.files).length } : null);
      const names = new Map([...(actions?.actions ?? []), ...(actions?.history ?? [])].map((a) => [a.id, a.name]));
      snap.runs.set(ws.id, (actions?.runs ?? []).filter((r) => r.endedAt === null).map((run) => ({ name: names.get(run.actionId) ?? run.actionId, run })));
      snap.headline.set(ws.id, day?.headline || null);
    }),
  );
  return snap;
}

/** Each open workspace's line, busiest first (anything needing the person, then by last activity). */
export function briefLines(s: BriefSnapshot, now = Date.now()): BriefLine[] {
  const lines = s.workspaces.map((ws): BriefLine & { last: number; needs: boolean } => {
    // Workers (docs/66) are told as a count on their host's line, not as agents of their own.
    const agents = s.agents.filter((a) => a.workspaceId === ws.id && a.state !== "exited" && !isWorker(a));
    const workers = new Map(agents.map((a) => [a.id, workersRunning(a, s.agents)]));
    const panes = s.panes.filter((p) => p.workspaceId === ws.id);
    const runs = s.runs.get(ws.id) ?? [];
    const running = panes.filter((p) => !p.agentId && p.exitCode === null && p.foreground && !SHELLS.test(p.foreground) && !runs.some((r) => r.run.paneId === p.id));
    const last = Math.max(ws.lastActiveAt, ...panes.map((p) => p.lastActivityAt), ...agents.map((a) => a.stateSince));
    const git = s.git.get(ws.id);
    const where = git ? `branch ${git.branch ?? "(detached)"}, ${git.changed ? `${git.changed} uncommitted` : "clean"}` : ws.home ? "home folder" : "not in git";
    const head = `${ws.name} (${where})`;
    const agentText = agents.map((a) => {
      const doing = a.state === "working" ? oneLine(a.detail) : a.state === "needs_input" ? oneLine(a.detail ?? a.lastMessage) : "";
      const w = workers.get(a.id)!;
      return `${agentName(a)}: ${STATE[a.state] ?? a.state} ${span(a.stateSince, now)}${w ? ` · ${w} ${w === 1 ? "worker" : "workers"} running` : ""}${doing ? ` · ${doing}` : ""}`;
    });
    const serving = runs.map((r) => `${r.name}${r.run.url ? ` at ${r.run.url}` : ""}`);
    const cmds = running.map((p) => p.foreground);
    const headline = s.headline.get(ws.id);
    const quiet = !agents.length && !runs.length && !running.length && now - last > QUIET_MS;
    const text = [
      `- ${head} · last activity ${ago(last, now)}`,
      ...agentText.map((t) => `  ${t}`),
      ...(serving.length ? [`  running: ${serving.join("; ")}`] : []),
      ...(cmds.length ? [`  in terminals: ${cmds.join(", ")}`] : []),
      ...(headline ? [`  today: ${oneLine(headline, 160)}`] : []),
    ].join("\n");
    // What counts as a change: not the times, nor what a working agent is on this minute.
    const key = [head, ...agents.map((a) => `${a.id}:${a.name}:${a.state}:${workers.get(a.id)}`), ...serving, ...cmds, headline ?? ""].join("|");
    return { id: ws.id, name: ws.name, quiet, key, text, last, needs: agents.some((a) => a.state === "needs_input" || a.state === "failed") };
  });
  const sorted = lines.sort((a, b) => Number(b.needs) - Number(a.needs) || b.last - a.last).map(({ last: _l, needs: _n, ...l }) => l);
  if (s.integration === undefined) return sorted;
  const on = s.integration;
  return [{ id: "integration", name: "Agent integration", quiet: false, key: on ? "on" : "off", text: integrationLine(on) }, ...sorted];
}

/** The brief in full. */
export function briefText(lines: BriefLine[]): string {
  const shown = lines.filter((l) => !l.quiet);
  const quiet = lines.length - shown.length;
  if (!lines.some((l) => l.id !== "integration")) return [...lines.map((l) => l.text), "No workspaces are open."].join("\n");
  return [...shown.map((l) => l.text), ...(quiet ? [`(${quiet} more workspace${quiet === 1 ? "" : "s"} with nothing in the last day)`] : [])].join("\n");
}

/** What changed since `seen` (keys by workspace), or null when nothing did. */
export function briefDiff(seen: Record<string, string>, lines: BriefLine[]): string | null {
  const out: string[] = [];
  for (const l of lines) if (seen[l.id] !== l.key) out.push(seen[l.id] === undefined && l.id !== "integration" ? `${l.text} (opened)` : l.text);
  const ids = new Set(lines.map((l) => l.id));
  for (const [id, key] of Object.entries(seen)) if (!ids.has(id)) out.push(`- ${key.split("|")[0]} was closed`);
  return out.length ? out.join("\n") : null;
}

export const keysOf = (lines: BriefLine[]): Record<string, string> => Object.fromEntries(lines.map((l) => [l.id, l.key]));
