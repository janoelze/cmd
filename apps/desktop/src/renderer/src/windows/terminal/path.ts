// Which way each terminal's keys, output and snapshots go: straight to the PTY host
// (preload/host.ts), so they don't wait for the core's thread, or through the core, when the
// host can't be reached (terminals inside the core, a host from before viewers, a dropped
// connection). Everything else about a terminal (size, reset, kill) is always the core's.
//
// Going from one way to the other, a terminal starts over from a snapshot of the new one, and
// its OutputGate joins that with the output after it. Each way counts output by itself, so a
// gate never sees both. A key takes one way, once.

import type { PaneId } from "@cmd/protocol";
import { TERMINAL_REPORTS } from "@cmd/protocol";
import { OutputGate } from "@cmd/protocol/replay";
import type { HostEvent } from "../../../../preload/host.ts";

interface Snapshot {
  data: string;
  cols: number;
  rows: number;
  seq?: number;
}

export interface PathDeps {
  core: {
    write(id: PaneId, data: string): Promise<unknown>;
    snapshot(id: PaneId): Promise<Snapshot>;
    /** Someone types at this Mac, when the key itself didn't go through the core. */
    typed(id: PaneId): Promise<unknown>;
    /** Whether the core sends this window output (it does on a new connection). */
    output(on: boolean): Promise<unknown>;
  };
  host: {
    ready(): Promise<boolean>;
    onStatus(fn: (up: boolean) => void): void;
    onEvent(fn: (e: HostEvent) => void): void;
    follow(ids: PaneId[]): void;
    write(id: PaneId, data: string): boolean;
    snapshot(id: PaneId): Promise<Snapshot>;
  };
  /** The xterm instances (terminals.ts). */
  screen(): {
    reset(id: PaneId): void;
    replay(id: PaneId, data: string, size: { cols: number; rows: number }): void;
    write(id: PaneId, data: string): void;
    hold(id: PaneId): void;
    release(id: PaneId): void;
  };
}

/** The core hears of typing at most this often per terminal. */
export const TYPED_MS = 1000;
/** How long terminals wait at a connect for the direct way before they start through the core. */
const READY_MS = 500;

interface Term {
  id: PaneId;
  /** Output waits here for a snapshot; null: straight through. */
  gate: OutputGate | null;
  /** The snapshot being asked for; `again`: it is stale already, ask once more. */
  asking: { again: boolean } | null;
  /** The host has it (it said so): keys may go there. */
  running: boolean;
  /** Something was written to it. */
  used: boolean;
  /** Keys on their way through the core: later ones follow them, or they'd overtake. */
  sending: number;
  typedAt: number;
  telling: boolean;
  /** Views wait for its first content (screen.hold). */
  held: (() => void) | null;
}

export class TerminalPath {
  #d: PathDeps;
  #terms = new Map<PaneId, Term>();
  /** The direct way is there; then no terminal takes anything but keys (see type) through the core. */
  #up = false;
  #coreUp = false;
  #sync = 0;

