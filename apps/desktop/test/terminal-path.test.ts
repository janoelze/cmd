// Which way terminals' keys, output and snapshots go (windows/terminal/path.ts), and the
// page's line to the PTY host (preload/host.ts) against a real host.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lineSplitter, type PaneHost } from "@cmd/protocol";
import { PtyHost } from "../../../packages/core/src/terminals/host.ts";
import { fakeFactory } from "../../../packages/core/test/fake-pty.ts";
import { hostClient, term } from "../../../packages/core/test/host-client.ts";
import { until } from "../../../test/system.ts";
import { HostLink, type HostEvent } from "../src/preload/host.ts";
import { TerminalPath, TYPED_MS } from "../src/renderer/src/windows/terminal/path.ts";

type Snap = { data: string; cols: number; rows: number; seq: number };
const tick = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
afterEach(() => vi.useRealTimers());

/** A TerminalPath over fakes: both ways' calls in `log`, their snapshots answered by hand, what each terminal shows in `shows`. */
function rig() {
  const log: string[] = [];
  const asked: { via: string; id: string; answer: (s: Snap | null) => Promise<void> }[] = [];
  const shows: Record<string, string> = {};
  const held = new Set<string>();
  const waits: (() => void)[] = [];
  let status = (_up: boolean) => {};
  let emit = (_e: HostEvent) => {};
  let writable = true;
  const snapshot = (via: string) => (id: string) =>
    new Promise<Snap>((resolve, reject) => {
      asked.push({ via, id, answer: (s) => (s ? resolve(s) : reject(new Error("gone")), tick()) });
    });
  const coreCall = (line: string) => (log.push(line), new Promise<void>((r) => waits.push(r)));
  const p = new TerminalPath({
    core: { write: (id, d) => coreCall(`core ${id} ${d}`), snapshot: snapshot("core"), typed: (id) => coreCall(`typed ${id}`), output: (on) => coreCall(`output ${on}`) },
    host: {
      ready: async () => p.direct,
      onStatus: (fn) => (status = fn),
      onEvent: (fn) => (emit = fn),
      follow: (ids) => log.push(`follow ${ids}`),
      write: (id, d) => writable && (log.push(`host ${id} ${d}`), true),
      snapshot: snapshot("host"),
    },
    screen: () => ({
      reset: (id) => (shows[id] = ""),
      replay: (id, d) => (shows[id] += d),
      write: (id, d) => (shows[id] = (shows[id] ?? "") + d),
      hold: (id) => held.add(id),
      release: (id) => held.delete(id),
    }),
  });
  return {
    p,
    log,
    asked,
    shows,
    held,
    up: (up: boolean) => status(up),
    host: (e: HostEvent) => emit(e),
    followed: (...ids: string[]) => emit({ ev: "followed", running: ids.map((id) => ({ id, blank: false })) }),
    jam: () => (writable = false),
    coreAnswers: async () => (waits.splice(0).forEach((r) => r()), tick()),
    keys: () => log.filter((l) => /^(core|host) /.test(l)),
  };
}
const snap = (data: string, seq = data.length): Snap => ({ data, cols: 80, rows: 24, seq });

