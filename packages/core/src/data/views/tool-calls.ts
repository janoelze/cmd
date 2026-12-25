// The tool calls open in each pane (docs/68): a PostToolUse names its PreToolUse as
// its parent, and every tool result asked the log for it, reading every hook of the
// last day (16 ms on a 4.6 GB log, 69 after a busy day). Kept in memory instead,
// from the call to its end; the log is read once per pane, for calls begun before
// this core started.

import type { DataEvent, PaneId } from "@cmd/protocol";
import type { DataService } from "../service.ts";

/** How long a call can take: an older PreToolUse is no parent. */
const CALL_MS = 86400_000;
/** Open calls kept per pane, the oldest dropped first: one whose end never came (an interrupt) stays until then. */
const MAX_OPEN = 200;
/** What ends a call; what comes between (PermissionRequest) leaves it open. */
const ENDS = new Set(["PostToolUse", "PostToolUseFailure"]);

type Call = { id: string; at: number };
interface PaneCalls {
  open: Map<string, Call>;
  /** The log was read for calls from before this core. */
  read: boolean;
}

export class ToolCalls {
  #data: DataService;
  #panes = new Map<PaneId, PaneCalls>();

  constructor(data: DataService) {
    this.#data = data;
    // A forgotten event is no parent: what's left is read from the log again.
    data.on("removed", () => this.#panes.clear());
  }

  /** The PreToolUse event of a tool call in a pane, for what follows it. */
  startOf(paneId: PaneId, toolId: string, at: number): string | null {
    const p = this.#pane(paneId);
    if (!p.open.has(toolId) && !p.read) this.#read(paneId, p, at);
    const call = p.open.get(toolId);
    return call && call.at >= at - CALL_MS ? call.id : null;
  }

  /** A stored hook event of a call: its start is remembered, its end forgets it. */
  seen(paneId: PaneId, toolId: string, name: string, ev: DataEvent): void {
    if (name === "PreToolUse") this.#keep(this.#pane(paneId), toolId, { id: ev.id, at: ev.at });
    else if (ENDS.has(name)) this.#panes.get(paneId)?.open.delete(toolId);
  }

  paneGone(paneId: PaneId): void {
    this.#panes.delete(paneId);
  }

  #pane(paneId: PaneId): PaneCalls {
    let p = this.#panes.get(paneId);
    if (!p) this.#panes.set(paneId, (p = { open: new Map(), read: false }));
    return p;
  }

  #keep(p: PaneCalls, toolId: string, call: Call): void {
    p.open.delete(toolId); // set again last: the newest
    p.open.set(toolId, call);
    if (p.open.size > MAX_OPEN) p.open.delete(p.open.keys().next().value!);
  }

  /** The pane's newest calls in the log, behind those seen since. */
  #read(paneId: PaneId, p: PaneCalls, at: number): void {
    p.read = true;
    const rows = this.#data.store.db
      .prepare(`SELECT id, at, json_extract(data, '$.payload.tool_use_id') AS tool FROM events WHERE type = 'agent.hook' AND at >= ? AND pane_id = ? AND json_extract(data, '$.name') = 'PreToolUse' ORDER BY seq DESC LIMIT ?`)
      .all(at - CALL_MS, paneId, MAX_OPEN) as { id: string; at: number; tool: string | null }[];
    const since = [...p.open];
    p.open.clear();
    // Oldest first; of two with one id, the newest counts.
    for (const r of rows.reverse()) if (r.tool) this.#keep(p, r.tool, { id: r.id, at: r.at });
    for (const [tool, call] of since) this.#keep(p, tool, call);
  }
}
