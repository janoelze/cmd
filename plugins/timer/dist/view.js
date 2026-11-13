// src/view.tsx
import { defineView } from "@cmd/api/view";
import { reactView } from "@cmd/api/react";

// src/view/Timer.tsx
import { useEffect, useState } from "react";
import { useWindow } from "@cmd/api/react";
import { Dial, ToolbarButton, ToolbarSegmented, ToolbarSpacer, View, WindowToolbar } from "@cmd/api/ui";

// src/timer.ts
function parseDuration(text) {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(Number(t) * 60) || null;
  if (/^\d+(:\d{1,2}){1,2}$/.test(t)) {
    const parts = t.split(":").map(Number);
    if (parts.slice(1).some((n) => n >= 60)) return null;
    return parts.reduce((s, n) => s * 60 + n, 0) || null;
  }
  const m = t.match(/^(?:(\d+)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?\s*(?:(\d+)\s*s(?:ec(?:onds?)?)?)?$/);
  if (!m || !(m[1] || m[2] || m[3])) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) || null;
}
function clock(s) {
  const t = Math.max(0, Math.ceil(s));
  const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), sec = t % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}
function timerState(s) {
  const num = (v) => typeof v === "number" ? v : null;
  return { duration: num(s.duration) ?? 25 * 60, endsAt: num(s.endsAt), left: num(s.left), rang: num(s.rang) };
}

// src/view/Timer.tsx
import { jsx, jsxs } from "react/jsx-runtime";
var PRESETS = [5, 10, 15, 25, 45, 60];
var hhmm = (t) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
function TimerView() {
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
  const remaining = running ? Math.max(0, (endsAt - now) / 1e3) : paused ? left : rang ? 0 : duration;
  const caption = running ? `ends ${hhmm(endsAt)}` : paused ? "paused" : rang !== null ? `done at ${hhmm(rang)}` : void 0;
  useEffect(() => win.setStatus(caption ? { label: caption } : null), [win, caption]);
  useEffect(() => () => win.setStatus(null), [win]);
  return /* @__PURE__ */ jsx(
    Timer,
    {
      phase: running ? "running" : paused ? "paused" : rang ? "done" : "idle",
      duration,
      remaining,
      caption,
      onAction: (action) => void win.setState({ action }),
      onDuration: (seconds) => void win.setState({ duration: seconds })
    }
  );
}
function Timer(p) {
  const [editing, setEditing] = useState(null);
  const commit = () => {
    const s = editing === null ? null : parseDuration(editing);
    setEditing(null);
    if (s) p.onDuration(s);
  };
  const set = p.phase === "idle" || p.phase === "done";
  return /* @__PURE__ */ jsx(
    View,
    {
      toolbar: /* @__PURE__ */ jsxs(WindowToolbar, { label: "Timer", children: [
        set && /* @__PURE__ */ jsx(ToolbarSegmented, { label: "Duration", value: String(p.duration / 60), options: PRESETS.map((m) => ({ value: String(m), label: m < 60 ? `${m}m` : `${m / 60}h` })), onChange: (v) => p.onDuration(Number(v) * 60) }),
        /* @__PURE__ */ jsx(ToolbarSpacer, {}),
        (p.phase === "paused" || p.phase === "done") && /* @__PURE__ */ jsx(ToolbarButton, { icon: "arrow-counter-clockwise", label: "Reset", onClick: () => p.onAction("reset") }),
        p.phase === "running" ? /* @__PURE__ */ jsx(ToolbarButton, { icon: "pause", label: "Pause", showLabel: true, onClick: () => p.onAction("pause") }) : /* @__PURE__ */ jsx(ToolbarButton, { icon: "play", label: p.phase === "paused" ? "Resume" : p.phase === "done" ? "Start Again" : "Start", showLabel: true, tone: "accent", onClick: () => p.onAction("start") })
      ] }),
      children: /* @__PURE__ */ jsx(
        Dial,
        {
          label: "Time",
          value: clock(p.remaining),
          caption: p.caption,
          progress: p.phase === "running" || p.phase === "paused" ? p.remaining / p.duration : p.phase === "done" ? 1 : 0,
          tone: p.phase === "done" ? "needs" : p.phase === "paused" ? "dim" : "accent",
          onEdit: set ? () => setEditing(clock(p.duration)) : void 0,
          edit: editing === null ? void 0 : { text: editing, onChange: setEditing, onCommit: commit, onCancel: () => setEditing(null) }
        }
      )
    }
  );
}

// src/view.tsx
var view_default = defineView({
  activate(cmd) {
    const act = (id, action) => void cmd.windows.setState(id, { action });
    cmd.subscriptions.push(
      cmd.windows.registerView("timer", {
        mount: reactView(TimerView),
        describe: () => ({ kind: null }),
        menu: (w) => [
          { label: w.state.endsAt ? "Pause" : "Start", run: () => act(w.id, w.state.endsAt ? "pause" : "start") },
          { label: "Reset", run: () => act(w.id, "reset") }
        ]
      })
    );
  }
});
export {
  view_default as default
};
