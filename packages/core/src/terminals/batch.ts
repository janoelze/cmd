// Merges a terminal's output in the PTY host before it is sent: a program printing a lot gives
// a message every few ms instead of one per read (about 1 KB on macOS), each of which every
// process after this one encodes, parses and handles. The first output after quiet, and the
// first after something was typed, goes at once: an echo waits for nothing. Unless it fills a
// read and nothing was typed: that is the start of more (an agent's redraw), and sent ahead of
// the rest it makes a terminal draw each frame twice.

export const BATCH_MS = 4;
/** Sent without waiting for the time to pass (UTF-16 units). */
export const BATCH_MAX = 64 * 1024;
/** Output of this many bytes fills a read (1024 on macOS, less the start of a character cut off at its end). */
export const FULL_READ = 1021;

export class OutputBatch {
  #send: (data: string) => void;
  /** Runs for BATCH_MS after each send, or a full read; output meanwhile waits for it. */
  #timer: ReturnType<typeof setTimeout> | null = null;
  #waiting: string | null = null;
  #typed = false;

  constructor(send: (data: string) => void) {
    this.#send = send;
  }

  push(data: string): void {
    this.#waiting = this.#waiting === null ? data : this.#waiting + data;
    if (this.#typed || this.#waiting.length >= BATCH_MAX) return this.flush();
    if (this.#timer) return;
    if (Buffer.byteLength(data) >= FULL_READ) this.#wait();
    else this.flush();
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
    this.#wait();
    this.#send(data);
  }

  #wait(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.flush();
    }, BATCH_MS);
  }
}
