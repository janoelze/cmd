// Windows reading the event log (docs/28 §4, scenario S6): a window's data.ts
// talks to the core over its own socket (widgets.sock), says which window it
// is with a token issued for that run, and may then query events, read-only,
// within the policy (policy.ts). Only a window whose manifest declares `events`
// gets one, and it's revoked when the run ends; the token says the window, its
// workspace and the classes its manifest declares, which is all the policy needs:
// nothing the window passes in a query widens it.

import { randomBytes } from "node:crypto";
import type { DataClass, DataEvent, DataQuery, StatQuery, StatResult } from "@cmd/protocol";
import { clampQuery, clampRows, PolicyError, readsClass, type Reader } from "./policy.ts";

export interface WidgetIdentity {
  widgetId: string;
  workspaceId: string | null;
  /** Classes of data its manifest declares (permissions.events). */
  events: string[];
}

/** Most rows one query may return a widget. */
export const WIDGET_QUERY_LIMIT = 1000;

/**
 * The windows socket for one run of a window's data.ts: none for a manifest that
 * declares no `events` (it has nothing to read), else a token, which `done()` revokes.
 */
export function runSocket(tokens: Pick<WidgetTokens, "issue" | "revoke">, path: string | null, id: WidgetIdentity): { socket: { path: string; token: string } | null; done: () => void } {
  if (!path || !id.events.length) return { socket: null, done: () => {} };
  const token = tokens.issue(id);
  return { socket: { path, token }, done: () => tokens.revoke(token) };
}

export class WidgetTokens {
  #tokens = new Map<string, WidgetIdentity & { expires: number }>();

  /** A token for one run of a window's data.ts, good for `ttlMs`. */
  issue(id: WidgetIdentity, ttlMs = 60_000): string {
    this.#sweep();
    const token = randomBytes(24).toString("base64url");
    this.#tokens.set(token, { ...id, expires: Date.now() + ttlMs });
    return token;
  }

  /** A run is over: its token stops working at once, not when it would have expired. */
  revoke(token: string): void {
    this.#tokens.delete(token);
  }

  /** The window behind a token, or null for an unknown or expired one. */
  check(token: string): WidgetIdentity | null {
    const t = this.#tokens.get(token);
    if (!t) return null;
    if (t.expires < Date.now()) return this.#tokens.delete(token), null;
    return { widgetId: t.widgetId, workspaceId: t.workspaceId, events: t.events };
  }

  #sweep(): void {
    const now = Date.now();
    for (const [k, t] of this.#tokens) if (t.expires < now) this.#tokens.delete(k);
  }
}

const reader = (id: WidgetIdentity): Reader => ({ kind: "widget", workspaceId: id.workspaceId, declared: id.events });

/** A window's query as the policy allows it: its workspace, the classes it may read, bounded. Throws PolicyError. */
export function widgetQuery(id: WidgetIdentity, q: DataQuery): DataQuery {
  return clampQuery(reader(id), q && typeof q === "object" ? q : {}, { fallback: 200, max: WIDGET_QUERY_LIMIT });
}

/** Runs a window's query: clamped going in, its rows cut to what the window may see coming out. */
export function widgetRead(id: WidgetIdentity, q: DataQuery, run: (q: DataQuery) => DataEvent[]): DataEvent[] {
  const clamped = widgetQuery(id, q);
  return clampRows(reader(id), clamped, run(clamped));
}

/**
 * A window's stat (docs/49, `stats()` in data.ts): only of a class it may read, only its own
 * workspace (whatever the query names), and its rankings no longer than a query's limit.
 */
export function widgetStats(id: WidgetIdentity, q: StatQuery, classOf: (stat: string) => DataClass, run: (q: StatQuery) => StatResult): StatResult {
  if (!q || typeof q !== "object" || typeof q.stat !== "string") throw new PolicyError("stats(): name a stat ({ stat: \"commands.runs\" })");
  const c = classOf(q.stat);
  if (!readsClass(reader(id), c)) throw new PolicyError(`stats(): "${q.stat}" is ${c} data: add "${c}" to permissions.events in the manifest`);
  const { workspaceId: _ignored, ...rest } = q;
  return run({ ...rest, ...(id.workspaceId ? { workspaceId: id.workspaceId } : {}), ...(q.top ? { top: Math.min(q.top, 50) } : {}) });
}
