// What one activation of a plugin registered (window types, settings, commands, rpc
// handlers, listeners), so all of it goes when the plugin is turned off, reloaded,
// removed or fails, whether or not the plugin disposed it itself. Once closed, a
// registration that still arrives (an activate that resolved late) is undone at once.

import { logger } from "@cmd/protocol/node";

export interface Disposable {
  dispose(): void;
}

const log = logger("plugins");

export class Scope {
  #items = new Set<Disposable>();
  #closed = false;
  readonly label: string;

  constructor(label: string) {
    this.label = label;
  }

  get closed(): boolean {
    return this.#closed;
  }

  /** Track `undo`; the Disposable returned undoes it once and stops tracking it. */
  add(undo: (() => void) | Disposable): Disposable {
    const fn = typeof undo === "function" ? undo : () => undo.dispose();
    let done = false;
    const d: Disposable = {
      dispose: () => {
        if (done) return;
        done = true;
        this.#items.delete(d);
        fn();
      },
    };
    if (this.#closed) {
      d.dispose();
      return d;
    }
    this.#items.add(d);
    return d;
  }

  /** Undo everything, newest first; one that throws doesn't keep the rest. */
  dispose(): void {
    this.#closed = true;
    for (const d of [...this.#items].reverse()) {
      try {
        d.dispose();
      } catch (err) {
        log.warn(`${this.label}: couldn't undo a registration`, err);
      }
    }
    this.#items.clear();
  }

  get size(): number {
    return this.#items.size;
  }
}
