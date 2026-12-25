// The PTY host: a small process that owns the terminals (PTY + headless xterm,
// local.ts) and serves them to the core over a Unix socket, so they keep running
// while the core restarts (new code, an update, a crash). The core owns it: one that
// says hello takes over from the previous one. Other clients may view (host-view.ts in
// @cmd/protocol): follow, type, take snapshots. They don't keep an idle host alive, and
// stay connected when the core changes. The host is kept small and changes rarely on
// purpose. It outlives cores, so after an update a new core meets the old host: hello
// says which protocol each speaks, and the core replaces a host only outside the window
// both accept (HOST_PROTOCOL, MIN_CORE here, MIN_HOST in remote.ts); its terminals are
// then resurrected (restore.ts).
// Entry point: host-main.ts.
//
// Newline-delimited JSON. Core → host: { id?, m, p } (no id: no reply). Host →
// core: { id, r } or { id, e }, and events { ev: "data", t, d, s } / { ev: "exit", t, c },
// { ev: "bye" } (the host stops) and { ev: "replaced" } (another core took over;
// cores that predate it ignore it, so it needed no HOST_PROTOCOL bump).
//
// Output is merged for a few ms (batch.ts) and goes to the owner and the viewers
// (clients.ts); before any reply about a terminal, and its exit, what waits is sent.

import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { HOST_PROTOCOL, lineSplitter, type HostViewHello } from "@cmd/protocol";
import { ipcPath, logger } from "@cmd/protocol/node";
import { OutputBatch } from "./batch.ts";
import { Owner, Viewer, eventLine } from "./clients.ts";
import { LocalBackend, type LocalTerm } from "./local.ts";
import type { PtyFactory } from "./pty.ts";
import type { TermSpawn } from "./types.ts";

/**
 * The oldest core protocol this host can serve. Raise it only when a core of an
 * older protocol would misread the host (a message removed or changed); that core
 * then replaces the host instead.
 */
export const MIN_CORE = 2;

/** The oldest viewer this host can serve, by its HOST_PROTOCOL (viewers came with 4); as MIN_CORE. */
export const MIN_VIEWER = 4;

/** What a viewer may ask once it said `view`; the rest is the core's. */
export const VIEW_METHODS = ["follow", "write", "snapshot"] as const;

/** What the host answers, listed in its hello since protocol 3. */
export const HOST_METHODS = ["spawn", "write", "resize", "kill", "process", "snapshot", "read", "reset", "shutdown", "view", "follow"] as const;

export interface HostHello {
  protocol: number;
  /** MIN_CORE; absent from hosts before it existed (they served only their own protocol). */
  minCore?: number;
  /** HOST_METHODS; absent from hosts before it existed. */
  methods?: string[];
  instance: string;
  pid: number;
  /** Epoch ms. */
  startedAt: number;
  /** The code folder it runs from (a packaged runtime copy, or the repo): tells an old host from a new one. */
  root: string;
  terms: { id: string; pid: number; cols: number; rows: number }[];
}

const log = logger("ptyhost");
const STARTED_AT = Date.now();

export class PtyHost {
  readonly backend: LocalBackend;
  #server: net.Server | null = null;
  #owner: Owner | null = null;
  #viewers = new Map<net.Socket, Viewer>();
  /** Each terminal's way out. */
  #batches = new Map<string, OutputBatch>();
  #idleMs: number;
  #onIdle: () => void;
  #idle: NodeJS.Timeout | undefined;

  /** onIdle: no core and no terminals for idleMs (the host process exits). */
  constructor(factory: PtyFactory, o: { idleMs?: number; onIdle?: () => void } = {}) {
    this.backend = new LocalBackend(factory);
    this.#idleMs = o.idleMs ?? 10_000;
    this.#onIdle = o.onIdle ?? (() => {});
  }

  async listen(socketPath: string): Promise<void> {
    const sock = ipcPath(socketPath);
    const isFile = sock === socketPath;
    if (isFile) {
      fs.mkdirSync(path.dirname(sock), { recursive: true });
      await removeStaleSocket(sock);
    }
    this.#server = net.createServer((c) => this.#serve(c));
    await new Promise<void>((resolve, reject) => {
      this.#server!.once("error", reject);
      this.#server!.listen(sock, () => resolve());
    });
    if (isFile) fs.chmodSync(sock, 0o600);
    this.#checkIdle();
  }

