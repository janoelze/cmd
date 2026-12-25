// Flow control: when a terminal's PTY stops being read, so its program waits instead of
// filling memory. Two things hold it: output the headless xterm has not parsed yet (local.ts),
// and output a connected core has not taken (clients.ts). Viewers never do.

import type { Pty } from "./pty.ts";

/**
 * Unparsed output (UTF-16 units) that pauses a PTY, and where it goes on. The parser does about
 * 50 MB/s, so what is left to show when Ctrl-C stops a flood is a few ms of work.
 */
export const PARSE_HIGH = 256 * 1024;
export const PARSE_LOW = 64 * 1024;

/**
 * The same for output written to the core and not yet taken by it, per terminal. Wide: a core
 * blocked for seconds must not stop programs that print at an ordinary rate, only a flood.
 */
export const OWNER_HIGH = 8 * 1024 * 1024;
export const OWNER_LOW = 2 * 1024 * 1024;

/** One PTY, paused while anything holds it. */
export class PtyFlow {
  #pty: Pty;
  #held = new Set<string>();

  constructor(pty: Pty) {
    this.#pty = pty;
  }

  hold(why: string): void {
    this.#held.add(why);
    if (this.#held.size === 1) this.#pty.pause?.();
  }

  release(why: string): void {
    if (this.#held.delete(why) && !this.#held.size) this.#pty.resume?.();
  }
}

/** Counts what is outstanding; holds the PTY from `high` until it is down to `low`. */
export class Gauge {
  #flow: PtyFlow;
  #why: string;
  #high: number;
  #low: number;
  #n = 0;
  #holding = false;
  #closed = false;

  constructor(flow: PtyFlow, why: string, high: number, low: number) {
    this.#flow = flow;
    this.#why = why;
    this.#high = high;
    this.#low = low;
  }

  add(n: number): void {
    this.#n += n;
    if (this.#closed || this.#holding || this.#n < this.#high) return;
    this.#holding = true;
    this.#flow.hold(this.#why);
  }

  sub(n: number): void {
    this.#n -= n;
    if (this.#holding && this.#n <= this.#low) this.#release();
  }

  /** What it counts is gone (the core disconnected): let the PTY go. */
  close(): void {
    this.#closed = true;
    if (this.#holding) this.#release();
  }

  #release(): void {
    this.#holding = false;
    this.#flow.release(this.#why);
  }
}
