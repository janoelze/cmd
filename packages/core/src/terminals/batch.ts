// Merges a terminal's output in the PTY host before it is sent: a program printing a lot gives
// a message every few ms instead of one per read (about 1 KB on macOS), each of which every
// process after this one encodes, parses and handles. The first output after quiet, and the
// first after something was typed, goes at once: an echo waits for nothing.

export const BATCH_MS = 4;
/** Sent without waiting for the time to pass (UTF-16 units). */
export const BATCH_MAX = 64 * 1024;

export class OutputBatch {
  #send: (data: string) => void;
  /** Runs for BATCH_MS after each send; output meanwhile waits for it. */
  #timer: ReturnType<typeof setTimeout> | null = null;
  #waiting: string | null = null;
  #typed = false;

  constructor(send: (data: string) => void) {
    this.#send = send;
  }

  push(data: string): void {
    this.#waiting = this.#waiting === null ? data : this.#waiting + data;
    if (!this.#timer || this.#typed || this.#waiting.length >= BATCH_MAX) this.flush();
  }

  /** Something was typed: the next output is likely its echo. */
  typed(): void {
    this.#typed = true;
  }

  /** Send what waits: before anything that must come after it. */
  flush(): void {
    if (this.#waiting === null) return;
    const data = this.#waiting;
    this.#waiting = null;
    this.#typed = false;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.flush();
    }, BATCH_MS);
    this.#send(data);
  }
}
