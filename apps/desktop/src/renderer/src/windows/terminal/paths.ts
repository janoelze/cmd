// This window's TerminalPath (path.ts), between the core, the PTY host and the xterm instances.

import { cmd } from "../../lib/bridge.ts";
import { countEvent } from "../../lib/perf.ts";
import { TerminalPath } from "./path.ts";
import { terminals } from "./terminals.ts";

export const paths = new TerminalPath({
  core: {
    write: (paneId, data) => cmd.call("pane.write", { paneId, data }),
    snapshot: (paneId) => cmd.call("pane.snapshot", { paneId }),
    typed: (paneId) => cmd.call("pane.typed", { paneId }),
    output: (on) => cmd.call("pane.outputEvents", { on }),
  },
  host: { ...cmd.host, onEvent: (fn) => cmd.host.onEvent((e) => (e.ev === "data" && countEvent("pane.output"), fn(e))) },
  screen: () => terminals,
});
