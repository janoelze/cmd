// What the PTY host does with output on its way out: merged for a few ms (terminals/batch.ts),
// in order with replies and exits, and a PTY paused while its output isn't parsed or a core
// that stopped reading has too much waiting (flow.ts, clients.ts).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BATCH_MAX, BATCH_MS, OutputBatch } from "../src/terminals/batch.ts";
import { Gauge, OWNER_HIGH, PARSE_HIGH, PtyFlow } from "../src/terminals/flow.ts";
import { PtyHost } from "../src/terminals/host.ts";
import { LocalBackend } from "../src/terminals/local.ts";
import { RemoteBackend } from "../src/terminals/remote.ts";
import { fakeFactory, type FakePty } from "./fake-pty.ts";
import { hostClient, term } from "./host-client.ts";
import { rmTemp } from "./tmp.ts";
import { until } from "../../../test/system.ts";

let dir: string;
let sock: string;
let host: PtyHost;
let ptys: FakePty[];
beforeEach(async () => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cmd-hostout-")));
  sock = path.join(dir, "h.sock");
  const f = fakeFactory();
  ptys = f.ptys;
  host = new PtyHost(f.factory, { idleMs: 60_000 });
  await host.listen(sock);
});
afterEach(async () => {
  vi.useRealTimers();
  await host.close();
  rmTemp(dir);
});

/** Give a fake PTY flow control: `log` says each pause and resume. */
function flowing(pty: FakePty) {
  const log: string[] = [];
  Object.assign(pty, { pause: () => log.push("pause"), resume: () => log.push("resume") });
  return log;
}

describe("batching", () => {
  it("sends the first output after quiet, and an echo, at once; the rest merged", () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    const b = new OutputBatch((d) => sent.push(d));
    b.push("a");
    expect(sent).toEqual(["a"]);
    b.push("b");
    b.push("c");
    expect(sent).toEqual(["a"]);
    vi.advanceTimersByTime(BATCH_MS);
    expect(sent).toEqual(["a", "bc"]);
    // A key typed while it prints: its echo doesn't wait, and stays behind what was printed before.
    b.push("d");
    b.typed();
    b.push("e");
    expect(sent).toEqual(["a", "bc", "de"]);
    vi.advanceTimersByTime(BATCH_MS * 2);
    b.push("f");
    expect(sent.at(-1)).toBe("f");
    // A flood doesn't pile up until the time has passed.
    b.push("x".repeat(BATCH_MAX));
    expect(sent.at(-1)).toHaveLength(BATCH_MAX);
  });

  it("waits for the rest of output that fills a read, unless a key was typed", () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    const b = new OutputBatch((d) => sent.push(d));
    const read = "─".repeat(341); // 1023 bytes: the next character was cut off
    b.push(read);
    b.push("rest");
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(BATCH_MS);
    expect(sent).toEqual([`${read}rest`]);
    vi.advanceTimersByTime(BATCH_MS * 2);
    b.typed();
    b.push(read);
    expect(sent.at(-1)).toBe(read);
    // An echo while a full read waits takes it along at once.
    vi.advanceTimersByTime(BATCH_MS * 2);
    b.push(read);
    b.typed();
    b.push("e");
    expect(sent.at(-1)).toBe(`${read}e`);
  });

  it("keeps output ahead of the replies and the exit that came after it", async () => {
    const c = await hostClient(sock);
    await c.ask("hello", { protocol: 3 }); // a core of before batching counts output by what arrived before a snapshot's reply
    await c.ask("spawn", term());
    let printed = "";
    const print = (s: string) => ((printed += s), ptys[0]!.output(s));
    for (let i = 0; i < 20; i++) {
      print(`a${i}\r\n`);
      print(`b${i}\r\n`);
      const snap = c.ask("snapshot", { id: "p1", scrollback: 5000 });
      print(`c${i}\r\n`);
      const { after, data } = await snap;
      const at = c.heard.findIndex((m) => m.r?.after !== undefined);
      const before = c.heard.slice(0, at).filter((m) => m.ev === "data").map((m) => m.d).join("");
      const shown = before.slice(0, before.length - after);
      expect(printed.startsWith(shown)).toBe(true);
      const last = (text: string) => text.match(/[abc]\d+/g)?.at(-1);
      expect(last(data)).toBe(last(shown));
      delete c.heard[at]!.r;
    }
    print("last ");
    print("words");
    ptys[0]!.exit(0);
    await until("the exit", () => c.events().includes("exit"));
    expect(c.text()).toBe(printed);
    expect(c.heard.at(-1)).toMatchObject({ ev: "exit", t: "p1", c: 0 });
    c.conn.destroy();
  });

  it("gives a new core only what came after it took over", async () => {
    const a = await hostClient(sock);
    await a.ask("hello", { protocol: 4 });
    await a.ask("spawn", term());
    ptys[0]!.output("one ");
    ptys[0]!.output("two ");
    const b = await RemoteBackend.connect(sock);
    const got: string[] = [];
    b.attached()[0]!.onData((d) => got.push(d));
    ptys[0]!.output("three");
    await until("the new core's output", () => got.length > 0);
    expect(got.join("")).toBe("three");
    expect(a.text()).toBe("one two ");
    b.dispose();
  });
});

