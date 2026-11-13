// src/main.ts
import { definePlugin } from "@cmd/api";

// src/core/alarms.ts
var MAX_WAIT = 2 ** 31 - 1;
var CHECK_MS = 15e3;
var unref = (t) => (t.unref?.(), t);
var TimerAlarms = class {
  #ring;
  #known = /* @__PURE__ */ new Map();
  /** The end each timer last rang for: its window may change again before the ring reaches it. */
  #rung = /* @__PURE__ */ new Map();
  #timers = /* @__PURE__ */ new Map();
  /** Runs only while a timer does. */
  #check = null;
  constructor(ring) {
    this.#ring = ring;
  }
  /** A Timer window as it is now (opened, changed, or found at start). */
  sync(id, s) {
    this.#known.set(id, s);
    const endsAt = s.endsAt;
    const cur = this.#timers.get(id);
    if (cur?.endsAt === endsAt) return;
    this.#clear(id);
    if (typeof endsAt !== "number" || this.#rung.get(id) === endsAt) return;
    const timer = unref(setTimeout(() => this.#fire(id, endsAt), Math.min(MAX_WAIT, Math.max(0, endsAt - Date.now()))));
    this.#timers.set(id, { endsAt, timer });
    this.#check ??= unref(
      setInterval(() => {
        for (const [tid, t] of [...this.#timers]) if (Date.now() >= t.endsAt) this.#fire(tid, t.endsAt);
      }, CHECK_MS)
    );
  }
  /** Its window closed. */
  remove(id) {
    this.#known.delete(id);
    this.#rung.delete(id);
    this.#clear(id);
  }
  #fire(id, endsAt) {
    this.#clear(id);
    const s = this.#known.get(id);
    if (!s || s.endsAt !== endsAt) return;
    if (endsAt > Date.now() + 1e3) return this.sync(id, s);
    const late = Date.now() - endsAt > 6e4;
    this.#rung.set(id, endsAt);
    this.#ring(id, s, late ? `Ended at ${new Date(endsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Time's up");
  }
  #clear(id) {
    const cur = this.#timers.get(id);
    if (cur) clearTimeout(cur.timer);
    this.#timers.delete(id);
    if (!this.#timers.size && this.#check) clearInterval(this.#check), this.#check = null;
  }
  close() {
    for (const id of [...this.#timers.keys()]) this.#clear(id);
    this.#known.clear();
    this.#rung.clear();
  }
};

// src/timer.ts
var clampDuration = (n, fallback) => typeof n === "number" && Number.isFinite(n) ? Math.min(86400, Math.max(1, Math.round(n))) : fallback;
function durationLabel(s) {
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : "", sec && !h ? `${sec} s` : ""].filter(Boolean).join(" ") || "0 s";
}
var timerTitle = (s) => `Timer \xB7 ${durationLabel(s.duration)}`;
function createTimer(input) {
  const state = { duration: clampDuration(input.duration, 25 * 60), endsAt: null, left: null, rang: null };
  return { state, title: timerTitle(state) };
}
function updateTimer(state, patch, now = Date.now()) {
  let s = { ...state };
  if (patch.duration !== void 0) s = { duration: clampDuration(patch.duration, s.duration), endsAt: null, left: null, rang: null };
  switch (patch.action) {
    case "start":
      if (s.endsAt === null) s = { ...s, endsAt: now + (s.left ?? s.duration) * 1e3, left: null, rang: null };
      break;
    case "pause":
      if (s.endsAt !== null) s = { ...s, left: Math.max(1, Math.ceil((s.endsAt - now) / 1e3)), endsAt: null };
      break;
    case "reset":
      s = { ...s, endsAt: null, left: null, rang: null };
      break;
    case "ring":
      if (s.endsAt !== null && s.endsAt <= now + 1e3) s = { ...s, endsAt: null, left: null, rang: now };
      break;
  }
  return { state: s, title: timerTitle(s) };
}
function timerState(s) {
  const num = (v) => typeof v === "number" ? v : null;
  return { duration: num(s.duration) ?? 25 * 60, endsAt: num(s.endsAt), left: num(s.left), rang: num(s.rang) };
}

// src/main.ts
var KIND = "timer";
var main_default = definePlugin({
  activate(cmd) {
    const alarms = new TimerAlarms((id, s, body) => {
      void (async () => {
        await cmd.windows.update(id, { action: "ring" });
        await cmd.notifications.notify({ title: `${durationLabel(s.duration)} timer \xB7 done`, body, window: id, alarm: true });
      })().catch((err) => cmd.log.warn(`couldn't ring timer ${id}`, err));
    });
    const sync = (w) => w.kind === KIND && alarms.sync(w.id, timerState(w.state));
    cmd.subscriptions.push(
      cmd.windows.registerType("timer", {
        create: (input) => createTimer(input),
        update: (state, patch) => updateTimer(timerState(state), patch)
      }),
      cmd.windows.onDidChange((c) => c.type === "updated" ? sync(c.value) : alarms.remove(c.id)),
      { dispose: () => alarms.close() }
    );
    void cmd.windows.list().then((ws) => ws.forEach(sync));
  }
});
export {
  main_default as default
};
