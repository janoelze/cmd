// The Timer's core half: the window type's state (timer.ts: duration, endsAt, left, rang) and its
// alarms (core/alarms.ts), which ring each timer when it ends, in any workspace, app open or not:
// the window is marked rung and an alarm notification goes out on it.

import { definePlugin, type Window } from "@cmd/api";
import { TimerAlarms } from "./core/alarms.ts";
import { createTimer, durationLabel, timerState, updateTimer, type TimerState } from "./timer.ts";

/** The Timer's window kind: the one it had before it was a plugin (package.json legacyKind). */
const KIND = "timer";

export default definePlugin({
  activate(cmd) {
    const alarms = new TimerAlarms((id, s, body) => {
      void (async () => {
        await cmd.windows.update(id, { action: "ring" });
        await cmd.notifications.notify({ title: `${durationLabel(s.duration)} timer · done`, body, window: id, alarm: true });
      })().catch((err: unknown) => cmd.log.warn(`couldn't ring timer ${id}`, err));
    });
    const sync = (w: Window) => w.kind === KIND && alarms.sync(w.id, timerState(w.state));
    cmd.subscriptions.push(
      cmd.windows.registerType<TimerState>("timer", {
        create: (input) => createTimer(input),
        update: (state, patch) => updateTimer(timerState(state), patch),
      }),
      cmd.windows.onDidChange((c) => (c.type === "updated" ? sync(c.value) : alarms.remove(c.id))),
      { dispose: () => alarms.close() },
    );
    // The timers that were running when cmd stopped (or this plugin was off): due ones ring now.
    void cmd.windows.list().then((ws) => ws.forEach(sync));
  },
});
