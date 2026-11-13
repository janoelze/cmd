// src/main.ts
import { definePlugin } from "@cmd/api";

// src/core/adapter.ts
import { execFile, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
var PERL = "/usr/bin/perl";
var COMMAND_IDS = { toggle: 2, next: 4, previous: 5, back15: 12, forward15: 13 };
var RETRY_MS = 1e3;
var RETRY_MAX = 6e4;
var MAX_LINE = 32 * 1024 * 1024;
function adapterPaths(pluginDir) {
  return { lib: path.join(pluginDir, "native/build/libmediaremote.dylib"), script: path.join(pluginDir, "native/mediaremote/run.pl") };
}
var available = (p) => process.platform === "darwin" && fs.existsSync(p.lib) && fs.existsSync(p.script);
function fromRaw(r) {
  const str = (k) => typeof r[k] === "string" && r[k] ? r[k] : null;
  const num = (k) => typeof r[k] === "number" && Number.isFinite(r[k]) ? r[k] : null;
  const title = str("title");
  const app = str("bundleIdentifier") ?? str("parentApplicationBundleIdentifier");
  if (!title || !app) return null;
  const duration = num("durationMicros"), elapsed = num("elapsedTimeMicros"), at = num("timestampEpochMicros");
  const art = str("artworkData"), mime = str("artworkMimeType") ?? "image/jpeg";
  return {
    app,
    title,
    artist: str("artist"),
    album: str("album"),
    playing: r.playing === true,
    duration: duration === null || duration <= 0 ? null : duration / 1e6,
    elapsed: elapsed === null ? null : elapsed / 1e6,
    at: at === null ? null : at / 1e3,
    rate: num("playbackRate") ?? 1,
    artwork: art ? `data:${mime};base64,${art}` : null
  };
}
function lines(fn, max) {
  let buf = "";
  return (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (line) fn(line);
    }
    if (buf.length > max) buf = "";
  };
}
var NowPlayingStream = class extends EventEmitter {
  #paths;
  #log;
  #child = null;
  #raw = {};
  #state = null;
  #wanted = false;
  #retry = null;
  #backoff = RETRY_MS;
  constructor(pluginDir, log) {
    super();
    this.#paths = adapterPaths(pluginDir);
    this.#log = log;
  }
  get state() {
    return this.#state;
  }
  start() {
    this.#wanted = true;
    if (!this.#child && !this.#retry) this.#spawn();
  }
  stop() {
    this.#wanted = false;
    if (this.#retry) clearTimeout(this.#retry), this.#retry = null;
    this.#child?.kill();
    this.#child = null;
  }
  #spawn() {
    if (!available(this.#paths)) return void this.#log.info("adapter not built; Now Playing stays empty");
    const env = { ...process.env, MEDIAREMOTEADAPTER_OPTION_micros: "", MEDIAREMOTEADAPTER_OPTION_debounce: "100" };
    const child = spawn(PERL, [this.#paths.script, this.#paths.lib, "stream"], { stdio: ["ignore", "pipe", "pipe"], env });
    this.#child = child;
    const started = Date.now();
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", lines((line) => this.#line(line), MAX_LINE));
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (d) => this.#log.warn("adapter:", d.trim().slice(0, 500)));
    child.on("error", (err) => this.#log.warn("adapter failed to start", { err: err.message }));
    child.on("exit", (code, signal) => {
      if (this.#child !== child) return;
      this.#child = null;
      if (!this.#wanted) return;
      this.#backoff = Date.now() - started > 3e4 ? RETRY_MS : Math.min(RETRY_MAX, this.#backoff * 2);
      this.#log.warn(`adapter exited (${signal ?? code}); again in ${this.#backoff} ms`);
      this.#retry = setTimeout(() => (this.#retry = null, this.#wanted && this.#spawn()), this.#backoff);
      this.#retry.unref();
    });
  }
  #line(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.type !== "data" || !msg.payload) return;
    if (msg.diff) {
      for (const [k, v] of Object.entries(msg.payload)) v === null ? delete this.#raw[k] : this.#raw[k] = v;
    } else this.#raw = { ...msg.payload };
    this.#state = fromRaw(this.#raw);
    this.emit("changed", this.#state);
  }
  /** Send a command (or a seek, in seconds) to what is playing; a short perl run each. */
  control(o) {
    if (!available(this.#paths)) return Promise.resolve();
    const args = o.seek !== void 0 ? ["seek", String(Math.max(0, Math.round(o.seek * 1e6)))] : o.command && o.command in COMMAND_IDS ? ["send", String(COMMAND_IDS[o.command])] : null;
    if (!args) return Promise.resolve();
    return new Promise((resolve) => execFile(PERL, [this.#paths.script, this.#paths.lib, ...args], { timeout: 5e3 }, (err) => (err && this.#log.warn("adapter command failed", { args, err: err.message }), resolve())));
  }
};

// src/main.ts
var KIND = "nowplaying";
var main_default = definePlugin({
  activate(cmd) {
    const stream = new NowPlayingStream(cmd.plugin.path, cmd.log);
    stream.on("changed", (np) => cmd.rpc.emit("changed", np));
    const open = /* @__PURE__ */ new Set();
    const sync = () => open.size ? stream.start() : stream.stop();
    cmd.subscriptions.push(
      cmd.windows.registerType("nowplaying", { create: () => ({ state: {}, title: "Now Playing" }), update: (state) => ({ state }) }),
      cmd.rpc.handle("get", () => stream.state),
      cmd.rpc.handle("control", async (p) => {
        await stream.control(p ?? {});
        return null;
      }),
      cmd.windows.onDidChange((c) => {
        if (c.type === "updated" && c.value.kind === KIND) open.add(c.value.id);
        else if (c.type === "removed") open.delete(c.id);
        sync();
      }),
      { dispose: () => stream.stop() }
    );
    void cmd.windows.list().then((ws) => {
      for (const w of ws) if (w.kind === KIND) open.add(w.id);
      sync();
    });
  }
});
export {
  main_default as default
};
