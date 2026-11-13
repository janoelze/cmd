// Linked plugins' folders, watched (the plugin host's dev loop): a plugin you develop reloads
// a moment after its files stop changing. Not node_modules or .git.

import fs from "node:fs";
import { logger } from "@cmd/protocol/node";

const log = logger("plugins");

/** Linked plugins reload this long after their files stop changing. */
const RELOAD_DEBOUNCE_MS = 300;

export class LinkedWatcher {
  #watchers = new Map<string, { close(): void }>();

  /** Call `changed` when files in `dir` change (debounced); once per plugin id. */
  watch(id: string, dir: string, changed: () => void): void {
    if (this.#watchers.has(id)) return;
    let timer: NodeJS.Timeout | undefined;
    try {
      const w = fs.watch(dir, { recursive: true, persistent: false }, (_e, name) => {
        if (name && /(^|\/)(node_modules|\.git)(\/|$)/.test(String(name))) return;
        clearTimeout(timer);
        timer = setTimeout(changed, RELOAD_DEBOUNCE_MS);
      });
      w.on("error", (err) => (log.warn(`${id}: stopped watching its folder`, err), this.unwatch(id)));
      this.#watchers.set(id, { close: () => (clearTimeout(timer), w.close()) });
    } catch (err) {
      log.warn(`${id}: can't watch its folder, reload it with cmd plugin reload`, err);
    }
  }

  unwatch(id: string): void {
    this.#watchers.get(id)?.close();
    this.#watchers.delete(id);
  }

  close(): void {
    for (const id of [...this.#watchers.keys()]) this.unwatch(id);
  }
}
