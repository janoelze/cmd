// The app page's line to the PTY host (apps/desktop/src/preload/host.ts) against a real host
// (core's): here because it takes both. What the page does with it: apps/desktop/test/terminal-path.test.ts.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { HostLink, type HostEvent } from "../apps/desktop/src/preload/host.ts";
import { fakeFactory } from "../packages/core/test/fake-pty.ts";
import { hostClient, term } from "../packages/core/test/host-client.ts";
import { PtyHost } from "../packages/core/src/terminals/host.ts";
import { lineSplitter, type PaneHost } from "../packages/protocol/src/index.ts";
import { until } from "./system.ts";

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