  #serve(conn: net.Socket): void {
    conn.setEncoding("utf8");
    conn.on("error", () => {});
    conn.on("close", () => {
      this.#viewers.delete(conn);
      if (this.#owner?.conn !== conn) return;
      this.#owner.release();
      this.#owner = null;
      log.info("core disconnected", { terminals: this.backend.list().length });
      this.#checkIdle();
    });
    conn.on(
      "data",
      lineSplitter((line) => {
        if (!line.trim()) return;
        let msg: { id?: number; m: string; p?: Record<string, unknown> };
        try {
          msg = JSON.parse(line);
        } catch {
          return;
        }
        let reply: { r: unknown } | { e: string };
        try {
          reply = { r: this.#handle(conn, msg.m, msg.p ?? {}) };
        } catch (err) {
          reply = { e: (err as Error).message };
        }
        if (msg.id === undefined) {
          const fail = (e: string) => log.warn(`${msg.m} failed: ${e}`);
          if ("e" in reply) fail(reply.e);
          else Promise.resolve(reply.r).catch((err: Error) => fail(err.message));
          return;
        }
        const id = msg.id;
        Promise.resolve("r" in reply ? reply.r : Promise.reject(new Error(reply.e))).then(
          (r) => this.#reply(conn, msg, { id, r: r ?? null }),
          (err: Error) => this.#reply(conn, msg, { id, e: err.message }),
        );
      }),
    );
  }

  /** The core counts what arrived before a reply (remote.ts), so output from before it goes first. */
  #reply(conn: net.Socket, to: { p?: Record<string, unknown> }, msg: unknown): void {
    const viewer = this.#viewers.get(conn);
    if (viewer) return viewer.send(JSON.stringify(msg) + "\n");
    this.#batches.get(String(to.p?.id))?.flush();
    send(conn, msg);
  }

