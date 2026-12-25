// Viewers of the PTY host (host-view.ts in protocol, terminals/clients.ts): clients beside the
// core that follow terminals, type and take snapshots, and keep doing so without a core.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import headless from "@xterm/headless";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HOST_PROTOCOL } from "@cmd/protocol";
import { OutputGate } from "@cmd/protocol/replay";
import { Core } from "../src/kernel/core.ts";
import { VIEW_PENDING } from "../src/terminals/clients.ts";
import { MIN_VIEWER, PtyHost, VIEW_METHODS } from "../src/terminals/host.ts";
import { RemoteBackend } from "../src/terminals/remote.ts";
import { fakeFactory, type FakePty } from "./fake-pty.ts";
import { hostClient, term, type Heard } from "./host-client.ts";
import { rmTemp } from "./tmp.ts";
import { until } from "../../../test/system.ts";

let dir: string;
let sock: string;
let host: PtyHost;
let ptys: FakePty[];
let idle: boolean;
beforeEach(async () => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cmd-hostview-")));
  sock = path.join(dir, "h.sock");
  const f = fakeFactory();
  ptys = f.ptys;
  idle = false;
  host = new PtyHost(f.factory, { idleMs: 30, onIdle: () => (idle = true) });
  await host.listen(sock);
});
afterEach(async () => {
  await host.close();
  rmTemp(dir);
});

async function owner(...ids: string[]) {
  const b = await RemoteBackend.connect(sock);
  const terms = ids.map((id) => b.spawn(term(id)));
  await Promise.all(terms.map((t) => t.ready));
  return { b, terms };
}

async function viewer(...ids: string[]) {
  const v = await hostClient(sock);
  const hello = await v.ask("view", { protocol: HOST_PROTOCOL });
  await v.ask("follow", { ids });
  return { ...v, hello };
}

/** What a view that attached before anything in `heard` arrived shows: snapshots and output joined by an OutputGate, one line each. */
async function screen(heard: Heard[]): Promise<string[]> {
  const gate = new OutputGate("drop");
  const t = new headless.Terminal({ cols: 80, rows: 24, scrollback: 100_000, allowProposedApi: true });
  const write = (d: string) => new Promise<void>((r) => t.write(d, r));
  for (const m of heard) {
    if (m.ev === "data") await write(gate.output(m.d!, m.s));
    else if (m.ev === "resync" || m.asked) gate.wait();
    else if (m.r?.data !== undefined) {
      t.reset();
      await write(m.r.data + gate.snapshot(m.r.seq));
    }
  }
  const buf = t.buffer.active;
  const lines = Array.from({ length: buf.length }, (_, i) => buf.getLine(i)!.translateToString(true)).filter(Boolean);
  t.dispose();
  return lines;
}

const numbered = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `L${from + i}`);

