// The Cockpit's monitors (docs/64, Monitors): what it set itself with `watch` to wake up on, so
// it acts while nobody looks: a time (after, every), any agent's state, a command ending, a
// terminal printing something, a new event in the log, what it started reporting back. Kept in
// cmd's database (cockpit_monitors), reloaded at startup. A fire goes to the service as a row
// and news with the monitor's note; fires that come together go as one batch, so one turn.
// The budget is here too: monitors and news may start at most `cockpit.wakeups` turns an hour,
// and none once the day's `cockpit.budget` tokens are used; past either, what they bring waits
// (the person told once), and goes when the budget allows again or with their next message.
// An `every` with a workspace fires only when something happened there since its last fire.

import type { DatabaseSync } from "node:sqlite";
import type { Agent, AgentState, CockpitHold, CockpitMonitor, CockpitMonitors, DataEvent, DataQuery, MonitorTrigger, Pane, PaneId, WorkspaceId } from "@cmd/protocol";
import { COCKPIT_TITLE } from "@cmd/protocol";
import { matchesQuery } from "../data/match.ts";
import { stripAnsi } from "../terminals/commands.ts";
import { isQuiet } from "../tools/access.ts";
import { agentIn, num, str, windowName, windowOf, type Input, type ToolContext } from "../tools/kit.ts";
import { agentName, workDay } from "./brief.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
/** An `every` monitor's shortest period. */
export const EVERY_MIN_MS = 5 * MIN;
/** A monitor ends a day after it was set unless told otherwise; never later than a week. */
const UNTIL_MS = 24 * HOUR;
const UNTIL_MAX_MS = 7 * 24 * HOUR;
/** Fires this close together go into one turn. */
const GATHER_MS = 300;
const STATES: AgentState[] = ["done", "needs_input", "failed", "idle", "working", "exited"];

/** A fire: the monitor, what fired it in people's words, and what the model is told. */
export interface Fire {
  monitor: CockpitMonitor;
  fired: string;
  detail: string;
}

/** A turn's spend: when, its tokens, and whether news or a monitor started it (a wake-up). */
export interface Spend {
  at: number;
  tokens: number;
  woke: boolean;
}

export interface MonitorDeps {
  db: DatabaseSync | null;
  now(): number;
  /** cockpit.wakeups and cockpit.budget. */
  limits(): { wakeups: number; tokens: number };
  agent(id: string): Agent | null;
  pane(id: PaneId): Pane | null;
  /** What a terminal shows now (text already on it counts for `prints`). */
  screen(id: PaneId): Promise<string>;
  workspaceName(id: WorkspaceId): string;
  /** Full-text match of an event (the data service's index). */
  textMatches(seq: number, expression: string): boolean;
  /** A batch of fires, for the conversation. */
  fire(fires: Fire[]): void;
  /** Monitors hold their news: tell the person (once per hold). */
  held(text: string): void;
  /** The budget allows again: start a turn for what waited. */
  resume(): void;
  /** Monitors or the budget changed (cockpit.changed). */
  changed(m: CockpitMonitors): void;
  /** News waiting for a turn (the conversation's). */
  waiting(): number;
  /** The day's turns so far, read back at startup (cockpit.turn events). */
  spent?(): Spend[];
  /** Fires gather this long into one batch (tests: 0). */
  gatherMs?: number;
}

const uniq = <T>(xs: T[]) => [...new Set(xs)];
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const span = (ms: number) => (ms % HOUR === 0 ? plural(ms / HOUR, "hour") : plural(Math.round(ms / MIN), "min").replace(/mins$/, "min"));
const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const STATE_WORDS: Record<string, string> = { needs_input: "needs input", done: "done", failed: "failed", idle: "idle", working: "working", exited: "exited" };