  #handle(conn: net.Socket, m: string, p: Record<string, unknown>): unknown {
    const viewer = this.#viewers.get(conn);
    if (viewer) return this.#view(viewer, m, p);
    if (m === "view") return this.#welcome(conn, p);
    if (m === "hello") {
      const hello: HostHello = {
        protocol: HOST_PROTOCOL,
        minCore: MIN_CORE,
        methods: [...HOST_METHODS],
        instance: this.backend.instance,
        pid: process.pid,
        startedAt: STARTED_AT,
        root: path.resolve(import.meta.dirname, "../../../.."),
        terms: this.backend.list().map((t) => ({ id: t.id, pid: t.pid, cols: t.cols, rows: t.rows })),
      };
      // A core this host can't serve hears the hello but doesn't take the host over: it reads minCore and replaces the host.
      if (typeof p.protocol === "number" && p.protocol < MIN_CORE) {
        log.warn(`a core of protocol ${p.protocol} said hello; this host serves ${MIN_CORE} and later`);
        return hello;
      }
      if (this.#owner?.conn !== conn) {
        // What was printed until now is the previous core's.
        for (const b of this.#batches.values()) b.flush();
        if (this.#owner) {
          log.info("a new core took over");
          // The previous core hears why, so it doesn't take the terminals back.
          this.#owner.conn.write(eventLine({ ev: "replaced" }));
          this.#owner.conn.end();
          this.#owner.release();
        }
        this.#owner = new Owner(conn);
      }
      clearTimeout(this.#idle);
      log.info("core connected", { terminals: hello.terms.length });
      return hello;
    }
    if (conn !== this.#owner?.conn) throw new Error("say hello first");
    const term = () => this.#term(p.id);
    switch (m) {
      case "spawn": {
        const o = p as unknown as TermSpawn;
        if (this.backend.get(o.id)) throw new Error(`terminal exists: ${o.id}`);
        let t: LocalTerm;
        try {
          t = this.backend.spawn(o);
        } catch (err) {
          log.warn(`terminal ${o.id.slice(0, 8)} could not start: ${(err as Error).message}`, { shell: path.basename(o.shell), cwd: o.cwd });
          throw err;
        }
        const started = Date.now();
        log.info(`terminal ${o.id.slice(0, 8)} started`, { pid: t.pid, shell: path.basename(o.shell), restored: !!o.replay });
        const batch = new OutputBatch((d) => this.#output(t, d));
        this.#batches.set(t.id, batch);
        for (const v of this.#following(t.id)) v.lifecycle({ ev: "spawn", t: t.id, blank: t.blank });
        // Not after its exit: Windows reports that early, and the id may be another terminal's by then.
        t.onData((d) => this.#batches.get(t.id) === batch && batch.push(d));
        t.onExit((c) => {
          batch.flush();
          this.#batches.delete(t.id);
          // Without a core attached, this line is the only trace of it.
          log.info(`terminal ${t.id.slice(0, 8)} exited`, { code: c, aliveMs: Date.now() - started, core: !!this.#owner });
          this.#owner?.forget(t.id);
          if (this.#owner) send(this.#owner.conn, { ev: "exit", t: t.id, c });
          for (const v of this.#following(t.id)) v.lifecycle({ ev: "exit", t: t.id, c });
          setImmediate(() => this.#checkIdle());
        });
        return { pid: t.pid };
      }
      case "write":
        return this.#write(p);
      case "resize":
        return term().resize(Number(p.cols), Number(p.rows));
      case "kill":
        return term().kill();
      case "process":
        return term().process();
      case "snapshot": {
        // The core counts output by what it received, not by our seq: tell it how much of
        // what it has received by this reply came after the snapshot (remote.ts).
        const t = term();
        return t.snapshot({ scrollback: Number(p.scrollback), restore: !!p.restore }).then(({ seq, ...s }) => ({ ...s, after: t.seq - (seq ?? t.seq) }));
      }
      case "read":
        return term().read(Number(p.lines));
      case "reset":
        return term().reset();
      case "shutdown":
        log.info("asked to shut down", { terminals: this.backend.list().length });
        this.backend.dispose();
        setImmediate(() => this.#onIdle());
        return null;
      default:
        throw new Error(`unknown method: ${m}`);
    }
  }

  #term(id: unknown): LocalTerm {
    const t = this.backend.get(String(id));
    if (!t) throw new Error(`no such terminal: ${String(id)}`);
    return t;
  }

  #write(p: Record<string, unknown>): void {
    const t = this.#term(p.id);
    this.#batches.get(t.id)?.typed();
    t.write(String(p.data));
  }

  /** A client says it is a viewer: from here on it may only do what #view does. */
  #welcome(conn: net.Socket, p: Record<string, unknown>): HostViewHello {
    if (conn === this.#owner?.conn) throw new Error("the core can't be a viewer too");
    if (typeof p.protocol !== "number" || p.protocol < MIN_VIEWER) throw new Error(`this host serves viewers of protocol ${MIN_VIEWER} and later`);
    this.#viewers.set(conn, new Viewer(conn));
    log.info("a viewer connected", { viewers: this.#viewers.size });
    return { protocol: HOST_PROTOCOL, instance: this.backend.instance, pid: process.pid, methods: [...VIEW_METHODS] };
  }

  #view(viewer: Viewer, m: string, p: Record<string, unknown>): unknown {
    switch (m) {
      case "follow": {
        const ids = Array.isArray(p.ids) ? p.ids.map(String) : [];
        viewer.follow(ids);
        const running = ids.flatMap((id) => this.backend.get(id) ?? []);
        return { running: running.map((t) => ({ id: t.id, blank: t.blank })) };
      }
      case "write":
        return this.#write(p);
      case "snapshot": {
        const t = this.#term(p.id);
        viewer.resynced(t.id);
        return t.snapshot({ scrollback: Number(p.scrollback) }).then((s) => {
          // It ended meanwhile, and its id may be another's by now: this seq would be read against the wrong count.
          if (this.backend.get(t.id) !== t) throw new Error(`no such terminal: ${t.id}`);
          return s;
        });
      }
      default:
        throw new Error(`a viewer can't ask for ${m}`);
    }
  }

  #following(id: string): Viewer[] {
    return [...this.#viewers.values()].filter((v) => v.follows(id));
  }

  /** A terminal's output, up to its seq, to the core and whoever follows it. */
  #output(t: LocalTerm, d: string): void {
    const viewers = this.#following(t.id);
    if (!this.#owner && !viewers.length) return;
    const line = eventLine({ ev: "data", t: t.id, d, s: t.seq });
    this.#owner?.output(t.id, t.flow, line, d.length);
    for (const v of viewers) v.output(t.id, d, t.seq, line);
  }

  #checkIdle(): void {
    clearTimeout(this.#idle);
    if (this.#owner || this.backend.list().length > 0) return;
    this.#idle = setTimeout(() => this.#onIdle(), this.#idleMs);
  }

  /** Stop: the core hears it was on purpose ("bye"), then the terminals end. */
  async close(): Promise<void> {
    clearTimeout(this.#idle);
    for (const b of this.#batches.values()) b.flush();
    if (this.#owner) send(this.#owner.conn, { ev: "bye" });
    for (const v of this.#viewers.values()) v.event({ ev: "bye" });
    this.backend.dispose();
    this.#owner?.conn.destroy();
    for (const conn of this.#viewers.keys()) conn.destroy();
    await new Promise<void>((r) => (this.#server ? this.#server.close(() => r()) : r()));
  }
}

function send(conn: net.Socket, msg: unknown): void {
  if (conn.writable) conn.write(JSON.stringify(msg) + "\n");
}

/** Refuse to start if another host answers on this socket; remove it if stale. */
async function removeStaleSocket(sock: string): Promise<void> {
  if (!fs.existsSync(sock)) return;
  const alive = await new Promise<boolean>((resolve) => {
    const c = net.createConnection(sock);
    c.once("connect", () => (c.destroy(), resolve(true)));
    c.once("error", () => resolve(false));
  });
  if (alive) throw new Error(`a PTY host is already running on ${sock}`);
  fs.unlinkSync(sock);
}
