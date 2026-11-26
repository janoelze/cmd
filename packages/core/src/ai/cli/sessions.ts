// Which CLI session carries which of cmd's conversations (docs/65, "History"): a feature names
// its conversation (AgentRun.session) and the CLI backend keeps the CLI's own session id for it,
// so the next run resumes it (--resume) and sends only the newest message. Kept in a small file
// in the state dir so a conversation survives a core restart; entries unused for 30 days go.

import fs from "node:fs";
import path from "node:path";
import { logger } from "@cmd/protocol/node";

const log = logger("ai");
const KEEP_MS = 30 * 24 * 3600_000;

export interface CliSession {
  /** The CLI's session id (a uuid cmd chose with --session-id). */
  id: string;
  /** Which CLI it belongs to ("claude-code"). */
  provider: string;
  /** The CLI ran it to the end at least once: it can be resumed. */
  started: boolean;
  at: number;
}

export class CliSessions {
  #file: string | null;
  #map: Record<string, CliSession>;

  /** `file`: where they're kept; null: in memory (tests). */
  constructor(file: string | null) {
    this.#file = file;
    this.#map = this.#read();
  }

  get(session: string, provider: string): CliSession | null {
    const s = this.#map[session];
    return s && s.provider === provider ? s : null;
  }

  set(session: string, s: CliSession): void {
    this.#map[session] = s;
    this.#write();
  }

  delete(session: string): void {
    if (!(session in this.#map)) return;
    delete this.#map[session];
    this.#write();
  }

  #read(): Record<string, CliSession> {
    if (!this.#file) return {};
    try {
      const v = JSON.parse(fs.readFileSync(this.#file, "utf8")) as Record<string, CliSession>;
      const now = Date.now();
      return Object.fromEntries(Object.entries(v).filter(([, s]) => typeof s?.id === "string" && typeof s.provider === "string" && now - (s.at ?? 0) < KEEP_MS));
    } catch {
      return {};
    }
  }

  #write(): void {
    if (!this.#file) return;
    try {
      fs.mkdirSync(path.dirname(this.#file), { recursive: true });
      const tmp = `${this.#file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.#map) + "\n", { mode: 0o600 });
      fs.renameSync(tmp, this.#file);
    } catch (e) {
      log.warn(`could not save the CLI sessions: ${(e as Error).message}`);
    }
  }
}
