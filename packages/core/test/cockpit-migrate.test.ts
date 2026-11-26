// The Operator's conversations move into the Cockpit's past ones once (cockpit/migrate.ts),
// named with their workspace, their steps in it; its tables go after.
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { migrateOperator } from "../src/cockpit/migrate.ts";
import { CockpitStore } from "../src/cockpit/store.ts";

const conv = (name: string | null, text: string) =>
  JSON.stringify({
    name,
    items: [
      { kind: "user", id: "u1", at: 10, text },
      { kind: "tool", id: "t1", at: 11, tool: "run", why: "Running the tests", acts: true, target: "p1", state: "done", input: {} },
      { kind: "text", id: "x1", at: 12, text: "They pass." },
    ],
    messages: [{ role: "user", content: text }],
    refs: { w1: "p1" },
    system: "the Operator's own",
    usage: { input: 5, output: 6, cacheRead: 0 },
    model: "m",
  });

describe("migrateOperator", () => {
  it("moves current and past conversations once, then drops the Operator's tables", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE workspaces (id TEXT PRIMARY KEY, root TEXT NOT NULL UNIQUE, doc TEXT NOT NULL)`);
    db.prepare("INSERT INTO workspaces VALUES (?, ?, ?)").run("ws1", "/src/tours", JSON.stringify({ name: "cmd-tours" }));
    db.exec(`CREATE TABLE operator_conversations (workspace_id TEXT PRIMARY KEY, json TEXT NOT NULL, at INTEGER NOT NULL)`);
    db.exec(`CREATE TABLE operator_past (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, title TEXT NOT NULL, at INTEGER NOT NULL, requests INTEGER NOT NULL, json TEXT NOT NULL)`);
    db.prepare("INSERT INTO operator_conversations VALUES (?, ?, ?)").run("ws1", conv("Parser tests", "run the tests"), 12);
    db.prepare("INSERT INTO operator_past VALUES (?, ?, ?, ?, ?, ?)").run("old", "ws1", "Dev server", 5, 1, conv(null, "start the dev server"));
    db.prepare("INSERT INTO operator_conversations VALUES (?, ?, ?)").run("ws2", JSON.stringify({ items: [] }), 1);

    expect(migrateOperator(db)).toBe(2);
    const store = new CockpitStore(db);
    const past = store.history();
    expect(past.map((p) => p.title).sort()).toEqual(["Dev server · cmd-tours", "Parser tests · cmd-tours"]);
    const saved = store.take(past.find((p) => p.title.startsWith("Parser"))!.id)!;
    expect(saved.name).toBe("Parser tests · cmd-tours");
    expect(saved.system).toBeNull();
    expect(saved.items[1]).toMatchObject({ kind: "tool", workspaceId: "ws1", workspace: "cmd-tours" });
    expect(saved.messages).toHaveLength(1);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'operator_%'").all()).toEqual([]);
    expect(migrateOperator(db)).toBe(0);
  });
});