describe("viewers", () => {
  it("follow terminals, type and take snapshots, each byte once", async () => {
    const { b } = await owner("p1", "p2");
    const v = await viewer("p1");
    expect(v.hello).toMatchObject({ protocol: HOST_PROTOCOL, instance: b.instance, methods: [...VIEW_METHODS] });
    v.tell("write", { id: "p1", data: "ls\r" });
    await until("the key", () => ptys[0]!.written.includes("ls\r"));
    let n = 0;
    const print = () => ptys[0]!.output(`L${++n}\r\n`);
    ptys[1]!.output("not followed");
    for (let round = 0; round < 5; round++) {
      for (let i = 0; i < 50; i++) print();
      const snap = v.ask("snapshot", { id: "p1", scrollback: 5000 });
      for (let i = 0; i < 100; i++) {
        print();
        if (i % 10 === 0) await new Promise((r) => setImmediate(r));
      }
      await snap;
    }
    await until("the last line", () => v.text().includes(`L${n}\r\n`));
    expect(await screen(v.heard)).toEqual(numbered(1, n));
    expect(v.text("p2")).toBe("");
    expect(await v.ask("follow", { ids: ["p2", "later"] })).toEqual({ running: [{ id: "p2", blank: false }] });
    ptys[1]!.output("now followed");
    await until("the other terminal's output", () => v.text("p2") === "now followed");
    v.conn.destroy();
    b.dispose();
  });

  it("one that stops reading loses its output and is told, once; the program and the core go on", async () => {
    const { b, terms } = await owner("p1");
    let pauses = 0;
    Object.assign(ptys[0]!, { pause: () => pauses++, resume: () => {} });
    let got = 0;
    terms[0]!.onData((d) => (got += d.length));
    const slow = await viewer("p1");
    const quick = await viewer("p1");
    slow.conn.pause();
    let n = 0;
    let sent = 0;
    while (sent < VIEW_PENDING * 6) {
      const d = Array.from({ length: 400 }, () => `L${++n}\r\n`).join("");
      ptys[0]!.output(d);
      sent += d.length;
      await new Promise((r) => setTimeout(r, 0));
      await host.backend.get("p1")!.read(1);
    }
    await until("the core has every byte", () => got === sent);
    await until("so has the other viewer", () => quick.text().length === sent);
    expect(pauses).toBe(0);
    expect(quick.events()).toEqual([]);

    slow.conn.resume();
    await until("the resync", () => slow.events().includes("resync"));
    const kept = slow.text().length;
    expect(kept).toBeLessThan(sent);
    ptys[0]!.output(`L${++n}\r\n`); // held back: only a snapshot helps it now
    await quick.ask("snapshot", { id: "p1", scrollback: 10 });
    expect(slow.text().length).toBe(kept);
    await slow.ask("snapshot", { id: "p1", scrollback: 5000 });
    ptys[0]!.output(`L${++n}\r\n`);
    await until("output again", () => slow.text().endsWith(`L${n}\r\n`));
    expect(slow.events()).toEqual(["resync"]);
    const lines = await screen(slow.heard);
    expect(lines).toEqual(numbered(n - lines.length + 1, n));
    for (const v of [slow, quick]) v.conn.destroy();
    b.dispose();
  });

  it("keep working while the core is gone or another takes over, and hear of exits and new terminals", async () => {
    const a = await owner("p1");
    const v = await viewer("p1");
    a.b.dispose();
    await until("the core gone", async () => {
      ptys[0]!.output(".");
      await new Promise((r) => setTimeout(r, 5));
      return v.text().length > 3;
    });
    v.tell("write", { id: "p1", data: "x" });
    await until("the key", () => ptys[0]!.written.includes("x"));
    const next = await RemoteBackend.connect(sock);
    expect(next.attached()).toHaveLength(1);
    ptys[0]!.output("bye");
    ptys[0]!.exit(3);
    await until("the exit", () => v.events().includes("exit"));
    expect(v.text().endsWith("bye")).toBe(true);
    await expect(v.ask("snapshot", { id: "p1", scrollback: 10 })).rejects.toThrow("no such terminal");
    // Resurrected under its id: announced, and counted from 0 again.
    await next.spawn({ ...term("p1"), replay: "old screen\r\n" }).ready;
    ptys[1]!.output("fresh");
    await until("its output", () => v.text().endsWith("fresh"));
    expect(v.events()).toEqual(["exit", "spawn"]);
    expect(v.heard.find((m) => m.ev === "spawn")).toMatchObject({ t: "p1", blank: false }); // its old screen is on it
    expect(v.heard.at(-1)).toMatchObject({ ev: "data", d: "fresh", s: 5 });
    const snap = await v.ask("snapshot", { id: "p1", scrollback: 10 });
    expect(snap.seq).toBe(5);
    expect(snap.data).toContain("old screen");
    // It doesn't keep an idle host alive.
    ptys[1]!.exit(0);
    next.dispose();
    await until("the idle host", () => idle);
    v.conn.destroy();
  });

  it("may not spawn, end, size, reset or stop anything, nor become the core", async () => {
    const { b } = await owner("p1");
    const v = await viewer("p1");
    for (const m of ["hello", "spawn", "kill", "resize", "reset", "read", "process", "shutdown", "view"]) await expect(v.ask(m, { id: "p1", protocol: HOST_PROTOCOL, cols: 9, rows: 9 }), m).rejects.toThrow(`a viewer can't ask for ${m}`);
    expect(host.backend.get("p1")).toMatchObject({ cols: 80, rows: 24 });
    expect(await b.request("read", { id: "p1", lines: 1 })).toBe(""); // still the owner
    const old = await hostClient(sock);
    await expect(old.ask("view", { protocol: MIN_VIEWER - 1 })).rejects.toThrow("serves viewers of protocol");
    await expect(old.ask("write", { id: "p1", data: "x" })).rejects.toThrow("say hello first");
    await expect(old.ask("follow", { ids: ["p1"] })).rejects.toThrow("say hello first");
    for (const c of [v, old]) c.conn.destroy();
    b.dispose();
  });
});

