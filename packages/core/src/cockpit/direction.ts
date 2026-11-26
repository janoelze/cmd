// The Cockpit's direction (docs/64, The manager): what the person said about where the work
// should go, kept in cmd's database (cockpit_direction) and put into every turn. An entry is
// strategic (goals, constraints, how work is done) or tactical (a call on one issue, with an
// end); tactical ones end by a time, when the agent they're about exits, or when the Cockpit
// says their issue is done. Ended entries are kept, so a decision citing one still reads; ids
// (dir1, dir2…) are never reused. Without a database (tests) it is kept in memory.

import { DatabaseSync } from "node:sqlite";
import type { AgentId, DirectionEntry, DirectionKind, DirectionScope, DirectionUntil, WorkspaceId } from "@cmd/protocol";

interface Row {
  n: number;
  text: string;
  scope: string;
  workspace_id: string | null;
  agent_id: string | null;
  about: string | null;
  kind: string;
  until: string | null;
  at: number;
  updated_at: number;
  ended_at: number | null;
}

const entry = (r: Row): DirectionEntry => ({
  id: `dir${r.n}`,
  text: r.text,
  scope: r.scope as DirectionScope,
  workspaceId: r.workspace_id,
  agentId: r.agent_id,
  about: r.about,
  kind: r.kind as DirectionKind,
  until: r.until === null ? null : (JSON.parse(r.until) as DirectionUntil),
  at: r.at,
  updatedAt: r.updated_at,
  endedAt: r.ended_at,
});

const num = (id: string) => {
  const m = /^dir(\d+)$/.exec(id.trim());
  return m ? Number(m[1]) : NaN;
};

export interface NewDirection {
  text: string;
  scope: DirectionScope;
  workspaceId?: WorkspaceId | null;
  agentId?: AgentId | null;
  about?: string | null;
  kind: DirectionKind;
  until?: DirectionUntil;
}

/** When a tactical entry ends, from what the model or the person wrote: done, agent-exits, a date. Throws a message the model can act on. */
export function parseUntil(v: unknown): DirectionUntil {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const s = String(v).trim().toLowerCase();
  if (s === "done") return "done";
  if (s === "agent-exits" || s === "agent exits") return "agent-exits";
  const t = Date.parse(String(v));
  if (!Number.isFinite(t)) throw new Error(`until is done, agent-exits or a date and time (ISO 8601), not "${String(v)}"`);
  return t;
}

export class DirectionStore {
  #db: DatabaseSync;

  constructor(db: DatabaseSync | null) {
    this.#db = db ?? new DatabaseSync(":memory:");
    this.#db.exec(`CREATE TABLE IF NOT EXISTS cockpit_direction (n INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, scope TEXT NOT NULL, workspace_id TEXT, agent_id TEXT, about TEXT, kind TEXT NOT NULL, until TEXT, at INTEGER NOT NULL, updated_at INTEGER NOT NULL, ended_at INTEGER)`);
  }

  /** In force: strategic first, then by when they were said. */
  active(): DirectionEntry[] {
    return (this.#db.prepare("SELECT * FROM cockpit_direction WHERE ended_at IS NULL ORDER BY kind = 'tactical', n").all() as unknown as Row[]).map(entry);
  }

  /** Every entry: in force, then ended ones, newest first. */
  all(): DirectionEntry[] {
    return (this.#db.prepare("SELECT * FROM cockpit_direction ORDER BY ended_at IS NOT NULL, kind = 'tactical', CASE WHEN ended_at IS NULL THEN n ELSE -ended_at END").all() as unknown as Row[]).map(entry);
  }

  get(id: string): DirectionEntry | null {
    const row = this.#db.prepare("SELECT * FROM cockpit_direction WHERE n = ?").get(num(id)) as Row | undefined;
    return row ? entry(row) : null;
  }

  add(d: NewDirection, now = Date.now()): DirectionEntry {
    const r = this.#db
      .prepare("INSERT INTO cockpit_direction (text, scope, workspace_id, agent_id, about, kind, until, at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(d.text, d.scope, d.workspaceId ?? null, d.agentId ?? null, d.about ?? null, d.kind, d.until === undefined || d.until === null ? null : JSON.stringify(d.until), now, now);
    return this.get(`dir${Number(r.lastInsertRowid)}`)!;
  }

  /** Change an entry's words, scope, kind or end; null when there's no such entry. */
  update(id: string, patch: Partial<NewDirection>, now = Date.now()): DirectionEntry | null {
    const was = this.get(id);
    if (!was) return null;
    const next = { ...was, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as DirectionEntry;
    this.#db
      .prepare("UPDATE cockpit_direction SET text = ?, scope = ?, workspace_id = ?, agent_id = ?, about = ?, kind = ?, until = ?, updated_at = ? WHERE n = ?")
      .run(next.text, next.scope, next.workspaceId ?? null, next.agentId ?? null, next.about ?? null, next.kind, next.until === null ? null : JSON.stringify(next.until), now, num(id));
    return this.get(id);
  }

  /** It no longer holds; null when there's no such entry or it already ended. */
  end(id: string, now = Date.now()): DirectionEntry | null {
    const r = this.#db.prepare("UPDATE cockpit_direction SET ended_at = ? WHERE n = ? AND ended_at IS NULL").run(now, num(id));
    return r.changes ? this.get(id) : null;
  }

  delete(id: string): boolean {
    return this.#db.prepare("DELETE FROM cockpit_direction WHERE n = ?").run(num(id)).changes > 0;
  }

  /** End the tactical entries whose time passed, or whose agent is gone (`gone`); the ones ended. */
  expire(now: number, gone: (agentId: AgentId) => boolean): DirectionEntry[] {
    return this.active()
      .filter((e) => e.kind === "tactical" && ((typeof e.until === "number" && e.until <= now) || (e.until === "agent-exits" && !!e.agentId && gone(e.agentId))))
      .flatMap((e) => this.end(e.id, now) ?? []);
  }
}
