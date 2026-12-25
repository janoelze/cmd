// What a viewer says to the PTY host (packages/core/src/terminals/host.ts): a client that shows
// terminals without going through the core, so typing and output don't wait for the core's thread.
// It finds the host with pane.host, connects to the socket and says `view`; then it may follow
// terminals (their output comes to it), type into them and take snapshots. What exists, and at
// which size, stays the core's: the host refuses a viewer everything else.
//
// Newline-delimited JSON, like the core's side: { id?, m, p } out (no id: no reply), { id, r } or
// { id, e } back, and HostViewEvents in between. `s` counts a terminal's output in UTF-16 units
// from its start in the host; a snapshot says which it shows (`seq`), so an OutputGate
// (replay.ts) joins the two. It is not pane.output's seq: that one is the core's own count.

/**
 * The PTY host's messages' version. Bump it on any change, additions included (a method, a
 * field); a client uses an addition only with a host that has it, so a host of an older build
 * keeps its terminals. 2 retired node-pty 1.1.0, which leaked a pseudo-terminal per shell on
 * macOS (MIN_HOST in terminals/remote.ts keeps such hosts out); 3: hello says minCore and
 * methods; 4: viewers, and `s` on data events.
 */
export const HOST_PROTOCOL = 4;

/** Where the PTY host is, and which one it must be (pane.host): a `view` answer with another instance is another host's. */
export interface PaneHost {
  socket: string;
  instance: string;
  protocol: number;
  pid: number;
}

/** The core's side of it, part of Methods (rpc.ts). */
export interface PaneHostMethods {
  /**
   * Where a client on this Mac finds the PTY host. Null: terminals run in the core, or the host is
   * too old to have viewers. Ask again when the host's connection drops.
   */
  "pane.host": { params: {}; result: PaneHost | null };
}

/** The reply to `view`. */
export interface HostViewHello {
  protocol: number;
  instance: string;
  pid: number;
  /** What a viewer may ask (VIEW_METHODS of that build). */
  methods: string[];
}

export interface HostViewMethods {
  /** First: who is calling (HOST_PROTOCOL). Refused when the host can't serve it. */
  view: { params: { protocol: number }; result: HostViewHello };
  /** The terminals to get events for, instead of those before; `running`: which of them exist now. One that doesn't yet is announced (`spawn`). */
  follow: { params: { ids: string[] }; result: { running: string[] } };
  write: { params: { id: string; data: string }; result: null };
  snapshot: { params: { id: string; scrollback: number }; result: { data: string; cols: number; rows: number; seq: number } };
}

/** Events about the terminals a viewer follows. */
export type HostViewEvent =
  /** Output, `s` its end. */
  | { ev: "data"; t: string; d: string; s: number }
  /** The viewer fell behind and output was dropped: none comes until it asks for a snapshot of this terminal. */
  | { ev: "resync"; t: string }
  /** The terminal ended, after its last output. It stays followed. */
  | { ev: "exit"; t: string; c: number | null }
  /** A terminal started under this id (a resurrected pane): its count starts at 0, so start over from a snapshot. */
  | { ev: "spawn"; t: string }
  /** The host stops, its terminals with it. */
  | { ev: "bye" };