describe("flow control", () => {
  it("pauses once for whatever holds it, and resumes when nothing does", () => {
    const log: string[] = [];
    const flow = new PtyFlow({ pause: () => log.push("pause"), resume: () => log.push("resume") } as never);
    const a = new Gauge(flow, "a", 10, 4);
    const b = new Gauge(flow, "b", 10, 4);
    a.add(9);
    expect(log).toEqual([]);
    a.add(1);
    b.add(10);
    expect(log).toEqual(["pause"]);
    a.sub(5);
    a.sub(1);
    expect(log).toEqual(["pause"]);
    b.close();
    expect(log).toEqual(["pause", "resume"]);
    b.add(100); // closed: it holds nothing any more
    b.sub(100);
    expect(log).toHaveLength(2);
  });

  it("pauses a PTY whose output isn't parsed, until it is", async () => {
    const f = fakeFactory();
    const t = new LocalBackend(f.factory).spawn(term());
    const log = flowing(f.ptys[0]!);
    f.ptys[0]!.output("x".repeat(PARSE_HIGH - 1));
    expect(log).toEqual([]);
    f.ptys[0]!.output("x");
    expect(log).toEqual(["pause"]);
    await until("the parser", () => log.length === 2);
    expect(log).toEqual(["pause", "resume"]);
    t.kill();
  });

  it("buffers for a core that stopped reading, pauses only past its bound, and lets go when it reads or leaves", async () => {
    const line = "0123456789abcdef".repeat(4096); // 64 KB
    for (const end of ["reads", "leaves"]) {
      const id = `p-${end}`;
      const c = await hostClient(sock);
      await c.ask("hello", { protocol: 4 });
      await c.ask("spawn", term(id));
      const pty = ptys.at(-1)!;
      let paused = false;
      Object.assign(pty, { pause: () => (paused = true), resume: () => (paused = false) });
      c.conn.pause();
      let sent = 0;
      const print = async (upTo: number) => {
        for (; sent < upTo; sent += line.length) {
          pty.output(line);
          await new Promise((r) => setImmediate(r));
        }
        await host.backend.get(id)!.read(1); // parsed: what still holds it is the core
      };
      await print(OWNER_HIGH / 2);
      expect(paused).toBe(false);
      await print(OWNER_HIGH + 2 * 1024 * 1024); // the sockets take a part
      expect(paused).toBe(true);
      if (end === "leaves") c.conn.destroy();
      else c.conn.resume();
      await until("the PTY to go on", () => !paused);
      if (end === "leaves") continue;
      await until("every byte", () => c.text(id).length === sent);
      c.conn.destroy();
    }
  });
});
