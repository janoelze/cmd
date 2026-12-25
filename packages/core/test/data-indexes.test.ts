// The index added to logs that exist (data/indexes.ts): on an old log and a new one, used
// by the reads it is for, and left for the next launch when it can't be built.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type BootReport } from "@cmd/protocol";
import { endBootReport, startBootReport } from "../src/kernel/boot.ts";
import { DataService } from "../src/data/service.ts";
import { ActivityView } from "../src/data/views/activity.ts";
import { ViewsStore } from "../src/data/views/views.ts";
import { rmTemp } from "./tmp.ts";

let dir: string;
let file: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-indexes-"));
  file = path.join(dir, "events.sqlite");
});
afterEach(() => {
  endBootReport();
  vi.restoreAllMocks();
  rmTemp(dir);
});

const open = () => new DataService({ file, recordedBy: "test", settings: () => DEFAULT_SETTINGS });
const indexed = (d: DataService) => !!d.store.db.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'events_pane'`).get();
/** A log from before the index, with `n` events. */
function oldLog(n = 1, content = 0) {
  const d = open();
  d.store.transaction(() => {
    for (let i = 0; i < n; i++) d.record({ id: `n${i}`, at: i, type: "note", source: "cmd", text: "x".repeat(content), data: { by: "user", agentSession: null } });
  });
  d.store.db.exec(`DROP INDEX events_pane`);
  d.dispose();
}

/** The plans of what a pane's agent asks of the log: its claim, a tool call from before a restart, its replay. */
function plans(d: DataService): string[] {
  const { db } = d.store;
  const prepare = db.prepare.bind(db);
  const asked: string[] = [];
  db.prepare = (sql) => (/pane_id = \?/.test(sql) && !/^\s*(INSERT|UPDATE events SET\s+at)/.test(sql) && asked.push(sql), prepare(sql));
  const view = new ActivityView(d, new ViewsStore(null));
  const hook = (name: string) => view.insert({ at: 1, agent: "claude", name, payload: { hook_event_name: name, tool_name: "Bash", tool_use_id: "t1" } }, "p1", null);
  hook("PostToolUse");
  expect(view.claim("p1", "a1", "claude", 0)).toHaveLength(1);
  view.replay("a1");
  db.prepare = prepare;
  return asked.map((sql) => (prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...[...sql].filter((c) => c === "?").map(() => 1)) as { detail: string }[]).map((r) => r.detail).join("; "));
}

describe("the pane index", () => {
  it("is what a pane's reads use, on a new log and on an old one", () => {
    const fresh = open();
    expect(plans(fresh)).toEqual([1, 2, 3].map(() => expect.stringContaining("events_pane (pane_id=? AND type=?")));
    fresh.dispose();
    rmTemp(dir), fs.mkdirSync(dir);
    oldLog();
    const old = open();
    expect(plans(old)).toEqual([1, 2, 3].map(() => expect.stringContaining("events_pane (pane_id=? AND type=?")));
    expect(fs.readdirSync(dir).filter((f) => f.includes(".bak"))).toEqual([]);
    old.dispose();
  });

  it("is built once, and said in the boot report on a log big enough to wait for", () => {
    oldLog(3000, 3000);
    startBootReport(dir);
    const reports: BootReport[] = [];
    const write = fs.writeFileSync.bind(fs);
    vi.spyOn(fs, "writeFileSync").mockImplementation((f, data, o) => (String(f).includes("boot") && reports.push(JSON.parse(String(data)) as BootReport), write(f, data, o)));
    open().dispose();
    expect(reports.at(-1)!.steps).toEqual([expect.objectContaining({ id: "indexes", label: "Indexing records", ended: true })]);
    reports.length = 0;
    open().dispose();
    expect(reports).toEqual([]);
  });

  it("not built for want of room, the log opens without it and gets it next launch", () => {
    oldLog();
    vi.spyOn(fs, "statfsSync").mockReturnValue({ bavail: 1, bsize: 1 } as fs.StatsFs);
    const full = open();
    expect(indexed(full)).toBe(false);
    expect(full.record({ id: "a", at: 1, type: "note", source: "cmd", data: { by: "user", agentSession: null } })).not.toBeNull();
    full.dispose();
    vi.restoreAllMocks();
    // The disk filling up during the build is the same.
    const exec = DatabaseSync.prototype.exec;
    vi.spyOn(DatabaseSync.prototype, "exec").mockImplementation(function (this: DatabaseSync, sql: string) {
      if (sql.includes("events_pane")) throw new Error("database or disk is full");
      return exec.call(this, sql);
    });
    const filled = open();
    expect(indexed(filled)).toBe(false);
    expect(filled.query({}).map((e) => e.id).sort()).toEqual(["a", "n0"]);
    filled.dispose();
    vi.restoreAllMocks();
    const next = open();
    expect(indexed(next)).toBe(true);
    next.dispose();
  });
});
