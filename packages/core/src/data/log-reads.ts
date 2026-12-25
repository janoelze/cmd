// Reads of the event log that take in much of it (docs/68): 0.1 s to seconds on a big
// one. One function answers them from a connection; DataService.ask runs it in a worker
// for a log on disk (log-worker.ts), and at once for one in memory.

import type { DatabaseSync } from "node:sqlite";
import type { AgentCoverage, AgentKind, ActivityEvent, DataStats } from "@cmd/protocol";
import { logStats, toEvent, type Row } from "./store.ts";
import { toActivity } from "./views/activity.ts";

/** Each read's answer. */
export interface LogReads {
  /** What the log holds and how big (data.stats). */
  stats: DataStats;
  /** Rows per type (data.explain). */
  counts: { type: string; rows: number }[];
  /** What each agent's events carried since a time (agents.coverage). */
  coverage: AgentCoverage[];
}
export type LogRead = { op: "stats" } | { op: "counts" } | { op: "coverage"; since: number };

export function readLog<R extends LogRead>(db: DatabaseSync, file: string, r: R): LogReads[R["op"]];
export function readLog(db: DatabaseSync, file: string, r: LogRead): LogReads[LogRead["op"]] {
  if (r.op === "stats") return logStats(db, file);
  if (r.op === "counts") return db.prepare(`SELECT type, COUNT(*) AS rows FROM events GROUP BY type`).all() as LogReads["counts"];
  return coverage(db, r.since);
}

function coverage(db: DatabaseSync, since: number): AgentCoverage[] {
  const by = new Map<string, { c: AgentCoverage; sessions: Set<string>; has: Map<string, [number, number]>; unmapped: Set<string> }>();
  const rows = db.prepare(`SELECT *, json(data) AS data_json FROM events WHERE type IN ('agent.hook', 'agent.note') AND at >= ? ORDER BY seq`);
  for (const row of rows.iterate(since) as Iterable<unknown>) {
    const ev = toActivity(toEvent(row as Row), false);
    const agent = ev.agent ?? "unknown";
    let a = by.get(agent);
    if (!a) by.set(agent, (a = { c: { agent: agent as AgentKind, events: 0, sessions: 0, kinds: {}, fields: {}, unmapped: [], anomalies: 0, lastAt: null }, sessions: new Set(), has: new Map(), unmapped: new Set() }));
    a.c.events++;
    a.c.kinds[ev.kind] = (a.c.kinds[ev.kind] ?? 0) + 1;
    a.c.lastAt = Math.max(a.c.lastAt ?? 0, ev.at);
    if (ev.sessionId) a.sessions.add(ev.sessionId);
    if (ev.kind === "anomaly") a.c.anomalies++;
    if (ev.kind === "other" && ev.source === "hook") a.unmapped.add(ev.name);
    for (const [field, present] of fieldsOf(ev)) {
      const key = `${ev.kind}.${field}`;
      const [n, yes] = a.has.get(key) ?? [0, 0];
      a.has.set(key, [n + 1, yes + (present ? 1 : 0)]);
    }
  }
  return [...by.values()].map(({ c, sessions, has, unmapped }) => ({
    ...c,
    sessions: sessions.size,
    fields: Object.fromEntries([...has].map(([k, [n, yes]]) => [k, Math.round((yes / n) * 100) / 100])),
    unmapped: [...unmapped],
  }));
}

/** The fields worth knowing an agent sends, per kind: [name, present]. */
function fieldsOf(ev: ActivityEvent): [string, boolean][] {
  const common: [string, boolean][] = [["sessionId", !!ev.sessionId], ["cwd", !!ev.cwd]];
  switch (ev.kind) {
    case "session.start":
      return [...common, ["transcriptPath", !!ev.transcriptPath], ["home", !!ev.home]];
    case "prompt":
      return [...common, ["text", !!ev.text], ["turnId", !!ev.turnId]];
    case "tool.start":
      return [...common, ["tool", !!ev.tool], ["tool.id", !!ev.tool?.id], ["tool.label", !!ev.tool?.label]];
    case "tool.end":
      return [...common, ["tool", !!ev.tool], ["tool.id", !!ev.tool?.id], ["tool.durationMs", ev.tool?.durationMs !== undefined]];
    case "ask":
      return [...common, ["text", !!ev.text], ["tool", !!ev.tool]];
    case "stop":
    case "fail":
      return [...common, ["text", !!ev.text]];
    default:
      return common;
  }
}
