// Which terminals draw with WebGL (terminals.ts): a pool of contexts (browsers keep ~16
// a page) for those most recently shown, the rest with xterm's DOM renderer. A terminal
// gets its context a frame after it's shown, one a frame (see queue). The addon loads
// only when the webgl renderer is used, so it stays out of the startup bundle.

import type { Terminal } from "@xterm/xterm";
import type { WebglAddon } from "@xterm/addon-webgl";
import type { PaneId, Settings } from "@cmd/protocol";

/** What the pool needs of a terminal. */
export interface GlHost {
  paneId: PaneId;
  term: Terminal;
  el: HTMLElement;
  webgl: WebglAddon | null;
  lastUsed: number;
}

interface PoolOptions {
  hosts: () => Iterable<GlHost>;
  settings: () => Settings;
  /** Its renderer is settled or changed: WebGL's cells are whole device pixels, often narrower than the DOM renderer's. */
  fit: (h: GlHost) => void;
}

let Webgl: typeof WebglAddon | null = null;
/** Terminals shown within this many ms of each other came in one commit: they don't take each other's context. */
const TOGETHER_MS = 100;
/** Terminals wait for their context this long after the last one got its own; then they are fitted without. */
const WAIT_MS = 500;
let webglLoading: Promise<void> | null = null;

export class WebglPool {
  /** Terminals waiting for their context (queue). */
  #queue = new Set<GlHost>();
  #raf = 0;
  /** Of them, those not fitted yet (see waits). */
  #unfitted = new Set<GlHost>();
  #bound: ReturnType<typeof setTimeout> | null = null;
  #o: PoolOptions;

  constructor(o: PoolOptions) {
    this.#o = o;
  }

  #alive(h: GlHost): boolean {
    return [...this.#o.hosts()].includes(h);
  }

  /**
   * WebGL for a terminal just shown, from the next frame on, one a frame (the focused one
   * first), drawn by the DOM renderer meanwhile. Making a context waits for the GPU process
   * (its shaders' compile, the canvas's framebuffer): ~5 ms when it's idle, 30-90 ms while
   * other terminals stream output; showing a workspace attaches all its terminals in one
   * commit, inside the switch's view transition.
   */
  queue(h: GlHost): void {
    if (h.webgl || !this.#wanted()) return;
    this.#queue.add(h);
    this.#unfitted.add(h);
    this.#wait();
    this.#raf ||= requestAnimationFrame(this.#next);
  }

  /**
   * It is about to get its context: don't fit it to the DOM renderer's cells first. Each
   * change of columns makes its program redraw, and one shown again has the right size already.
   */
  waits(h: GlHost): boolean {
    return this.#unfitted.has(h);
  }

  #wanted(): boolean {
    return this.#o.settings()["terminal.webglPool"] > 0 && this.#o.settings()["terminal.renderer"] === "webgl";
  }

  #wait(): void {
    if (this.#bound) clearTimeout(this.#bound);
    this.#bound = setTimeout(() => {
      this.#bound = null;
      for (const h of [...this.#unfitted]) this.#settled(h);
    }, WAIT_MS);
  }

  #settled(h: GlHost): void {
    this.#unfitted.delete(h);
    if (this.#alive(h)) this.#o.fit(h);
  }

  #next = (): void => {
    this.#raf = 0;
    for (const h of [...this.#queue]) if (!h.el.isConnected || !this.#alive(h)) this.#queue.delete(h), this.#unfitted.delete(h);
    while (this.#queue.size) {
      const next = [...this.#queue].find((h) => h.el.contains(document.activeElement)) ?? [...this.#queue][0]!;
      this.#queue.delete(next);
      this.ensure(next);
      if (next.webgl) break; // one context a frame; one that gets none costs nothing
    }
    if (this.#unfitted.size) this.#wait();
    if (this.#queue.size) this.#raf = requestAnimationFrame(this.#next);
  };

  /** Draw this terminal with WebGL; with the pool full, in place of the least recently used one (`evict`), else not. */
  ensure(h: GlHost, evict = true): void {
    const pool = this.#o.settings()["terminal.webglPool"];
    if (h.webgl || !this.#wanted()) return this.#unfitted.has(h) ? this.#settled(h) : undefined;
    if (!Webgl) {
      webglLoading ??= import("@xterm/addon-webgl").then((m) => void (Webgl = m.WebglAddon));
      // Once loaded, upgrade this terminal unless it was disposed meanwhile; those just shown one a frame again.
      void webglLoading.then(() => this.#alive(h) && (evict ? this.queue(h) : this.ensure(h, false)));
      return;
    }
    const live = [...this.#o.hosts()].filter((x) => x.webgl);
    if (live.length >= pool) {
      // The least recently used terminal goes back to the DOM renderer; not one shown together
      // with this one: with more in view than contexts, they'd swap them at every showing.
      const oldest = live.sort((a, b) => a.lastUsed - b.lastUsed)[0]!;
      if (!evict || (oldest.el.isConnected && Math.abs(h.lastUsed - oldest.lastUsed) < TOGETHER_MS)) return this.#unfitted.has(h) ? this.#settled(h) : undefined;
      this.evict(oldest);
    }
    try {
      const addon = new Webgl();
      addon.onContextLoss(() => h.webgl === addon && this.evict(h));
      h.term.loadAddon(addon);
      h.webgl = addon;
    } catch {
      h.webgl = null;
    }
    this.#settled(h);
  }

  /** Another needs its context, or it was lost: the DOM renderer's cells from here on (out of sight, it isn't fitted). */
  evict(h: GlHost): void {
    this.drop(h);
    this.#o.fit(h);
  }

  /** Back to the DOM renderer, releasing the GL context: the addon's dispose removes its canvas
   *  but the context lives on until GC, and Chromium counts it towards its limit. */
  drop(h: GlHost): void {
    const addon = h.webgl;
    if (!addon) return;
    h.webgl = null;
    const canvases = [...h.el.querySelectorAll("canvas")];
    addon.dispose();
    for (const c of canvases) {
      if (c.isConnected) continue; // another addon's (images)
      try {
        c.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
      } catch {}
    }
  }
}
