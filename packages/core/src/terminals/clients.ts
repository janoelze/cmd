// The PTY host's two kinds of clients (host.ts), as ways out for output. The owner is the
// core: it needs every byte, so what it hasn't taken is kept and past OWNER_HIGH the PTY
// waits (flow.ts). A viewer shows terminals (host-view.ts in @cmd/protocol) and can start over
// from a snapshot, so one that falls behind loses its output and is told; it never holds a
// PTY or anyone else up (the idea of kernel/writer.ts, for terminals of the host).

import type net from "node:net";
import type { HostViewEvent } from "@cmd/protocol";
import { Gauge, OWNER_HIGH, OWNER_LOW, type PtyFlow } from "./flow.ts";

/** A viewer's output waiting for its socket, per terminal; past this it is dropped (UTF-16 units). */
export const VIEW_PENDING = 512 * 1024;
/** A viewer with more than this unread is cut: it asks (snapshots) and never reads. */
const VIEW_BUFFERED = 64 * 1024 * 1024;

export class Owner {
  readonly conn: net.Socket;
  #unsent = new Map<string, Gauge>();

  constructor(conn: net.Socket) {
    this.conn = conn;
  }

  /** `line` carries `units` of the terminal's output. */
  output(id: string, flow: PtyFlow, line: string, units: number): void {
    if (!this.conn.writable) return;
    let g = this.#unsent.get(id);
    if (!g) this.#unsent.set(id, (g = new Gauge(flow, "core", OWNER_HIGH, OWNER_LOW)));
    g.add(units);
    this.conn.write(line, () => g.sub(units));
  }

  /** The terminal exited; its id may come back as another. */
  forget(id: string): void {
    this.#unsent.delete(id);
  }

  /** Disconnected or replaced: terminals don't wait for it any more. */
  release(): void {
    for (const g of this.#unsent.values()) g.close();
    this.#unsent.clear();
  }
}

export class Viewer {
  #conn: net.Socket;
  #follows = new Set<string>();
  /** Its socket is full; output waits here, merged per terminal, with the seq of its end. */
  #blocked = false;
  #pending = new Map<string, { d: string; s: number }>();
  /** Told to resync, snapshot not asked for yet: output would only be thrown away. */
  #stale = new Set<string>();

  constructor(conn: net.Socket) {
    this.#conn = conn;
    conn.on("drain", () => {
      this.#blocked = false;
      for (const id of [...this.#pending.keys()]) this.#flush(id);
    });
  }

  follow(ids: string[]): void {
    this.#follows = new Set(ids);
    for (const id of [...this.#pending.keys(), ...this.#stale]) if (!this.#follows.has(id)) this.#forget(id);
  }

  follows(id: string): boolean {
    return this.#follows.has(id);
  }

  /** Output of a followed terminal, `s` its end; `line` is the event ready to send. */
  output(id: string, d: string, s: number, line: string): void {
    if (this.#stale.has(id)) return;
    if (!this.#blocked) return this.send(line);
    const data = (this.#pending.get(id)?.d ?? "") + d;
    if (data.length <= VIEW_PENDING) return void this.#pending.set(id, { d: data, s });
    this.#pending.delete(id);
    this.#stale.add(id);
    this.event({ ev: "resync", t: id });
  }

  /** It asked for a snapshot: output from here on is what comes after it. */
  resynced(id: string): void {
    this.#stale.delete(id);
  }

  /** A followed terminal ended, after its last output, or started. */
  lifecycle(e: Extract<HostViewEvent, { ev: "exit" | "spawn" }>): void {
    this.#flush(e.t);
    this.#forget(e.t);
    this.event(e);
  }

  event(e: HostViewEvent): void {
    this.send(eventLine(e));
  }

  send(line: string): void {
    if (!this.#conn.writable) return;
    if (!this.#conn.write(line)) this.#blocked = true;
    if (this.#conn.writableLength > VIEW_BUFFERED) this.#conn.destroy();
  }

  #flush(id: string): void {
    const p = this.#pending.get(id);
    if (!p) return;
    this.#pending.delete(id);
    this.event({ ev: "data", t: id, ...p });
  }

  #forget(id: string): void {
    this.#pending.delete(id);
    this.#stale.delete(id);
  }
}

export const eventLine = (e: HostViewEvent | { ev: "replaced" }) => JSON.stringify(e) + "\n";