describe("pane.host", () => {
  it("says where the host is, or null without one", async () => {
    const make = (terminals: ConstructorParameters<typeof Core>[0]["terminals"], n: string) => new Core({ socketPath: path.join(dir, `${n}.sock`), dbPath: null, settingsPath: null, terminals, pollMs: 0, home: dir });
    const local = make(fakeFactory().factory, "a");
    expect(await local.call("pane.host", {})).toBeNull();
    await local.close();
    const core = make(await RemoteBackend.connect(sock), "b");
    const at = await core.call("pane.host", {});
    expect(at).toEqual({ socket: sock, instance: host.backend.instance, protocol: HOST_PROTOCOL, pid: process.pid });
    const v = await hostClient(at!.socket);
    expect((await v.ask("view", { protocol: HOST_PROTOCOL })).instance).toBe(at!.instance);
    v.conn.destroy();
    await core.close();
  });

  it("turns this connection's output off and on, and hears of typing apart from the keys", async () => {
    const f = fakeFactory();
    const core = new Core({ socketPath: path.join(dir, "c.sock"), dbPath: null, settingsPath: null, terminals: f.factory, pollMs: 0, home: dir });
    const pane = core.panes.create({ cwd: dir, cols: 80, rows: 24 });
    const got: Record<string, string[]> = { a: [], b: [] };
    const [a, b] = ["a", "b"].map((name) => {
      const s = core.serve({ access: "local", send: (l) => { const m = JSON.parse(l); if (m.method === "event") got[name]!.push(m.params.data ?? m.params.type); }, close: () => {} });
      return (method: string, params: object) => s.receive(JSON.stringify({ id: 1, method, params }));
    }) as [(m: string, p: object) => void, (m: string, p: object) => void];
    for (const c of [a, b]) c("events.subscribe", {});
    a("pane.outputEvents", { on: false });
    f.ptys[0]!.output("one");
    f.ptys[0]!.output("\x1b]2;title\x07");
    expect(got.a).toEqual(["pane.updated"]);
    expect(got.b).toContain("one");
    a("pane.outputEvents", { on: true });
    f.ptys[0]!.output("two");
    expect(got.a!.filter((x) => x === "two")).toHaveLength(1);
    core.panes.override(pane.id, {}, "a phone", 40, 20);
    expect(core.panes.get(pane.id)!.sizedBy).toBeTruthy();
    a("pane.typed", { paneId: pane.id });
    expect(core.panes.get(pane.id)!.sizedBy).toBeFalsy();
    await core.close();
  });

  it("is null with a host of protocol 3, whose terminals this core uses as before", async () => {
    const got: string[] = [];
    const old = net.createServer((c) =>
      c.on("data", (chunk) => {
        for (const l of String(chunk).split("\n").filter(Boolean)) {
          const m = JSON.parse(l) as { id?: number; m: string; p: { protocol?: number } };
          got.push(m.m);
          const say = (o: object) => c.write(JSON.stringify(o) + "\n");
          if (m.m === "hello") say({ id: m.id, r: { protocol: 3, minCore: 2, methods: ["spawn", "write", "resize", "kill", "process", "snapshot", "read", "reset", "shutdown"], instance: "old", pid: 1, startedAt: 0, terms: [{ id: "p1", pid: 7, cols: 80, rows: 24 }] } });
          else if (m.m === "snapshot") {
            say({ ev: "data", t: "p1", d: "abc" });
            say({ id: m.id, r: { data: "a", cols: 80, rows: 24, after: 2 } });
          }
        }
      }),
    );
    const oldSock = path.join(dir, "old.sock");
    await new Promise<void>((r) => old.listen(oldSock, r));
    const b = await RemoteBackend.connect(oldSock);
    expect(b.viewHost()).toBeNull();
    const t = b.attached()[0]!;
    t.onData(() => {});
    expect(await t.snapshot({ scrollback: 10 })).toEqual({ data: "a", cols: 80, rows: 24, seq: 1 });
    t.write("x");
    await until("the key", () => got.includes("write"));
    b.dispose();
    old.close();
  });
});
