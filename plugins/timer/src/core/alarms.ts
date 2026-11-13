// Rings Timer windows from the core half, so a timer ends on time whether or not its workspace
// is on screen or the app is open: one setTimeout per running timer, set again whenever its
// window changes. Node's timers run on a clock that stops while the Mac sleeps, so while any
// timer runs a check every CHECK_MS compares the wall clock with each end and rings what's due
// (a wake, a clock change). Plain timers: nothing here needs cmd but `ring` (main.ts).

import type { TimerState } from "../timer.ts";

/** setTimeout's limit; a longer wait is set again when it fires. */
const MAX_WAIT = 2 ** 31 - 1;
/** How often running timers are checked against the wall clock. */
export const CHECK_MS = 15_000;

type Handle = ReturnType<typeof setTimeout>;
/** Timers that don't keep the core's process alive. */
const unref = <T>(t: T): T => ((t as { unref?: () => void }).unref?.(), t);

/** `ring(id, state, body)`: a timer ended; `body` says "Time's up", or when it ended if that was a while ago. */
export class TimerAlarms {
  #ring: (id: string, state: TimerState, body: string) => void;
  #known = new Map<string, TimerState>();
  /** The end each timer last rang for: its window may change again before the ring reaches it. */
  #rung = new Map<string, number>();
  #timers = new Map<string, { endsAt: number; timer: Handle }>();
  /** Runs only while a timer does. */
  #check: ReturnType<typeof setInterval> | null = null;

  constructor(ring: (id: string, state: TimerState, body: string) => void) {
    this.#ring = ring;
  }

  /** A Timer window as it is now (opened, changed, or found at start). */
  sync(id: string, s: TimerState): void {
    this.#known.set(id, s);
    const endsAt = s.endsAt;
    const cur = this.#timers.get(id);
    if (cur?.endsAt === endsAt) return;
    this.#clear(id);
    if (typeof endsAt !== "number" || this.#rung.get(id) === endsAt) return;
    const timer = unref(setTimeout(() => this.#fire(id, endsAt), Math.min(MAX_WAIT, Math.max(0, endsAt - Date.now()))));
    this.#timers.set(id, { endsAt, timer });
    this.#check ??= unref(
      setInterval(() => {
        for (const [tid, t] of [...this.#timers]) if (Date.now() >= t.endsAt) this.#fire(tid, t.endsAt);
      }, CHECK_MS),
    );
  }

  /** Its window closed. */
  remove(id: string): void {
    this.#known.delete(id);
    this.#rung.delete(id);
    this.#clear(id);
  }

  #fire(id: string, endsAt: number): void {
    this.#clear(id);
    const s = this.#known.get(id);
    if (!s || s.endsAt !== endsAt) return;
    if (endsAt > Date.now() + 1000) return this.sync(id, s); // waited MAX_WAIT; more to go
    // A timer that ended long ago (the Mac slept, cmd wasn't running) still rings once.
    const late = Date.now() - endsAt > 60_000;
    this.#rung.set(id, endsAt);
    this.#ring(id, s, late ? `Ended at ${new Date(endsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Time's up");
  }

  #clear(id: string): void {
    const cur = this.#timers.get(id);
    if (cur) clearTimeout(cur.timer);
    this.#timers.delete(id);
    if (!this.#timers.size && this.#check) clearInterval(this.#check), (this.#check = null);
  }

  close(): void {
    for (const id of [...this.#timers.keys()]) this.#clear(id);
    this.#known.clear();
    this.#rung.clear();
  }
}
