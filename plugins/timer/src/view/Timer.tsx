// The Timer window: the time left, large, in a ring that empties as it runs (Dial), and in the
// toolbar the presets and Start / Pause / Reset. Click the time to type one ("10", "1:30", "90s",
// "1h"). Its state is the core half's (main.ts), which rings it; here it is only drawn.

import { useEffect, useState } from "react";
import { useWindow } from "@cmd/api/react";
import { Dial, ToolbarButton, ToolbarSegmented, ToolbarSpacer, View, WindowToolbar } from "@cmd/api/ui";
import { clock, parseDuration, timerState } from "../timer.ts";

const PRESETS = [5, 10, 15, 25, 45, 60];

const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function TimerView() {
  const win = useWindow();
  const { duration, endsAt, left, rang } = timerState(win.state);
  const running = endsAt !== null;
  const paused = !running && left !== null;

  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [running]);

  const remaining = running ? Math.max(0, (endsAt - now) / 1000) : paused ? left : rang ? 0 : duration;
  const caption = running ? `ends ${hhmm(endsAt)}` : paused ? "paused" : rang !== null ? `done at ${hhmm(rang)}` : undefined;

  useEffect(() => win.setStatus(caption ? { label: caption } : null), [win, caption]);
  useEffect(() => () => win.setStatus(null), [win]);

  return (
    <Timer
      phase={running ? "running" : paused ? "paused" : rang ? "done" : "idle"}
      duration={duration}
      remaining={remaining}
      caption={caption}
      onAction={(action) => void win.setState({ action })}
      onDuration={(seconds) => void win.setState({ duration: seconds })}
    />
  );
}

/** The timer, drawn. */
export function Timer(p: { phase: "idle" | "running" | "paused" | "done"; duration: number; remaining: number; caption?: string; onAction: (a: "start" | "pause" | "reset") => void; onDuration: (seconds: number) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const commit = () => {
    const s = editing === null ? null : parseDuration(editing);
    setEditing(null);
    if (s) p.onDuration(s);
  };
  const set = p.phase === "idle" || p.phase === "done";
  return (
    <View
      toolbar={
        <WindowToolbar label="Timer">
          {set && <ToolbarSegmented label="Duration" value={String(p.duration / 60)} options={PRESETS.map((m) => ({ value: String(m), label: m < 60 ? `${m}m` : `${m / 60}h` }))} onChange={(v) => p.onDuration(Number(v) * 60)} />}
          <ToolbarSpacer />
          {(p.phase === "paused" || p.phase === "done") && <ToolbarButton icon="arrow-counter-clockwise" label="Reset" onClick={() => p.onAction("reset")} />}
          {p.phase === "running" ? (
            <ToolbarButton icon="pause" label="Pause" showLabel onClick={() => p.onAction("pause")} />
          ) : (
            <ToolbarButton icon="play" label={p.phase === "paused" ? "Resume" : p.phase === "done" ? "Start Again" : "Start"} showLabel tone="accent" onClick={() => p.onAction("start")} />
          )}
        </WindowToolbar>
      }
    >
      <Dial
        label="Time"
        value={clock(p.remaining)}
        caption={p.caption}
        // Set: only the track; running, the ring empties; done, full in the needs tone.
        progress={p.phase === "running" || p.phase === "paused" ? p.remaining / p.duration : p.phase === "done" ? 1 : 0}
        tone={p.phase === "done" ? "needs" : p.phase === "paused" ? "dim" : "accent"}
        onEdit={set ? () => setEditing(clock(p.duration)) : undefined}
        edit={editing === null ? undefined : { text: editing, onChange: setEditing, onCommit: commit, onCancel: () => setEditing(null) }}
      />
    </View>
  );
}