export class Monitors {
  #d: MonitorDeps;
  #all = new Map<string, CockpitMonitor>();
  /** Per agent monitor, the state last seen (a fire is a change into a state). */
  #lastState = new Map<string, AgentState>();
  /** Per output monitor, what the terminal printed since (kept short). */
  #seen = new Map<string, string>();
  /** Per timer with a workspace, events there since its last fire. */
  #activity = new Map<string, number>();
  #pending: Fire[] = [];
  #flush: NodeJS.Timeout | null = null;
  #wakes: number[] = [];
  #tokens: Spend[] = [];
  #hold: CockpitHold = null;
  /** Ids without a database (tests). */
  #n = 0;

  constructor(d: MonitorDeps) {
    this.#d = d;
    d.db?.exec(`CREATE TABLE IF NOT EXISTS cockpit_monitors (n INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT NOT NULL)`);
  }

  /** Read the monitors and the day's spend back (the feature's startup job). */
  load(): void {
    for (const row of (this.#d.db?.prepare("SELECT n, json FROM cockpit_monitors").all() ?? []) as { n: number; json: string }[]) {
      try {
        const m = { ...(JSON.parse(row.json) as CockpitMonitor), id: `m${row.n}` };
        this.#all.set(m.id, m);
        this.#arm(m, true);
      } catch {
        // a row from a later version: left alone
      }
    }
    for (const s of this.#d.spent?.() ?? []) this.spend(s);
    this.tick();
    this.#changed();
  }

  list(): CockpitMonitors {
    const now = this.#d.now();
    const limits = this.#d.limits();
    return {
      monitors: [...this.#all.values()].sort((a, b) => (a.next ?? Infinity) - (b.next ?? Infinity) || a.at - b.at),
      wakeups: { used: this.#wakes.filter((t) => t > now - HOUR).length, limit: limits.wakeups },
      tokens: { used: this.#today(now), limit: limits.tokens },
      hold: this.#hold,
      waiting: this.#hold ? this.#d.waiting() : 0,
    };
  }

  // ── setting and ending ─────────────────────────────────

  add(m: Omit<CockpitMonitor, "id" | "fired" | "lastFiredAt">): CockpitMonitor {
    const r = this.#d.db?.prepare("INSERT INTO cockpit_monitors (json) VALUES ('{}')").run();
    const id = `m${r ? Number(r.lastInsertRowid) : ++this.#n}`;
    const monitor: CockpitMonitor = { ...m, id, fired: 0, lastFiredAt: null };
    this.#all.set(id, monitor);
    this.#arm(monitor, false);
    this.#save(monitor);
    this.#changed();
    return monitor;
  }

  /** Stop a monitor; false when there was none. */
  cancel(id: string): boolean {
    if (!this.#end(id)) return false;
    this.#changed();
    return true;
  }

  #end(id: string): boolean {
    if (!this.#all.delete(id)) return false;
    this.#lastState.delete(id);
    this.#seen.delete(id);
    this.#activity.delete(id);
    this.#d.db?.prepare("DELETE FROM cockpit_monitors WHERE n = ?").run(Number(id.slice(1)));
    return true;
  }

  #save(m: CockpitMonitor): void {
    const { id: _id, ...rest } = m;
    this.#d.db?.prepare("UPDATE cockpit_monitors SET json = ? WHERE n = ?").run(JSON.stringify(rest), Number(m.id.slice(1)));
  }

  /** What a monitor tracks while it lives; `loaded`: read back after a restart (anything may have happened meanwhile). */
  #arm(m: CockpitMonitor, loaded: boolean): void {
    const t = m.trigger;
    if (t.kind === "agent") {
      const a = this.#d.agent(t.agentId);
      if (a) this.#lastState.set(m.id, a.state);
    }
    if (t.kind === "timer" && t.every && t.workspaceId) this.#activity.set(m.id, loaded ? 1 : 0);
    if (t.kind === "output") {
      this.#seen.set(m.id, "");
      // Already on its screen counts, as for pane.waitFor.
      void this.#d.screen(t.paneId).then((s) => this.#all.has(m.id) && s.includes(t.text) && this.#fire(m, `${this.#paneName(t.paneId)} printed “${short(t.text, 40)}”`, `it shows “${t.text}”`), () => {});
    }
  }

  // ── what happens ───────────────────────────────────────

  /** Every few seconds: timers due, monitors past their end, a hold the budget lifted. */
  tick(): void {
    const now = this.#d.now();
    let changed = false;
    for (const m of [...this.#all.values()]) {
      if (now >= m.until) {
        changed = this.#end(m.id) || changed;
        continue;
      }
      if (m.trigger.kind !== "timer" || m.next === null || now < m.next) continue;
      const t = m.trigger;
      if (t.every) {
        m.next = Math.max(m.next + t.every, now + 1);
        // Nothing happened in its workspace since its last fire: no wake-up for nothing.
        if (t.workspaceId && !this.#activity.get(m.id)) {
          this.#save(m);
          changed = true;
          continue;
        }
        this.#activity.set(m.id, 0);
      } else m.next = null;
      this.#fire(m, t.every ? `every ${span(t.every)}` : `${span(t.after ?? 0)} passed`, t.every ? `its time came round (every ${span(t.every)})` : "its time came");
    }
    if (this.#hold && this.#allows(now) === null) {
      this.#hold = null;
      changed = true;
      this.#d.resume();
    }
    if (changed) this.#changed();
  }

  agentChanged(a: Agent): void {
    for (const m of this.#all.values()) {
      if (m.trigger.kind !== "agent" || m.trigger.agentId !== a.id) continue;
      const was = this.#lastState.get(m.id);
      this.#lastState.set(m.id, a.state);
      if (was === a.state || (!m.trigger.states.includes(a.state) && a.state !== "exited")) continue;
      const doing = a.state === "needs_input" ? a.detail ?? a.lastMessage : a.lastMessage;
      this.#fire(m, `${agentName(a)} ${a.state === "exited" ? "ended" : `is ${STATE_WORDS[a.state] ?? a.state}`}`, `${agentName(a)} is ${a.state}${doing ? `: ${short(doing.replace(/\s+/g, " "), 300)}` : ""}`);
      if (a.state === "exited") this.#end(m.id);
    }
  }

  commandEnded(paneId: PaneId, exitCode: number | null): void {
    for (const m of this.#all.values()) {
      if (m.trigger.kind !== "command" || m.trigger.paneId !== paneId) continue;
      const how = exitCode === null || exitCode === 0 ? "ended" : `failed (status ${exitCode})`;
      this.#fire(m, `The command in ${this.#paneName(paneId)} ${how}`, `the command ${how}; read the terminal for its output`);
    }
  }

  output(paneId: PaneId, data: string): void {
    for (const m of this.#all.values()) {
      if (m.trigger.kind !== "output" || m.trigger.paneId !== paneId) continue;
      const text = m.trigger.text;
      const seen = ((this.#seen.get(m.id) ?? "") + stripAnsi(data)).slice(-(text.length + 8192));
      this.#seen.set(m.id, seen);
      if (seen.includes(text)) {
        this.#seen.set(m.id, "");
        this.#fire(m, `${this.#paneName(paneId)} printed “${short(text, 40)}”`, `it printed “${text}”`);
      }
    }
  }

  /** A terminal closed: what waited on it fires once more, and ends. */
  paneRemoved(paneId: PaneId): void {
    for (const m of [...this.#all.values()]) {
      const t = m.trigger;
      if ((t.kind !== "command" && t.kind !== "output") || t.paneId !== paneId) continue;
      this.#fire(m, "Its terminal closed", "its terminal closed");
      this.#end(m.id);
    }
  }

  /** A new event in the log: event monitors, and activity for `every` monitors with a workspace. Never the Cockpit's own steps. */
  event(e: DataEvent): void {
    if (e.type.startsWith("cockpit.") || (e.type === "tool.call" && (e.data as { caller?: string }).caller === COCKPIT_TITLE)) return;
    for (const m of this.#all.values()) {
      const t = m.trigger;
      if (t.kind === "timer" && t.every && t.workspaceId && e.workspaceId === t.workspaceId && !isQuiet(e.type)) this.#activity.set(m.id, (this.#activity.get(m.id) ?? 0) + 1);
      if (t.kind !== "event" || !matchesQuery(t.query, e, (seq, expr) => this.#d.textMatches(seq, expr))) continue;
      if (t.failed && !(e.type === "command" && typeof (e.data as { exitCode?: unknown }).exitCode === "number" && (e.data as { exitCode: number }).exitCode !== 0)) continue;
      const where = e.workspaceId ? ` in ${this.#d.workspaceName(e.workspaceId)}` : "";
      this.#fire(m, `${e.type}${where}: ${short((e.text ?? "").replace(/\s+/g, " "), 60)}`, `${e.type}${where} at ${new Date(e.at).toTimeString().slice(0, 5)}: ${short((e.text ?? "").replace(/\s+/g, " "), 300)}`);
    }
  }

  /** What the Cockpit started reported back (its news): a `reports` monitor takes it, with its note. True when one did. */
  reported(paneId: PaneId | null, line: string, text: string): boolean {
    const takers = [...this.#all.values()].filter((m) => m.trigger.kind === "reports" && (!m.trigger.paneId || m.trigger.paneId === paneId));
    for (const m of takers) this.#fire(m, line.replace(/\.$/, ""), text);
    return takers.length > 0;
  }

  #fire(m: CockpitMonitor, fired: string, detail: string): void {
    if (!this.#all.has(m.id)) return;
    m.fired++;
    m.lastFiredAt = this.#d.now();
    if (m.times !== null && m.fired >= m.times) this.#end(m.id);
    else this.#save(m);
    this.#pending.push({ monitor: { ...m }, fired, detail });
    const ms = this.#d.gatherMs ?? GATHER_MS;
    if (ms <= 0) this.#deliver();
    else this.#flush ??= setTimeout(() => this.#deliver(), ms);
  }

  #deliver(): void {
    if (this.#flush) clearTimeout(this.#flush);
    this.#flush = null;
    const fires = this.#pending.splice(0);
    if (fires.length) this.#d.fire(fires);
    this.#changed();
  }

  // ── the budget ─────────────────────────────────────────

  /** May news or a monitor start a turn now? Counts it when yes; when no, holds (telling the person once). */
  wake(): boolean {
    const now = this.#d.now();
    const why = this.#allows(now);
    if (why === null) {
      this.#wakes.push(now);
      this.#hold = null;
      this.#changed();
      return true;
    }
    const until = why === "wakeups" ? (this.#wakes.filter((t) => t > now - HOUR)[0] ?? now) + HOUR : workDay(new Date(now)) + 24 * HOUR + 4 * HOUR;
    if (this.#hold?.why !== why) {
      const limits = this.#d.limits();
      this.#d.held(
        why === "wakeups"
          ? `Monitors wait: ${plural(limits.wakeups, "wake-up")} this hour already. What they bring goes at ${new Date(until).toTimeString().slice(0, 5)}, or with your next message.`
          : `Monitors wait: today's ${limits.tokens.toLocaleString("en-US")} tokens are used. What they bring goes with your next message; the limit is in Settings → Cockpit.`,
      );
    }
    this.#hold = { why, until };
    this.#changed();
    return false;
  }

  /** A turn ended: its tokens count against the day (`woke`: only for turns read back at startup; live ones were counted by wake). */
  spend(s: Spend): void {
    this.#tokens.push(s);
    if (s.woke && !this.#wakes.includes(s.at)) this.#wakes.push(s.at);
    const day = workDay(new Date(this.#d.now()));
    this.#tokens = this.#tokens.filter((x) => x.at >= day);
    this.#wakes = this.#wakes.filter((t) => t > this.#d.now() - HOUR).sort((a, b) => a - b);
    this.#changed();
  }

  #today(now: number): number {
    const day = workDay(new Date(now));
    return this.#tokens.reduce((n, s) => (s.at >= day ? n + s.tokens : n), 0);
  }

  /** null: a wake-up may start a turn; else what stops it. */
  #allows(now: number): "wakeups" | "tokens" | null {
    const limits = this.#d.limits();
    if (this.#today(now) >= limits.tokens) return "tokens";
    if (this.#wakes.filter((t) => t > now - HOUR).length >= limits.wakeups) return "wakeups";
    return null;
  }

  #changed(): void {
    this.#d.changed(this.list());
  }

  #paneName(id: PaneId): string {
    const p = this.#d.pane(id);
    const a = p?.agentId ? this.#d.agent(p.agentId) : null;
    return a ? agentName(a) : p ? `the terminal “${p.title}”` : "a closed terminal";
  }

  dispose(): void {
    if (this.#flush) clearTimeout(this.#flush);
  }
}

// ── `watch` ──────────────────────────────────────────────

/** A time from the model: minutes, or a date and time (ISO 8601). */
function untilOf(v: unknown, now: number): number {
  if (v === undefined || v === null || v === "") return now + UNTIL_MS;
  const t = typeof v === "number" ? now + v * MIN : Date.parse(String(v));
  if (!Number.isFinite(t) || t <= now) throw new Error("until is minutes from now, or a date and time to come (ISO 8601)");
  return Math.min(t, now + UNTIL_MAX_MS);
}

/** `watch` create's input as a monitor: its trigger, in words, where. Throws a message the model can act on. */
export async function monitorOf(i: Input, b: ToolContext, now: number): Promise<Omit<CockpitMonitor, "id" | "fired" | "lastFiredAt">> {
  const note = str(i.note)?.trim();
  if (!note) throw new Error("give the monitor a note: what to do when it fires");
  const given = ["after", "every", "agent", "ends", "prints", "types", "matching", "reports"].filter((k) => i[k] !== undefined && i[k] !== false && i[k] !== "");
  const kinds = uniq(given.map((k) => (k === "after" || k === "every" ? "timer" : k === "types" || k === "matching" ? "event" : k)));
  if (kinds.length !== 1) throw new Error(kinds.length ? `one trigger per monitor, not ${kinds.join(" and ")}` : "say what to wait for: after, every, agent, ends, prints, types/matching or reports");
  const ws = b.unscoped ? null : b.workspace();
  let trigger: MonitorTrigger;
  let label: string;
  let next: number | null = null;
  let workspaceId: WorkspaceId | null = ws?.id ?? null;
  const kind = kinds[0]!;
  if (kind === "timer") {
    if (i.after !== undefined && i.every !== undefined) throw new Error("after or every, not both");
    if (i.every !== undefined) {
      const every = Math.max(num(i.every, 0, 7 * 24 * 60) * MIN, EVERY_MIN_MS);
      trigger = { kind: "timer", every, workspaceId: ws?.id ?? null };
      next = now + every;
      label = `Every ${span(every)}${ws ? ` in ${ws.name}, when something happened` : ""}`;
    } else {
      const after = Math.max(num(i.after, 0, 7 * 24 * 60) * MIN, MIN);
      trigger = { kind: "timer", after, workspaceId: ws?.id ?? null };
      next = now + after;
      label = `In ${span(after)}`;
    }
  } else if (kind === "agent") {
    const agent = await agentOf(b, i.agent);
    const states = (Array.isArray(i.states) ? i.states : ["done", "needs_input", "failed"]).filter((s): s is AgentState => STATES.includes(s as AgentState));
    if (!states.length) throw new Error(`states are ${STATES.join(", ")}`);
    if (states.includes(agent.state)) throw new Error(`${agentName(agent)} is ${STATE_WORDS[agent.state]} already: read it instead`);
    trigger = { kind: "agent", agentId: agent.id, states };
    workspaceId = agent.workspaceId;
    label = `${agentName(agent)} ${states.map((s) => STATE_WORDS[s]).join(" or ")}`;
  } else if (kind === "ends" || kind === "prints") {
    const w = await windowOf(b, kind === "ends" ? i.ends : i.ref);
    if (w.kind !== "terminal") throw new Error(`${String(kind === "ends" ? i.ends : i.ref)} is not a terminal`);
    const agent = await agentIn(b, w);
    const who = agent ? agentName(agent) : windowName(w);
    workspaceId = w.workspaceId;
    if (kind === "ends") {
      trigger = { kind: "command", paneId: w.id };
      label = `The command in ${who} ends`;
    } else {
      const text = str(i.prints);
      if (!text || !i.ref) throw new Error("prints needs the text and the terminal's ref");
      trigger = { kind: "output", paneId: w.id, text };
      label = `${who} prints “${short(text, 40)}”`;
    }
  } else if (kind === "event") {
    const types = Array.isArray(i.types) ? i.types.filter((t): t is string => typeof t === "string") : undefined;
    const text = str(i.matching)?.trim() || undefined;
    const query: DataQuery = { ...(types?.length ? { types } : {}), ...(text ? { text } : {}), ...(ws ? { workspaceId: ws.id } : {}) };
    trigger = { kind: "event", query, ...(i.failed ? { failed: true } : {}) };
    label = `${i.failed ? "A failed " : "A new "}${types?.length ? types.join(" or ") : "event"}${text ? ` matching “${short(text, 30)}”` : ""}${ws ? ` in ${ws.name}` : ""}`;
  } else {
    const w = i.ref ? await windowOf(b, i.ref) : null;
    trigger = { kind: "reports", paneId: w?.id ?? null };
    label = w ? `${windowName(w)} reports back` : "What I started reports back";
  }
  const every = trigger.kind === "timer" && !!trigger.every;
  const times = i.times === undefined ? (every ? null : 1) : Math.max(1, Math.floor(num(i.times, 1, 1000)));
  return { trigger, label, note, workspaceId, at: now, until: untilOf(i.until, now), times, next };
}

/** An agent by its terminal's ref, or by its name (in the workspace given, else anywhere). */
async function agentOf(b: ToolContext, v: unknown): Promise<Agent> {
  const s = str(v)?.trim();
  if (!s) throw new Error("agent: its terminal's ref, or its name");
  if (/^w\d+$/.test(s)) {
    const a = await agentIn(b, await windowOf(b, s));
    if (!a) throw new Error(`${s} has no agent`);
    return a;
  }
  const ws = b.unscoped ? null : b.workspace();
  const all = (await b.call("agent.list", {})).filter((a) => a.state !== "exited" && (!ws || a.workspaceId === ws.id));
  const n = s.toLowerCase().replace(/^(claude|codex)\s+/, "").replace(/[“”"]/g, "");
  const found = all.filter((a) => a.name?.toLowerCase() === n);
  if (found.length === 1) return found[0]!;
  throw new Error(found.length ? `${found.length} agents are called “${s}”: give its terminal's ref` : `no agent called “${s}”${ws ? ` in ${ws.name}` : ""}: give its terminal's ref`);
}

/** `watch list`: the monitors in a line each. */
export function monitorsText(m: CockpitMonitors): string {
  if (!m.monitors.length) return "No monitors.";
  const lines = m.monitors.map((x) => `- ${x.id}: ${x.label}${x.next ? ` (next at ${new Date(x.next).toTimeString().slice(0, 5)})` : ""}; note: ${x.note}${x.times === null ? "" : `; fires ${plural(x.times - x.fired, "more time")}`}; ends ${new Date(x.until).toISOString().slice(0, 16).replace("T", " ")}`);
  const hold = m.hold ? `\nOn hold (${m.hold.why === "wakeups" ? "wake-ups this hour" : "today's tokens"}) until ${new Date(m.hold.until).toTimeString().slice(0, 5)}.` : "";
  return lines.join("\n") + hold;
}
