// A Timer window's state and what it does with a patch, shared by both halves: the core half
// keeps the state (main.ts) and rings it (core/alarms.ts), the view half draws it (view/Timer.tsx).
// Plain functions of the state and the time, so tests give them any `now`.

/**
 * A countdown. `duration` (s) is what it counts from; running, `endsAt` is when it ends;
 * paused, `left` (s) is what is left; `rang` is when it last ended. The core half rings it,
 * so it ends on time in any workspace, app open or not.
 */
export interface TimerState {
  [key: string]: number | null;
  duration: number;
  endsAt: number | null;
  left: number | null;
  rang: number | null;
}

/** Seconds. 0 h 0 m 1 s to 24 h. */
export const clampDuration = (n: unknown, fallback: number) => (typeof n === "number" && Number.isFinite(n) ? Math.min(86_400, Math.max(1, Math.round(n))) : fallback);

/** "25 min", "1 h 30 min", "45 s". */
export function durationLabel(s: number): string {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : "", sec && !h ? `${sec} s` : ""].filter(Boolean).join(" ") || "0 s";
}

export const timerTitle = (s: TimerState) => `Timer · ${durationLabel(s.duration)}`;

/** A new timer: `duration` seconds (default 25 minutes), not running. */
export function createTimer(input: Record<string, unknown>): { state: TimerState; title: string } {
  const state: TimerState = { duration: clampDuration(input.duration, 25 * 60), endsAt: null, left: null, rang: null };
  return { state, title: timerTitle(state) };
}

/** Patches: { duration } sets it and stops; { action: "start" | "pause" | "reset" | "ring" }. */
export function updateTimer(state: TimerState, patch: Record<string, unknown>, now = Date.now()): { state: TimerState; title: string } {
  let s: TimerState = { ...state };
  if (patch.duration !== undefined) s = { duration: clampDuration(patch.duration, s.duration), endsAt: null, left: null, rang: null };
  switch (patch.action) {
    case "start":
      if (s.endsAt === null) s = { ...s, endsAt: now + (s.left ?? s.duration) * 1000, left: null, rang: null };
      break;
    case "pause":
      if (s.endsAt !== null) s = { ...s, left: Math.max(1, Math.ceil((s.endsAt - now) / 1000)), endsAt: null };
      break;
    case "reset":
      s = { ...s, endsAt: null, left: null, rang: null };
      break;
    case "ring":
      if (s.endsAt !== null && s.endsAt <= now + 1000) s = { ...s, endsAt: null, left: null, rang: now };
      break;
  }
  return { state: s, title: timerTitle(s) };
}

/** "25" (minutes), "1:30", "1:00:00", "90s", "2m", "1h 30m" → seconds; null if none of those. */
export function parseDuration(text: string): number | null {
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

/** 25:00, 1:05:00, 0:09. */
export function clock(s: number): string {
  const t = Math.max(0, Math.ceil(s));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** A window's state as a TimerState (what an older or hand-edited state lacks: its default). */
export function timerState(s: Record<string, unknown>): TimerState {
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  return { duration: num(s.duration) ?? 25 * 60, endsAt: num(s.endsAt), left: num(s.left), rang: num(s.rang) };
}
