// Indexes added to the log after its schema was settled (docs/68), built in place on a
// log that lacks them: an index changes no row and any cmd can open the file, so it is
// no migration and needs no copy of the log aside. Runs as the data service opens the
// log, before the core listens, shown in the boot report: 3 s on a 4.6 GB log, once.

import path from "node:path";
import { logger } from "@cmd/protocol/node";
import { inBootStep } from "../kernel/boot.ts";
import { freeBytes, gb } from "../lib/disk.ts";
import { liveBytes } from "./migrations.ts";
import type { DataStore } from "./store.ts";

const log = logger("data");

/**
 * What happened in a pane, by type and time: an agent claiming its pane's events
 * (240 ms without it on a log with 25 days of hooks), and a pane's activity for a
 * replay (390 ms, per agent of a turns rebuild).
 */
const INDEXES = { events_pane: `CREATE INDEX IF NOT EXISTS events_pane ON events(pane_id, type, at) WHERE pane_id IS NOT NULL` };
/** Free space a build asks for, as a share of the log: the index is a sixtieth of it, sorted in a temporary file and written through the WAL. */
const ROOM = 0.05;
/** A smaller log is indexed in a blink: nothing to report. */
const REPORT_BYTES = 4 * 1024 * 1024;

/** Builds the indexes `store`'s log lacks. One that can't be built (the disk is full) is left for the next launch: everything works without, slower. */
export function addIndexes(store: DataStore): void {
  const { db, file } = store;
  for (const [name, sql] of Object.entries(INDEXES)) {
    if (db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = ?`).get(name)) continue;
    const t0 = Date.now();
    const bytes = liveBytes(db);
    try {
      const need = Math.ceil(bytes * ROOM);
      if (file !== ":memory:" && freeBytes(path.dirname(file)) < need) throw new Error(`it needs about ${gb(need)} free`);
      if (bytes < REPORT_BYTES) db.exec(sql);
      else {
        inBootStep("indexes", "Indexing records", () => db.exec(sql));
        log.info(`event log: ${name} built`, { ms: Date.now() - t0 });
      }
    } catch (err) {
      log.warn(`event log: ${name} not built (${(err as Error).message}); trying again next launch`);
    }
  }
}
