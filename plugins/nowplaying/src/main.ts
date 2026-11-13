// Now Playing's core half: reads what the Mac is playing through the MediaRemote adapter
// (core/adapter.ts) while a Now Playing window is open, tells its views each change (event
// "changed"), and answers "get" (what is playing) and "control" (play/pause, skip, seek).

import { definePlugin, type Json } from "@cmd/api";
import { NowPlayingStream } from "./core/adapter.ts";
import type { Control } from "./nowplaying.ts";

/** Now Playing's window kind: the one it had before it was a plugin (package.json legacyKind). */
const KIND = "nowplaying";

export default definePlugin({
  activate(cmd) {
    const stream = new NowPlayingStream(cmd.plugin.path, cmd.log);
    stream.on("changed", (np) => cmd.rpc.emit("changed", np));
    const open = new Set<string>();
    const sync = () => (open.size ? stream.start() : stream.stop());
    cmd.subscriptions.push(
      cmd.windows.registerType("nowplaying", { create: () => ({ state: {}, title: "Now Playing" }), update: (state) => ({ state }) }),
      cmd.rpc.handle("get", () => stream.state),
      cmd.rpc.handle("control", async (p: Json) => {
        await stream.control((p ?? {}) as Control);
        return null;
      }),
      cmd.windows.onDidChange((c) => {
        if (c.type === "updated" && c.value.kind === KIND) open.add(c.value.id);
        else if (c.type === "removed") open.delete(c.id);
        sync();
      }),
      { dispose: () => stream.stop() },
    );
    void cmd.windows.list().then((ws) => {
      for (const w of ws) if (w.kind === KIND) open.add(w.id);
      sync();
    });
  },
});
