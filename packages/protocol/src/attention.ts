// Sidebar ordering, shared so UI, CLI and Dock badge agree. See docs/07-ui-vision.md.

import type { Agent, Pane } from "./model.ts";

export type Bucket = "needs" | "unseen" | "rest";

/** A Claude Code subagent, a "worker" (docs/66): it runs in its host's terminal and reports to its host. */
export function isWorker(agent: Agent | null | undefined): boolean {
  return agent?.spawn?.source === "claude-subagent";
}

/** Still at it: starting, working or asking. */
export function isActive(agent: Agent): boolean {
  return agent.state === "starting" || agent.state === "working" || agent.state === "needs_input";
}

/** How many of a host's workers, at any depth, are still at it (docs/66). */
export function workersRunning(host: Agent, agents: Iterable<Agent>): number {
  let n = 0;
  for (const a of agents) if (a.rootId === host.id && a.id !== host.id && isWorker(a) && isActive(a)) n++;
  return n;
}

/**
 * A worker's question is its host's too (it shows in the host's terminal), but its end is
 * news for its host, not for the person: the host reads the result and goes on. So a
 * finished worker is never "unseen"; its host's own Done is, once its workers are through:
 * given every agent (`agents`), a host done while a worker of its still runs isn't done yet
 * (Claude answers the worker's result in a turn of its own, which ends in a Done again).
 */
export function bucketOf(agent: Agent | null, agents?: Iterable<Agent>): Bucket {
  if (!agent) return "rest";
  if (agent.state === "needs_input") return "needs";
  if (agent.state === "done" && (agent.seenAt ?? 0) < agent.stateSince && !isWorker(agent) && !(agents && workersRunning(agent, agents))) return "unseen";
  return "rest";
}

/** Waiting for you or done unseen; with `agents`, as bucketOf says it (a host's running workers count). */
export function needsAttention(agent: Agent, agents?: Iterable<Agent>): boolean {
  return bucketOf(agent, agents) !== "rest";
}

export interface Row {
  pane: Pane;
  agent: Agent | null;
}

const ORDER: Record<Bucket, number> = { needs: 0, unseen: 1, rest: 2 };

/**
 * needs-input first (longest wait first, so nothing starves),
 * then done-but-unseen (oldest first), then everything else by recency.
 */
export function sortRows(rows: Row[]): Row[] {
  return [...rows].sort((a, b) => {
    const ba = bucketOf(a.agent);
    const bb = bucketOf(b.agent);
    if (ba !== bb) return ORDER[ba] - ORDER[bb];
    if (ba === "rest") return activity(b) - activity(a);
    return a.agent!.stateSince - b.agent!.stateSince;
  });
}

function activity(r: Row): number {
  return Math.max(r.pane.lastActivityAt, r.agent?.stateSince ?? 0);
}