describe("a terminal's way", () => {
  it("is through the core without a host, each byte once", async () => {
    const r = rig();
    const filled = r.p.sync(["a"]);
    expect([...r.held]).toEqual(["a"]);
    await tick();
    r.p.coreOutput("a", "abc", 3);
    await r.asked[0]!.answer(snap("ab"));
    await filled;
    expect(r.asked.map((x) => x.via)).toEqual(["core"]);
    expect(r.held.size).toBe(0);
    r.p.coreOutput("a", "d", 4);
    expect(r.shows.a).toBe("abcd");
    r.p.type("a", "k");
    expect(r.keys()).toEqual(["core a k"]);
    // It fell behind.
    r.p.coreResync("a");
    r.p.coreOutput("a", "z", 9);
    await r.asked[1]!.answer(snap("fresh", 8));
    expect(r.shows.a).toBe("freshz");
    // A new one's output needs no snapshot.
    r.p.add("b");
    r.p.coreOutput("b", "hi", 2);
    expect(r.shows.b).toBe("hi");
    expect(r.asked).toHaveLength(2);
  });

  it("changes to the host and back from a snapshot, the two counts apart", async () => {
    const r = rig();
    void r.p.sync(["a"]);
    await tick();
    await r.asked[0]!.answer(snap("core1", 1005)); // the core's count is far ahead of the host's
    r.up(true);
    expect(r.log).toEqual(["output false", "follow a"]);
    r.p.coreOutput("a", "LATE", 1009); // on its way before it was turned off: in the host's snapshot
    r.p.type("a", "1"); // the host hasn't said it runs there
    r.followed("a");
    r.host({ ev: "data", t: "a", d: "LATE+", s: 10 });
    await r.asked[1]!.answer(snap("core1LATE", 9));
    expect(r.asked[1]!.via).toBe("host");
    expect(r.shows.a).toBe("core1LATE+");
    r.p.type("a", "2"); // key 1 is still on its way through the core: not overtaken
    await r.coreAnswers();
    r.p.type("a", "3");
    expect(r.keys()).toEqual(["core a 1", "core a 2", "host a 3"]);

    r.up(false);
    expect(r.log.at(-1)).toBe("output true");
    r.p.coreOutput("a", "!?", 1012);
    r.host({ ev: "data", t: "a", d: "stray", s: 15 });
    await r.asked[2]!.answer(snap("core1LATE+!", 1011));
    expect(r.asked[2]!.via).toBe("core");
    expect(r.shows.a).toBe("core1LATE+!?");
    r.p.type("a", "4");
    expect(r.keys().at(-1)).toBe("core a 4");
  });

  it("drops a snapshot that answers too late: the other way's, or one from before a resync", async () => {
    const r = rig();
    void r.p.sync(["a"]);
    await tick();
    r.up(true);
    r.followed("a");
    await r.asked[0]!.answer(snap("from the core", 500));
    expect(r.shows.a).toBeUndefined();
    r.host({ ev: "resync", t: "a" });
    r.host({ ev: "resync", t: "a" });
    await r.asked[1]!.answer(snap("old", 3));
    expect(r.shows.a).toBeUndefined();
    expect(r.asked).toHaveLength(3); // asked once more, not per resync
    r.host({ ev: "data", t: "a", d: "x", s: 7 });
    await r.asked[2]!.answer(snap("newest", 6));
    expect(r.shows.a).toBe("newestx");
    expect(r.held.size).toBe(0);
  });

  it("leaves terminals whose direct way held alone when the core comes back", async () => {
    const r = rig();
    r.up(true);
    void r.p.sync(["a"]);
    r.followed("a");
    await r.asked[0]!.answer(snap("a1"));
    r.p.coreDown();
    r.host({ ev: "data", t: "a", d: "+", s: 3 });
    r.p.type("a", "k");
    expect(r.keys()).toEqual(["host a k"]);
    // Back, with a terminal more and another count of its own.
    const filled = r.p.sync(["a", "b"]);
    expect([...r.held]).toEqual(["b"]);
    expect(r.log.slice(-2)).toEqual(["output false", "follow a,b"]);
    r.followed("a", "b");
    expect(r.asked.map((x) => x.id)).toEqual(["a", "b"]);
    await r.asked[1]!.answer(snap("b1"));
    await filled;
    expect(r.shows).toEqual({ a: "a1+", b: "b1" });
  });

  it("starts new terminals blank, resurrected ones from their snapshot, and sends keys the core's way until then", async () => {
    const r = rig();
    r.up(true);
    void r.p.sync([]);
    r.p.add("a");
    expect(r.log.at(-1)).toBe("follow a");
    r.host({ ev: "followed", running: [] });
    r.p.type("a", "ls");
    expect(r.keys()).toEqual(["core a ls"]);
    await r.coreAnswers();
    r.host({ ev: "spawn", t: "a", blank: true });
    r.host({ ev: "data", t: "a", d: "$ ", s: 2 });
    expect(r.shows.a).toBe("$ ");
    expect(r.asked).toHaveLength(0);
    r.host({ ev: "exit", t: "a", c: 0 });
    r.p.type("a", "x");
    expect(r.keys().at(-1)).toBe("core a x");
    r.host({ ev: "spawn", t: "a", blank: false });
    r.host({ ev: "data", t: "a", d: "% ", s: 2 });
    await r.asked[0]!.answer(snap("Restored\n", 0));
    expect(r.shows.a).toBe("Restored\n% ");
    r.p.remove("a");
    r.host({ ev: "data", t: "a", d: "late", s: 6 });
    expect(r.shows.a).toBe("Restored\n% ");
  });

  it("gives a key to the core when the host can't take it, and never to both", async () => {
    const r = rig();
    r.up(true);
    void r.p.sync(["a"]);
    r.followed("a");
    r.jam();
    r.p.type("a", "k");
    expect(r.keys()).toEqual(["core a k"]);
  });

  it("tells the core of typing at once, then once a second, and not of a terminal's reports", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const r = rig();
    r.up(true);
    void r.p.sync(["a"]);
    r.followed("a");
    const told = () => r.log.filter((l) => l === "typed a").length;
    r.p.type("a", "\x1b[I");
    r.p.type("a", "\x1b[12;40R");
    expect(told()).toBe(0);
    r.p.type("a", "a");
    r.p.type("a", "b");
    expect(told()).toBe(1);
    // A blocked core: the keys go on, and it isn't told again until it answered.
    vi.advanceTimersByTime(TYPED_MS * 5);
    r.p.type("a", "c");
    expect(told()).toBe(1);
    await r.coreAnswers();
    r.p.type("a", "d");
    r.p.type("a", "e");
    expect(told()).toBe(2);
    expect(r.keys().filter((k) => k.startsWith("host"))).toHaveLength(7);
  });
});

