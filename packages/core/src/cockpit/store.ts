// Where the Cockpit's conversation is kept (docs/64), in cmd's database: the current one
// (cockpit_conversation, one row) and the ones New Conversation put away (cockpit_past), to open
// again. Without a database (tests) nothing is kept. Direction has its own table (direction.ts).

import type { DatabaseSync } from "node:sqlite";
import type { ModelMessage } from "ai";
import type { AgentId, AgentState, CockpitItem, CockpitPast, CockpitUsage, PaneId, WindowId } from "@cmd/protocol";
import { logger } from "@cmd/protocol/node";

const log = logger("cockpit");

/** A conversation as kept. */
export interface Saved {
  id: string;
  name: string | null;
  items: CockpitItem[];
  messages: ModelMessage[];
  refs: Record<string, WindowId>;
  system: string | null;
  rules: string | null;
  agents: [AgentId, AgentState][];
  commands: [PaneId, { label: string; url: string | null }][];
  usage: CockpitUsage;
  model: string | null;
  /** Decisions recorded so far (their refs count up: dec1, dec2…). */
  decisions: number;
  /** Each workspace's status as last told (brief.ts keys), for the next turn's diff; null: not told yet. */
  seen: Record<string, string> | null;
}

export class CockpitStore {
  #db: DatabaseSync | null;

  constructor(db: DatabaseSync | null) {
    this.#db = db;
    db?.exec(`CREATE TABLE IF NOT EXISTS cockpit_conversation (k INTEGER PRIMARY KEY CHECK (k = 1), json TEXT NOT NULL, at INTEGER NOT NULL)`);
    db?.exec(`CREATE TABLE IF NOT EXISTS cockpit_past (id TEXT PRIMARY KEY, title TEXT NOT NULL, at INTEGER NOT NULL, requests INTEGER NOT NULL, json TEXT NOT NULL)`);
    db?.exec(`CREATE INDEX IF NOT EXISTS cockpit_past_at ON cockpit_past (at)`);
  }

  load(): Saved | null {
    try {
      const row = this.#db?.prepare("SELECT json FROM cockpit_conversation WHERE k = 1").get() as { json: string } | undefined;
      return row ? (JSON.parse(row.json) as Saved) : null;
    } catch {
      return null;
    }
  }

  /** null: there is nothing to keep. */
  save(saved: Saved | null): void {
    if (!this.#db) return;
    try {
      if (!saved) this.#db.prepare("DELETE FROM cockpit_conversation").run();
      else this.#db.prepare("INSERT OR REPLACE INTO cockpit_conversation (k, json, at) VALUES (1, ?, ?)").run(JSON.stringify(saved), Date.now());
    } catch (e) {
      log.warn(`could not save the conversation: ${(e as Error).message}`);
    }
  }

  /** Into the past conversations, under its own id. */
  putAway(past: Omit<CockpitPast, "id">, saved: Saved): void {
    this.#db?.prepare("INSERT OR REPLACE INTO cockpit_past (id, title, at, requests, json) VALUES (?, ?, ?, ?, ?)").run(saved.id, past.title, past.at, past.requests, JSON.stringify(saved));
  }

  history(): CockpitPast[] {
    return (this.#db?.prepare("SELECT id, title, at, requests FROM cockpit_past ORDER BY at DESC LIMIT 100").all() ?? []) as unknown as CockpitPast[];
  }

  /** A past conversation, taken out of the past ones; null when it is gone. */
  take(id: string): Saved | null {
    const row = this.#db?.prepare("SELECT json FROM cockpit_past WHERE id = ?").get(id) as { json: string } | undefined;
    if (!row) return null;
    this.#db!.prepare("DELETE FROM cockpit_past WHERE id = ?").run(id);
    return JSON.parse(row.json) as Saved;
  }
}
