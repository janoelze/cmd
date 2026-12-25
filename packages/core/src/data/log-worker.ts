// The log's long reads off the core's thread (log-reads.ts: sizes per type, counts,
// coverage): a worker answers one from its own read-only connection.

import { DatabaseSync } from "node:sqlite";
import { parentPort, workerData } from "node:worker_threads";
import { readLog, type LogRead } from "./log-reads.ts";

const { file, read } = workerData as { file: string; read: LogRead };
const db = new DatabaseSync(file, { readOnly: true, timeout: 5000 });
try {
  parentPort!.postMessage({ answer: readLog(db, file, read) });
} catch (err) {
  parentPort!.postMessage({ error: (err as Error).message });
} finally {
  db.close();
}