  constructor(d: PathDeps) {
    this.#d = d;
    d.host.onStatus((up) => this.#switch(up));
    d.host.onEvent((e) => this.#hostEvent(e));
  }

  /** Whether terminals go straight to the PTY host. */
  get direct(): boolean {
    return this.#up;
  }

  /**
   * The core is (again) connected and has these terminals, the ones to fill first first. One
   * whose direct way held meanwhile isn't touched. Resolves once the others show their content.
   */
  async sync(ids: PaneId[]): Promise<void> {
    const me = ++this.#sync;
    this.#coreUp = true;
    const now = new Set(ids);
    for (const id of [...this.#terms.keys()]) if (!now.has(id)) this.#forget(id);
    const shown: Promise<void>[] = [];
    for (const id of ids) {
      const t = this.#terms.get(id) ?? this.#make(id);
      if (this.#up && t.running) continue;
      t.gate = new OutputGate("drop");
      t.asking = null;
      if (!t.held) shown.push(this.#hold(t));
    }
    if (this.#up) {
      this.#tell(false);
      this.#follow();
    } else {
      await Promise.race([this.#d.host.ready(), new Promise((r) => setTimeout(r, READY_MS))]);
      if (me !== this.#sync) return;
      if (!this.#up) for (const t of this.#terms.values()) void this.#start(t);
    }
    await Promise.all(shown);
  }

  coreDown(): void {
    this.#coreUp = false;
  }

  /** A terminal the core tells of; known ones stay as they are. */
  add(id: PaneId): void {
    if (this.#terms.has(id)) return;
    const t = this.#make(id);
    if (!this.#up) return; // its output follows from the start
    t.gate = new OutputGate("drop");
    this.#follow();
  }

  remove(id: PaneId): void {
    if (!this.#terms.has(id)) return;
    this.#forget(id);
    if (this.#up) this.#follow();
  }

  /** The person's keys, and what the terminal answers a program. */
  type(id: PaneId, data: string): void {
    const t = this.#terms.get(id);
    if (t && this.#up && t.running && !t.sending && this.#d.host.write(id, data)) return this.#typed(t, data);
    if (t) t.sending++;
    const done = () => void (t && t.sending--);
    // A terminal that ended meanwhile (xterm still answers) is "no such pane": not worth a crash report.
    this.#d.core.write(id, data).then(done, done);
  }

  coreOutput(id: PaneId, data: string, seq?: number): void {
    if (!this.#up) this.#output(id, data, seq);
  }

  /** The core dropped output this window hadn't taken. */
  coreResync(id: PaneId): void {
    const t = this.#terms.get(id);
    if (t && !this.#up) void this.#start(t);
  }

  #make(id: PaneId): Term {
    const t: Term = { id, gate: null, asking: null, running: false, used: false, sending: 0, typedAt: -Infinity, telling: false, held: null };
    this.#terms.set(id, t);
    return t;
  }

  #hold(t: Term): Promise<void> {
    this.#d.screen().hold(t.id);
    return new Promise((r) => (t.held = r));
  }

  #show(t: Term): void {
    if (!t.held) return;
    this.#d.screen().release(t.id);
    t.held();
    t.held = null;
  }

  #forget(id: PaneId): void {
    const t = this.#terms.get(id)!;
    this.#terms.delete(id);
    t.asking = null;
    this.#show(t);
  }

  #follow(): void {
    this.#d.host.follow([...this.#terms.keys()]);
  }

  #tell(output: boolean): void {
    if (this.#coreUp) this.#d.core.output(output).catch(() => {});
  }

  #typed(t: Term, data: string): void {
    const now = performance.now();
    if (t.telling || now - t.typedAt < TYPED_MS || TERMINAL_REPORTS.test(data)) return;
    t.typedAt = now;
    t.telling = true;
    const done = () => void (t.telling = false);
    this.#d.core.typed(t.id).then(done, done);
  }

  #switch(up: boolean): void {
    if (up === this.#up) return;
    this.#up = up;
    // Output on again before the snapshots are asked for, so none is missed after them.
    this.#tell(!up);
    for (const t of this.#terms.values()) {
      t.running = false;
      t.gate = new OutputGate("drop");
      t.asking = null;
    }
    if (up) this.#follow(); // `followed` starts them
    else if (this.#coreUp) for (const t of this.#terms.values()) void this.#start(t);
  }

  #hostEvent(e: HostEvent): void {
    if (!this.#up) return;
    if (e.ev === "bye") return; // the connection closes next
    if (e.ev === "followed") {
      const running = new Map(e.running.map((r) => [r.id, r.blank]));
      for (const t of this.#terms.values()) {
        const blank = running.get(t.id);
        if (blank === undefined) this.#show(t); // not started yet: `spawn` comes
        else if (!t.running) this.#begin(t, blank);
      }
      return;
    }
    if (e.ev === "data") return this.#output(e.t, e.d, e.s);
    const t = this.#terms.get(e.t);
    if (!t) return;
    if (e.ev === "spawn") this.#begin(t, e.blank);
    else if (e.ev === "resync") void this.#start(t);
    else t.running = false;
  }

  /** The host has this terminal, and we hear everything it prints from here on. */
  #begin(t: Term, blank: boolean): void {
    t.running = true;
    t.asking = null;
    if (!blank) return void this.#start(t);
    if (t.used) this.#d.screen().reset(t.id);
    t.gate = null;
    this.#show(t);
  }

  #output(id: PaneId, data: string, seq?: number): void {
    const t = this.#terms.get(id);
    if (!t) return;
    const rest = t.gate ? t.gate.output(data, seq) : data;
    if (t.gate?.done) t.gate = null;
    if (rest) this.#write(t, rest);
  }

  #write(t: Term, data: string): void {
    t.used = true;
    this.#d.screen().write(t.id, data);
  }

  /** Show a terminal from a snapshot; output waits at its gate until then, and goes after it, each byte once. */
  async #start(t: Term): Promise<void> {
    if (t.gate) t.gate.wait();
    else t.gate = new OutputGate("drop");
    if (t.asking) return void (t.asking.again = true);
    const me = (t.asking = { again: false });
    const snap = await (this.#up ? this.#d.host : this.#d.core).snapshot(t.id).catch(() => null); // null: it is gone
    if (t.asking !== me) return; // the other way's, or an ended terminal's: whoever took over starts it
    t.asking = null;
    if (me.again) return this.#start(t);
    const gate: OutputGate | null = t.gate;
    if (snap) {
      t.used = true;
      this.#d.screen().reset(t.id);
      this.#d.screen().replay(t.id, snap.data, { cols: snap.cols, rows: snap.rows });
      const rest = gate?.snapshot(snap.seq);
      if (rest) this.#write(t, rest);
    }
    // Failed, or nothing left to skip: output goes straight through.
    if (gate && (gate.done || gate.waiting)) t.gate = null;
    this.#show(t);
  }
}
