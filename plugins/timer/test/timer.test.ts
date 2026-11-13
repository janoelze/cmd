// The Timer's state (timer.ts) and its alarms (core/alarms.ts), which ring on the wall clock:
// Node's timers stop while the Mac sleeps, so a check while a timer runs rings what's due after a wake.
import { afterEach, describe, expect, it, vi } from "vitest";
import { CHECK_MS, TimerAlarms } from "../src/core/alarms.ts";
import { clock, createTimer, durationLabel, parseDuration, updateTimer, type TimerState } from "../src/timer.ts";

afterEach(() => vi.useRealTimers());

describe("state", () => {
  const t0 = 1_000_000;
  const create = (duration?: number) => createTimer(duration === undefined ? {} : { duration });
  const update = updateTimer;

  it("starts, pauses, resumes and resets", () => {
    let s = create(60).state;
    expect(s).toEqual({ duration: 60, endsAt: null, left: null, rang: null });
    s = update(s, { action: "start" }, t0).state;
    expect(s.endsAt).toBe(t0 + 60_000);
    s = update(s, { action: "pause" }, t0 + 20_000).state;
    expect(s).toMatchObject({ endsAt: null, left: 40 });
    s = update(s, { action: "start" }, t0 + 100_000).state;
    expect(s).toMatchObject({ endsAt: t0 + 140_000, left: null });
    s = update(s, { action: "reset" }, t0 + 101_000).state;
    expect(s).toEqual({ duration: 60, endsAt: null, left: null, rang: null });
  });

  it("rings only when its time is up, and a new duration stops it", () => {
    let s = update(create(60).state, { action: "start" }, t0).state;
    expect(update(s, { action: "ring" }, t0 + 30_000).state.rang).toBeNull();
    s = update(s, { action: "ring" }, t0 + 60_000).state;
    expect(s).toMatchObject({ endsAt: null, rang: t0 + 60_000 });
    const r = update(s, { duration: 300 }, t0);
    expect(r.state).toEqual({ duration: 300, endsAt: null, left: null, rang: null });
    expect(r.title).toBe("Timer · 5 min");
  });

  it("defaults to 25 min and clamps durations", () => {
    expect(create().state.duration).toBe(1500);
    expect(create(0).state.duration).toBe(1);
    expect(create(1e9).state.duration).toBe(86_400);
  });

  it("labels durations, reads typed ones and shows the time left", () => {
    expect(durationLabel(45)).toBe("45 s");
    expect(durationLabel(1500)).toBe("25 min");
    expect(durationLabel(5400)).toBe("1 h 30 min");
    expect(["10", "1:30", "1:00:00", "90s", "2m", "1h 30m", "x", "1:75"].map(parseDuration)).toEqual([600, 90, 3600, 90, 120, 5400, null, null]);
    expect([1500, 3900, 9, 0].map(clock)).toEqual(["25:00", "1:05:00", "0:09", "0:00"]);
  });
});

describe("alarms", () => {
  /** Alarms whose rings are recorded, and the timer "t1" running for `ms` from now. */
  function alarms() {
    const rung: { title: string; body: string }[] = [];
    const a = new TimerAlarms((_id, s, body) => rung.push({ title: durationLabel(s.duration), body }));
    const state = (s: Partial<TimerState>): TimerState => ({ duration: 600, endsAt: null, left: null, rang: null, ...s });
    return { a, rung, run: (ms: number) => a.sync("t1", state({ endsAt: Date.now() + ms })) };
  }

  it("ring after a sleep within one check, once", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const { a, rung, run } = alarms();
    expect(vi.getTimerCount()).toBe(0); // no timer running: nothing armed, no check either
    run(10 * 60_000);
    expect(vi.getTimerCount()).toBe(2);
    // The Mac sleeps 11 minutes: the wall clock moves, Node's timers don't.
    vi.setSystemTime(Date.now() + 11 * 60_000);
    expect(rung).toEqual([]);
    vi.advanceTimersByTime(CHECK_MS);
    expect(rung).toHaveLength(1);
    vi.advanceTimersByTime(10 * 60_000);
    expect(rung).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0); // rung: the check stops with it
    a.close();
  });

  it("rings a long timer past setTimeout's limit, once, on time", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const { a, rung, run } = alarms();
    run(30 * 86400_000); // 30 days: over 2^31 ms
    vi.advanceTimersByTime(29 * 86400_000);
    expect(rung).toEqual([]);
    vi.advanceTimersByTime(86400_000);
    expect(rung.map((r) => r.body)).toEqual(["Time's up"]);
    a.close();
  });

  it("says when a timer ended if it rings late, and never rings one whose window went", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const late = alarms();
    late.run(60_000);
    vi.setSystemTime(Date.now() + 10 * 60_000); // asleep through it
    vi.advanceTimersByTime(CHECK_MS);
    expect(late.rung[0]?.body).toMatch(/^Ended at /);
    late.a.close();
    const gone = alarms();
    gone.run(60_000);
    gone.a.remove("t1");
    vi.advanceTimersByTime(10 * 60_000);
    expect(gone.rung).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    gone.a.close();
  });

  it("doesn't ring again for the same end while the ring is on its way", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const { a, rung, run } = alarms();
    const endsAt = Date.now() + 1000;
    run(1000);
    vi.advanceTimersByTime(1000);
    a.sync("t1", { duration: 600, endsAt, left: null, rang: null }); // a change that isn't the ring yet
    vi.advanceTimersByTime(CHECK_MS);
    expect(rung).toHaveLength(1);
    a.close();
  });
});