describe("the page's line to the PTY host", () => {
  const dir = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cmd-hostlink-")));
  const listen = (sock: string, on: (c: net.Socket) => void) => {
    const s = net.createServer(on);
    return new Promise<net.Server>((r) => s.listen(sock, () => r(s)));
  };

  it("connects, follows, and finds the next host after this one went", async () => {
    const start = async () => {
      const f = fakeFactory();
      const host = new PtyHost(f.factory, { idleMs: 60_000 });
      const sock = path.join(dir(), "h.sock");
      await host.listen(sock);
      const core = await hostClient(sock);
      await core.ask("hello", { protocol: 4 });
      await core.ask("spawn", term());
      return { host, pty: f.ptys[0]!, at: { socket: sock, instance: host.backend.instance, protocol: 4, pid: 1 } };
    };
    const one = await start();
    const two = await start();
    let at: PaneHost | null = one.at;
    const link = new HostLink(async () => at);
    expect(link.write("p1", "x")).toBe(false);
    const heard: (HostEvent | boolean)[] = [];
    link.onEvent((e) => heard.push(e));
    link.onStatus((up) => heard.push(up));
    expect(await link.ready()).toBe(true);
    link.follow(["p1"]);
    await until("the terminal followed", () => heard.length === 2);
    one.pty.output("hi");
    await until("the output", () => heard.length === 3);
    expect(heard).toEqual([true, { ev: "followed", running: [{ id: "p1", blank: true }] }, { ev: "data", t: "p1", d: "hi", s: 2 }]);
    expect(link.write("p1", "k")).toBe(true);
    await until("the key", () => one.pty.written.includes("k"));
    expect(await link.snapshot("p1")).toMatchObject({ data: "hi", seq: 2 });
    // The core moved to another host while this one still answers; then that one stops.
    at = two.at;
    link.coreConnected();
    await until("the other host", () => heard.filter((h) => h === true).length === 2);
    expect(heard.filter((h) => typeof h === "boolean")).toEqual([true, false, true]);
    at = one.at;
    await two.host.close();
    await until("the first again", () => heard.filter((h) => h === true).length === 3);
    link.close();
    await one.host.close();
  });

  it("stays down without viewers, with another instance's host, or one that refuses", async () => {
    const asks: string[] = [];
    const sock = path.join(dir(), "h.sock");
    let reply: object = { r: { protocol: 4, instance: "other", pid: 1, methods: [] } };
    const server = await listen(sock, (c) => {
      c.setEncoding("utf8");
      c.on("error", () => {});
      c.on("data", lineSplitter((l) => (asks.push(JSON.parse(l).m), c.write(JSON.stringify({ id: 0, ...reply }) + "\n"))));
    });
    let at: PaneHost | null = null; // terminals in the core, or a host from before viewers
    const link = new HostLink(async () => at);
    const ups: boolean[] = [];
    link.onStatus((up) => ups.push(up));
    expect(await link.ready()).toBe(false);
    expect(asks).toEqual([]);
    at = { socket: sock, instance: "mine", protocol: 4, pid: 1 };
    link.coreConnected();
    expect(await link.ready()).toBe(false);
    reply = { e: "say hello first" };
    link.coreConnected();
    expect(await link.ready()).toBe(false);
    expect(asks.length).toBeGreaterThanOrEqual(2);
    expect(ups).toEqual([]);
    link.close();
    server.close();
  });
});
