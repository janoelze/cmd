// A raw client of the PTY host for tests: says what it is told, keeps what it hears in wire order.
import net from "node:net";
import { lineSplitter } from "@cmd/protocol";

export interface Heard {
  /** Not heard: where a snapshot was asked for, from when a view holds output back. */
  asked?: true;
  id?: number;
  r?: any;
  e?: string;
  ev?: string;
  t?: string;
  d?: string;
  s?: number;
  c?: number | null;
}

export async function hostClient(sock: string) {
  const conn = net.createConnection(sock);
  conn.setEncoding("utf8");
  conn.on("error", () => {});
  const heard: Heard[] = [];
  const waits = new Map<number, (m: Heard) => void>();
  let id = 0;
  conn.on(
    "data",
    lineSplitter((l) => {
      const m = JSON.parse(l) as Heard;
      heard.push(m);
      if (m.id !== undefined) waits.get(m.id)?.(m);
    }),
  );
  await new Promise<void>((r) => conn.once("connect", () => r()));
  const ask = (m: string, p: object = {}) =>
    new Promise<any>((resolve, reject) => {
      if (m === "snapshot") heard.push({ asked: true });
      waits.set(++id, (a) => (a.e !== undefined ? reject(new Error(a.e)) : resolve(a.r)));
      conn.write(JSON.stringify({ id, m, p }) + "\n");
    });
  return {
    conn,
    heard,
    ask,
    tell: (m: string, p: object) => void conn.write(JSON.stringify({ m, p }) + "\n"),
    /** The output heard for a terminal. */
    text: (t = "p1") => heard.filter((m) => m.ev === "data" && m.t === t).map((m) => m.d).join(""),
    events: (t = "p1") => heard.filter((m) => m.ev && m.ev !== "data" && (m.t ?? t) === t).map((m) => m.ev),
  };
}

export const term = (id = "p1") => ({ id, shell: "zsh", args: [], cwd: "/", cols: 80, rows: 24, env: {}, scrollback: 5000 });
