// The Operator (docs/51) became the Cockpit (docs/64): its conversations, each workspace's
// current one and the ones put away, become the Cockpit's past conversations, named with their
// workspace, once; its tables go after. Its windows are closed (the Cockpit lives in a window of
// its own, not on the board). Its approvals were every caller's already (tools/approvals.ts) and
// its old grants table was dropped before (docs/55), so none are left to move.

import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { CockpitItem, WorkspaceId } from "@cmd/protocol";
import { logger } from "@cmd/protocol/node";
import type { Saved } from "./store.ts";

const log = logger("cockpit");

/** An Operator conversation as it kept it (operator/store.ts, before it went). */
interface OperatorSaved {
  name?: string | null;
  items?: (Omit<Extract<CockpitItem, { kind: "tool" }>, "workspaceId" | "workspace"> | Exclude<CockpitItem, { kind: "tool" }>)[];
  messages?: Saved["messages"];
  refs?: Saved["refs"];
  agents?: Saved["agents"];
  commands?: Saved["commands"];
  usage?: Saved["usage"];
  model?: string | null;
}

const has = (db: DatabaseSync, table: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);

/** An Operator conversation as the Cockpit keeps one: its steps in its workspace, the system prompt the Cockpit's. */
export function fromOperator(o: OperatorSaved, workspaceId: WorkspaceId, workspace: string | null): Saved {
  const items = (o.items ?? []).map((i): CockpitItem => (i.kind === "tool" ? { ...i, workspaceId, workspace } : i));
  return {
    id: randomUUID(),
    name: o.name ? (workspace ? `${o.name} · ${workspace}` : o.name) : null,
    items,
    messages: o.messages ?? [],
    refs: o.refs ?? {},
    system: null,
    rules: null,
    agents: o.agents ?? [],
    commands: o.commands ?? [],
    usage: o.usage ?? { input: 0, output: 0, cacheRead: 0 },
    model: o.model ?? null,
    decisions: 0,
    seen: null,
  };
}

/** Its name, else its first request, with the workspace it was in. */
function titleOf(s: Saved, past: string | null, workspace: string | null): string {
  const first = s.items.find((i) => i.kind === "user");
  const title = past ?? s.name ?? (first?.kind === "user" ? first.text.slice(0, 80) : "Operator");
  return workspace && !title.includes(workspace) ? `${title} · ${workspace}` : title;
}

/** Move the Operator's conversations into the Cockpit's past ones, once (its tables are dropped after). Returns how many moved. */
export function migrateOperator(db: DatabaseSync | null): number {
  if (!db || (!has(db, "operator_conversations") && !has(db, "operator_past"))) return 0;
  db.exec(`CREATE TABLE IF NOT EXISTS cockpit_past (id TEXT PRIMARY KEY, title TEXT NOT NULL, at INTEGER NOT NULL, requests INTEGER NOT NULL, json TEXT NOT NULL)`);
  const names = new Map<string, string>();
  try {
    for (const r of db.prepare("SELECT id, doc FROM workspaces").all() as { id: string; doc: string }[]) names.set(r.id, (JSON.parse(r.doc) as { name?: string }).name ?? "");
  } catch {}
  const rows: { workspace_id: string; json: string; at: number; title: string | null }[] = [
    ...(has(db, "operator_conversations") ? (db.prepare("SELECT workspace_id, json, at, NULL AS title FROM operator_conversations").all() as never[]) : []),
    ...(has(db, "operator_past") ? (db.prepare("SELECT workspace_id, json, at, title FROM operator_past").all() as never[]) : []),
  ];
  const put = db.prepare("INSERT OR REPLACE INTO cockpit_past (id, title, at, requests, json) VALUES (?, ?, ?, ?, ?)");
  let moved = 0;
  db.exec("BEGIN");
  try {
    for (const r of rows) {
      let o: OperatorSaved;
      try {
        o = JSON.parse(r.json) as OperatorSaved;
      } catch {
        continue;
      }
      const workspace = names.get(r.workspace_id) || null;
      const s = fromOperator(o, r.workspace_id, workspace);
      const requests = s.items.filter((i) => i.kind === "user").length;
      if (!requests) continue;
      put.run(s.id, titleOf(s, r.title, workspace), s.items.at(-1)?.at ?? r.at, requests, JSON.stringify(s));
      moved++;
    }
    db.exec("DROP TABLE IF EXISTS operator_conversations; DROP TABLE IF EXISTS operator_past; DROP TABLE IF EXISTS operator_grants");
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    log.warn(`couldn't move the Operator's conversations: ${(e as Error).message}`);
    return 0;
  }
  if (moved) log.info(`moved ${moved} Operator conversation(s) into the Cockpit's past ones`);
  return moved;
}
