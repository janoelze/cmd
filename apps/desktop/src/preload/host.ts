// The page's own line to the PTY host (host-view.ts in @cmd/protocol), so its terminals don't
// wait for the core: asks the core where the host is (pane.host), connects, says `view`, and
// tries again when that fails or drops. Which path a terminal takes is the renderer's
// (windows/terminal/path.ts). No Electron here: tests run it against a real host.

import net from "node:net";
import { HOST_PROTOCOL, SNAPSHOT_SCROLLBACK, lineSplitter, type HostFollowed, type HostViewEvent, type HostViewHello, type HostViewMethods, type PaneHost } from "@cmd/protocol";

export type HostEvent = HostViewEvent | HostFollowed;
type Snapshot = HostViewMethods["snapshot"]["result"];

const RETRY_MS = 250;
const RETRY_MAX = 30_000;
/** A connection that lasted this long was a good one: the next drop is retried quickly again. */
const STABLE_MS = 10_000;
/** A host that doesn't answer `view` in this time isn't used (it may later). */
const VIEW_MS = 5000;

interface Link {
  sock: net.Socket;
  instance: string;
  since: number;
  pending: Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>;
}

export class HostLink {
  /** Asks the core; null: there is none to ask now, or it has no viewers' host. */
  #find: () => Promise<PaneHost | null> | null;
  #link: Link | null = null;
  #trying: Promise<void> | null = null;
  #again = false;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #delay = RETRY_MS;
  #nextId = 1;
  #status = new Set<(up: boolean) => void>();
  #events = new Set<(e: HostEvent) => void>();

  constructor(find: () => Promise<PaneHost | null> | null) {
    this.#find = find;
  }

  up(): boolean {
    return !!this.#link;
  }

  /** Whether it is up, once the attempt under way (if any) has ended. */
  async ready(): Promise<boolean> {
    while (this.#trying) await this.#trying;
    return this.up();
  }

  /** The first listener starts it: a page without terminals never connects. */
  onStatus(fn: (up: boolean) => void): void {
    this.#status.add(fn);
    if (this.#link) fn(true);
    else void this.#try();
  }

  onEvent(fn: (e: HostEvent) => void): void {
    this.#events.add(fn);
  }

  /** A core answers (again): it may use another host than the one connected, or have one now. */
  coreConnected(): void {
    if (!this.#status.size) return;
    this.#delay = RETRY_MS;
    void this.#try();
  }

  /** Get these terminals' events, instead of those before; `followed` answers, in order with them. */
  follow(ids: string[]): void {
    this.#ask("follow", { ids }).then(
      () => {},
      () => {}, // the connection dropped: the status says so
    );
  }

  /** False when it isn't connected: the key must go another way. Never sent again. */
  write(id: string, data: string): boolean {
    if (!this.#link?.sock.writable) return false;
    this.#link.sock.write(JSON.stringify({ m: "write", p: { id, data } }) + "\n");
    return true;
  }

  snapshot(id: string): Promise<Snapshot> {
    return this.#ask("snapshot", { id, scrollback: SNAPSHOT_SCROLLBACK }) as Promise<Snapshot>;
  }

  close(): void {
    this.#status.clear();
    if (this.#timer) clearTimeout(this.#timer);
    this.#link?.sock.destroy();
  }

  #ask(m: string, p: object): Promise<unknown> {
    const link = this.#link;
    if (!link) return Promise.reject(new Error("the PTY host isn't connected"));
    return ask(link, this.#nextId++, m, p);
  }

  #try(): Promise<void> {
    if (this.#trying) this.#again = true;
    else {
      if (this.#timer) clearTimeout(this.#timer);
      this.#timer = null;
      this.#trying = this.#attempt().finally(() => {
        this.#trying = null;
        const again = this.#again;
        this.#again = false;
        if (again) void this.#try();
        else if (!this.#link) this.#later();
      });
    }
    return this.#trying;
  }

  #later(): void {
    if (this.#timer || !this.#status.size) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      void this.#try();
    }, this.#delay);
    this.#delay = Math.min(RETRY_MAX, this.#delay * 2);
  }

  async #attempt(): Promise<void> {
    const asked = this.#find();
    if (!asked) return;
    let at: PaneHost | null;
    try {
      at = await asked;
    } catch {
      return; // the core went away meanwhile: coreConnected() comes
    }
    if (this.#link) {
      if (at?.instance === this.#link.instance) return;
      this.#link.sock.destroy(); // the core's terminals are elsewhere now
      this.#down(this.#link);
    }
    if (at) await this.#connect(at).catch(() => {});
  }

  #connect(at: PaneHost): Promise<void> {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection(at.socket);
      sock.setEncoding("utf8");
      const link: Link = { sock, instance: at.instance, since: Date.now(), pending: new Map() };
      const timer = setTimeout(() => sock.destroy(), VIEW_MS);
      sock.on("error", () => {}); // close follows
      sock.on("close", () => {
        clearTimeout(timer);
        for (const p of link.pending.values()) p.reject(new Error("the PTY host connection closed"));
        link.pending.clear();
        this.#down(link);
        reject(new Error("the PTY host closed the connection"));
      });
      sock.on("data", lineSplitter((line) => this.#receive(link, line)));
      sock.once("connect", () => {
        ask(link, 0, "view", { protocol: HOST_PROTOCOL }).then(
          (r) => {
            if ((r as HostViewHello).instance !== at.instance) return void sock.destroy(); // another host has the socket now
            clearTimeout(timer);
            this.#link = link;
            for (const fn of this.#status) fn(true);
            resolve();
          },
          () => sock.destroy(),
        );
      });
    });
  }

  #receive(link: Link, line: string): void {
    const msg = JSON.parse(line) as { id?: number; r?: unknown; e?: string } & Partial<HostEvent>;
    if (msg.id === undefined) return this.#emit(msg as HostEvent);
    const p = link.pending.get(msg.id);
    link.pending.delete(msg.id);
    // As an event, or the output right behind it would reach the page before it.
    const running = (msg.r as Partial<HostFollowed> | null | undefined)?.running;
    if (running) this.#emit({ ev: "followed", running });
    if (msg.e !== undefined) p?.reject(new Error(msg.e));
    else p?.resolve(msg.r);
  }

  #emit(e: HostEvent): void {
    for (const fn of this.#events) fn(e);
  }

  #down(link: Link): void {
    if (this.#link !== link) return;
    this.#link = null;
    if (Date.now() - link.since > STABLE_MS) this.#delay = RETRY_MS;
    for (const fn of this.#status) fn(false);
    if (!this.#trying) this.#later();
  }
}

function ask(link: Link, id: number, m: string, p: object): Promise<unknown> {
  return new Promise((resolve, reject) => {
    link.pending.set(id, { resolve, reject });
    link.sock.write(JSON.stringify({ id, m, p }) + "\n");
  });
}
