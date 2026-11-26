// The Cockpit's conversation (docs/64): one, global, owned by the core, so hiding the window
// or quitting the app doesn't stop a turn. Ported from the Operator's (operator/service.ts):
// a turn is one ai.agent run over the whole history; each tool call is an item the chat shows,
// waits for the person when it must (tools/approvals.ts) and goes through TOOL_ACCESS. Unlike
// the Operator it has no workspace: each call acts in the workspace it names or of the window
// it acts on (tools/kit.ts, scoped), and approvals are that workspace's. Each turn carries the
// direction in force (direction.ts), the global brief or what changed in it (brief.ts) and the
// news of what it started. Kept in cmd's database (store.ts).

import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { approvalLabel, COCKPIT_TITLE } from "@cmd/protocol";
import type { Agent, AgentId, AgentState, CockpitConversation, CockpitEvent, CockpitItem, CockpitPast, DirectionEntry, Method, NewDataEvent, PaneId, Params, Result, ToolActivity, WindowId, Workspace, WorkspaceId } from "@cmd/protocol";
import { logger } from "@cmd/protocol/node";
import type { AgentCall, AgentResult, AgentRun } from "../ai/backends.ts";
import type { ToolOutput } from "../magic/tools.ts";
import { TOOL_ACCESS } from "../tools/access.ts";
import type { Approvals } from "../tools/approvals.ts";
import { clip } from "../tools/board.ts";
import { COCKPIT_TOOLS } from "../tools/cockpit.ts";
import { TOOLS, type Approval, type Tool, type ToolContext } from "../tools/index.ts";
import { scoped, spanning, type Input } from "../tools/kit.ts";
import { briefDiff, briefLines, briefText, gather, keysOf } from "./brief.ts";
import { DirectionStore } from "./direction.ts";
import { turnsOf, applyDirect, editDirection, type DirectionEdit, checkAttachments, decisionItem, friendly, plainLine, trimHistory, type Decided } from "./manage.ts";
import type { Fire } from "./monitors.ts";
import { Shepherding } from "./shepherd.ts";
import { agentNews, commandNews, servingNews, type News } from "./news.ts";
import { RULES_VERSION, systemPrompt, turnMessage } from "./prompt.ts";
import { CockpitStore, conversationOf, savedOf, type Conversation, type Saved } from "./store.ts";

const log = logger("cockpit");

/** Tool steps in one turn before the Cockpit must answer. */
export const MAX_STEPS = 40;
/** Denials in a row that end a turn: the person wants something else. */
const DENIALS = 3;
/** What a tool returns to the model, at most; the row shows less. */
const OUTPUT_MAX = 30_000;
const CARD_MAX = 4000;
/** Items kept in the conversation (the model's history is trimmed separately). */
const ITEMS_MAX = 600;
/** Old tool results are replaced by a line once the history is longer than this (characters). */
const HISTORY_MAX = 400_000;

/** The Cockpit's tools: every tool but edit (agents write the code), with a workspace per call, and its own (direct, decide). */
export const COCKPIT_TOOLSET: Tool[] = [...TOOLS.filter((t) => t.for !== "models"), ...COCKPIT_TOOLS];

export interface CockpitDeps {
  /** The open workspaces. */
  workspaces(): Workspace[];
  /** A method as the core runs it (Core.call); the service gates it. */
  call(method: Method, params: unknown): Promise<unknown>;
  /** One run of the model over the conversation (AiService.agent, the smart tier). */
  agent(r: AgentRun): Promise<AgentResult>;
  broadcast(e: CockpitEvent): void;
  /** A step that acts, or waits for the person, as the board shows every caller's (tool.acting). */
  acting?(a: ToolActivity): void;
  /** Every change to an agent: the Cockpit hears about the ones it started or messaged, and ends direction about one that exits. */
  onAgent?(fn: (a: Agent) => void): void;
  /** A command ended in a terminal (OSC 133 D), with its exit status. */
  onCommandEnd?(fn: (paneId: PaneId, exitCode: number | null) => void): void;
  /** A Workspace Action's run printed its address. */
  onServing?(fn: (paneId: PaneId, url: string) => void): void;
  /** Tell the person (a notification from the Cockpit). */
  notify?(n: { title: string; body: string; urgent: boolean }): void;
  /** Into the event log (docs/28): each turn (cockpit.turn) and each tool call in it (tool.call). */
  record?(e: NewDataEvent): void;
  /** A name for the conversation from its requests and answers (the fast tier); null when there's none to give. */
  name?(turns: { prompt: string; final: string | null; at: number }[]): Promise<string | null>;
  /** Where the conversation and direction are kept (cmd's database); null: in memory only (tests). */
  db: DatabaseSync | null;
  /** Calls waiting for the person, and the approvals remembered per workspace (shared with every caller of the tools). */
  approvals: Approvals;
  /** Whether an agent has exited or is gone (direction about it until it exits ends). */
  agentGone?(id: AgentId): boolean;
  /** The time (tests move it). */
  now?(): number;
  /** May news or a monitor start a turn on its own (the wake-up budget, monitors.ts)? Left out: always. */
  wake?(): boolean;
  /** A turn ended: its tokens count against the day's budget. */
  spent?(s: { at: number; tokens: number; woke: boolean }): void;
  /** What it started reported back: a `reports` monitor may take it as a fire (true: it did). */
  report?(paneId: PaneId | null, line: string, text: string): boolean;
  /** Agent integration (`agents.integration`): agents in cmd's terminals have cmd's tools. */
  integration?(): boolean;
  /** The `watch` tool (monitors.ts). */
  watch?(i: Input, b: ToolContext): Promise<string>;
}




export class CockpitService {
  #d: CockpitDeps;
  #store: CockpitStore;
  readonly direction: DirectionStore;
  #c: Conversation;
  /** Approval sessions it used (one per workspace), ended with Stop. */
  #sessions = new Set<string>();
  readonly shepherd: Shepherding;
  /** The running turn wasn't started by the person (news, a monitor): what it does is told (shepherd.ts). */
  #unattended = false;

  constructor(d: CockpitDeps) {
    this.#d = d;
    this.#store = new CockpitStore(d.db);
    this.direction = new DirectionStore(d.db);
    this.#c = conversationOf(this.#store.load());
    this.shepherd = new Shepherding({ approvals: d.approvals, now: () => this.#now(), broadcast: (e) => d.broadcast(e), notify: d.notify });
    d.onAgent?.((a) => this.#agentChanged(a));
    d.onCommandEnd?.((paneId, exitCode) => this.#tell(commandNews(this.#c, paneId, exitCode)));
    d.onServing?.((paneId, url) => this.#tell(servingNews(this.#c, paneId, url)));
  }

  #now(): number {
    return this.#d.now?.() ?? Date.now();
  }

  // ── what it started reports back ───────────────────────

  /** Be told when this agent is done, fails or needs input. */
  watchAgent(agentId: AgentId, state: AgentState = "starting"): void {
    this.#c.agents.set(agentId, state);
    this.#save();
  }

  /** Be told when the command just started in this terminal ends, and a server's address once it prints one. */
  watchCommand(paneId: PaneId, label: string): void {
    this.#c.commands.set(paneId, { label, url: null });
    this.#save();
  }

  #agentChanged(a: Agent): void {
    if (a.state === "exited") this.#ended(this.direction.expire(this.#now(), (id) => id === a.id)), this.shepherd.exited(a.id);
    this.#tell(agentNews(this.#c, a, (id) => this.#wsName(id)));
  }

  /** News: a row in the chat (`line`, for people), the model's text, and a turn if none runs and the budget allows; a `reports` monitor may take it instead. */
  #tell(n: News | null): void {
    if (!n) return;
    const { line, text, workspaceId, paneId } = n;
    if (this.#d.report?.(paneId, line, text)) return;
    this.#add({ kind: "event", id: randomUUID(), at: this.#now(), text: line, ...(workspaceId ? { workspaceId } : {}) });
    this.#c.news.push(text);
    this.#save();
    this.#wakeTurn();
  }

  /** Monitors fired (monitors.ts; together: one turn): a row each, news with each one's note. */
  fire(fires: Fire[]): void {
    for (const f of fires) {
      this.#add({ kind: "monitor-fire", id: randomUUID(), at: this.#now(), monitorId: f.monitor.id, text: `${f.fired} → ${f.monitor.note.length > 60 ? `${f.monitor.note.slice(0, 59)}…` : f.monitor.note}`, fired: f.fired, note: f.monitor.note, workspaceId: f.monitor.workspaceId });
      this.#c.news.push(`Monitor ${f.monitor.id} (${f.monitor.label}) fired: ${f.detail}. Your note for it: ${f.monitor.note}`);
    }
    this.#save();
    this.#wakeTurn();
  }

  /** Monitors hold their news (the budget): a row says so, once. */
  held(text: string): void {
    this.#add({ kind: "event", id: randomUUID(), at: this.#now(), text });
    this.#save();
  }

  /** News waiting for a turn. */
  waiting = (): number => this.#c.news.length;
  /** A turn for the news waiting, when none runs and the budget allows (its wake-up counted). */
  resume = (): void => this.#wakeTurn();

  #wakeTurn(): void {
    const c = this.#c;
    if (!c.busy && !c.queue.length && c.news.length && (this.#d.wake?.() ?? true)) void this.#turn();
  }

  #wsName(id: WorkspaceId | null | undefined): string {
    return this.#d.workspaces().find((w) => w.id === id)?.name ?? "a closed workspace";
  }

  // ── the methods ────────────────────────────────────────

  get(): CockpitConversation {
    const c = this.#c;
    return { id: c.id, name: c.name, items: c.items, busy: c.busy, usage: c.usage, model: c.model, latency: c.latency };
  }

  send(text: string, selected: WindowId | null = null, attachments: readonly string[] = []): void {
    const t = text.trim();
    const files = checkAttachments(attachments);
    if (!t && !files.length) throw new Error("say what you'd like done");
    const c = this.#c;
    this.#add({ kind: "user", id: randomUUID(), at: this.#now(), text: t, ...(files.length ? { attachments: files } : {}) });
    c.queue.push({ text: t, selected, attachments: files });
    if (!c.busy) void this.#turn();
  }

  stop(): void {
    const c = this.#c;
    c.queue = [];
    c.abort?.abort(new Error("stopped"));
    for (const id of c.approvals) this.#d.approvals.cancel(id, "stopped");
    for (const s of this.#sessions) this.#d.approvals.endSession(s);
    this.#sessions.clear();
  }

  /** A new conversation; the current one is put away. What it started still reports back (to the new one). */
  reset(): void {
    this.stop();
    this.#putAway();
    this.#replace(null);
  }

  history(): CockpitPast[] {
    return this.#store.history();
  }

  /** Back to a past conversation; the current one is put away in its place. */
  open(id: string): void {
    const saved = this.#store.take(id);
    if (!saved) throw new Error("that conversation is gone");
    this.stop();
    this.#putAway();
    this.#replace(saved);
  }

  /** The direction in force (`ended`: every entry). Tactical entries past their end go first. */
  directions(ended = false): DirectionEntry[] {
    this.#ended(this.direction.expire(this.#now(), (id) => this.#agentGone(id)));
    return ended ? this.direction.all() : this.direction.active();
  }

  /** The person edits direction (the Direction sheet): words, kind, end, or delete; without id, adds one (manage.ts). */
  setDirection(p: DirectionEdit): DirectionEntry | null {
    const e = editDirection(this.direction, p, this.#now(), this.#d.workspaces());
    if (e) this.#directionChanged(e);
    else this.#broadcastDirection();
    return e;
  }

  dispose(): void {
    this.stop();
  }

  // ── a turn ─────────────────────────────────────────────

  async #turn(): Promise<void> {
    const c = this.#c;
    const asked = c.queue.splice(0);
    const news = c.news.splice(0);
    if (!asked.length && !news.length) return;
    const abort = new AbortController();
    const t0 = this.#now();
    let firstStep: number | null = null;
    c.busy = true;
    c.abort = abort;
    c.denials = 0;
    this.#unattended = !asked.length;
    this.#d.broadcast({ type: "cockpit.changed", busy: true });
    const done: CockpitItem[] = [];
    const request = asked.length ? asked.map((a) => a.text).join("\n\n") : `(news) ${news.join("; ")}`;
    const turn = { id: `cockpit:${randomUUID()}`, at: t0, type: "cockpit.turn" as const, source: "cmd", text: request.split("\n")[0]!.slice(0, 200) };
    const firstItem = c.items.length;
    let error: string | null = null;
    let stopped = false;
    let tokens = { in: 0, out: 0 };
    this.#d.record?.({ ...turn, data: { steps: 0, denied: 0, stopped: false, error: null, model: null, tokens, firstStepMs: null, ms: null, answer: null, conversation: c.id, woke: !asked.length }, content: request });
    try {
      const bench = this.#bench(abort.signal);
      if (!c.system || c.rules !== RULES_VERSION) (c.system = systemPrompt().text), (c.rules = RULES_VERSION);
      const status = await this.#status();
      const open = new Set((await bench.call("window.list", {}).catch(() => null))?.map((w) => w.id));
      const selected = asked.map((a) => a.selected).filter((id): id is WindowId => !!id && open.has(id)).pop();
      const content = turnMessage({ asked: asked.map((a) => a.text).filter(Boolean), attachments: asked.flatMap((a) => a.attachments), selected: selected ? c.refs.of(selected) : null, direction: this.directions(), status, news });
      c.messages.push({ role: "user", content });
      trimHistory(c.messages, HISTORY_MAX);
      let current: Extract<CockpitItem, { kind: "text" }> | null = null;
      let flush: NodeJS.Timeout | null = null;
      const emitText = () => {
        flush = null;
        if (current) this.#d.broadcast({ type: "cockpit.changed", items: [current] });
      };
      let acting: Promise<void> = Promise.resolve();
      const r = await this.#d.agent({
        system: c.system,
        messages: [...c.messages],
        tools: COCKPIT_TOOLSET.map((t) => (t.for === "cockpit" ? t.spec : spanning(t.cockpitSpec ?? t.spec))),
        maxSteps: MAX_STEPS,
        signal: abort.signal,
        session: c.id,
        onStep: () => {
          if (flush) clearTimeout(flush), emitText();
          current = null;
        },
        onText: (delta) => {
          if (!current) {
            current = { kind: "text", id: randomUUID(), at: this.#now(), text: "" };
            this.#add(current);
          }
          current.text += delta;
          flush ??= setTimeout(emitText, 50);
        },
        exec: async (call) => {
          firstStep ??= this.#now() - t0;
          const tool = COCKPIT_TOOLSET.find((t) => t.spec.name === call.name);
          if (!tool) return { output: `no tool ${call.name}`, isError: true };
          // Acts go one at a time, in the order the model asked; reads run beside them.
          if (!tool.acts) return this.#exec(tool, call, bench, done, abort, turn.id);
          const run = acting.then(() => this.#exec(tool, call, bench, done, abort, turn.id));
          acting = run.then(() => undefined, () => undefined);
          return run;
        },
      });
      if (flush) clearTimeout(flush), emitText();
      c.messages.push(...r.messages);
      c.model = r.model;
      tokens = { in: r.usage.input, out: r.usage.output };
      c.usage = { input: c.usage.input + r.usage.input, output: c.usage.output + r.usage.output, cacheRead: c.usage.cacheRead + r.usage.cacheRead };
    } catch (e) {
      stopped = abort.signal.aborted;
      if (!stopped) error = (e as Error).message;
      const steps = done.filter((i) => i.kind === "tool").map((i) => `- ${(i as { why: string }).why}: ${(i as { state: string }).state}`);
      c.messages.push({ role: "assistant", content: `(${stopped ? "The person stopped me" : `I failed: ${(e as Error).message}`}.${steps.length ? ` Done before that:\n${steps.join("\n")}` : ""})` });
      for (const i of c.items) if (i.kind === "tool" && (i.state === "running" || i.state === "waiting")) this.#update({ ...i, state: "failed", output: stopped ? "Stopped." : i.output });
      this.#add({ kind: "error", id: randomUUID(), at: this.#now(), text: stopped ? "Stopped." : friendly(e as Error) });
      if (!stopped) log.warn(`turn failed: ${(e as Error).message}`);
    } finally {
      c.busy = false;
      c.abort = null;
      c.latency = { firstStepMs: firstStep, totalMs: this.#now() - t0 };
      const answer = c.items.slice(firstItem).flatMap((i) => (i.kind === "text" ? [i.text] : [])).join("\n\n").trim() || null;
      if (error) this.#d.notify?.({ title: `${c.name ?? COCKPIT_TITLE} stopped`, body: friendly(new Error(error)), urgent: false });
      // An answer to news came while the person may be away (they asked the others themselves).
      else if (!stopped && answer && !asked.length) this.#d.notify?.({ title: c.name ?? COCKPIT_TITLE, body: plainLine(answer), urgent: false });
      const denied = done.filter((i) => i.kind === "tool" && i.state === "denied").length;
      this.#d.record?.({ ...turn, until: this.#now(), data: { steps: done.length, denied, stopped, error, model: c.model, tokens, firstStepMs: firstStep, ms: this.#now() - t0, answer: answer?.slice(0, 2000) ?? null, conversation: c.id, woke: !asked.length }, content: `${request}${answer ? `\n\n=== answer ===\n\n${answer}` : ""}` });
      this.#save();
      this.#d.spent?.({ at: t0, tokens: tokens.in + tokens.out, woke: false });
      this.#d.broadcast({ type: "cockpit.changed", busy: false, usage: c.usage, model: c.model, latency: c.latency });
    }
    if (!c.name && !stopped && !error) void this.#nameIt();
    if (this.#c === c && c.queue.length) void this.#turn();
    else if (this.#c === c) this.#wakeTurn();
  }

  /** The <status> for this turn: the brief in full the first time, then what changed. */
  async #status(): Promise<{ full: boolean; text: string | null }> {
    const c = this.#c;
    const lines = await this.#brief();
    const status = c.seen ? { full: false, text: briefDiff(c.seen, lines) } : { full: true, text: briefText(lines) };
    c.seen = keysOf(lines);
    return status;
  }

  /** The global brief now (look without a workspace). */
  overview = async (): Promise<string> => briefText(await this.#brief());
  #brief = async () => briefLines(await gather(<M extends Method>(m: M, p: Params<M>) => this.#d.call(m, p) as Promise<Result<M>>, this.#d.workspaces(), this.#d.integration?.()), this.#now());

  /** One tool call: its row, its workspace, the person's approval when it needs one, the call, the result. */
  async #exec(tool: Tool, call: AgentCall, base: ToolContext, done: CockpitItem[], abort: AbortController, turnId: string): Promise<ToolOutput> {
    const c = this.#c;
    const { why, ...input } = call.input;
    let bench = base;
    let scopeError: string | null = null;
    try {
      bench = await scoped(base, call.input);
    } catch (e) {
      scopeError = (e as Error).message;
    }
    const ws = bench.unscoped ? null : bench.workspace();
    let target: WindowId | null = null;
    try {
      target = tool.target?.(call.input, bench) ?? null;
    } catch {
      // a bad ref: the run below says so
    }
    const item: Extract<CockpitItem, { kind: "tool" }> = { kind: "tool", id: call.id, at: this.#now(), tool: tool.spec.name, why: typeof why === "string" && why.trim() ? why.trim() : tool.spec.name, acts: tool.acts, workspaceId: ws?.id ?? null, workspace: ws?.name ?? null, target, state: "running", input };
    this.#add(item);
    const t0 = this.#now();
    let approval: { ask: Approval; allowed: boolean | null; reason: string | null; remembered?: string } | null = null;
    let ask: Approval | null = null;
    const end = (state: "done" | "failed" | "denied", output: string, isError: boolean): ToolOutput => {
      const next = { ...item, ...(approval ? { ask: approval.ask.title, exact: approval.ask.exact, ...(approval.remembered ? { remembered: approval.remembered } : approval.ask.agent ? { grant: approval.ask.agent.name } : {}) } : {}), state, output: clip(output, CARD_MAX), ms: this.#now() - t0 };
      this.#update(next);
      done.push(next);
      if (state === "done" && tool.acts && this.#unattended) this.shepherd.acted(item.why, ws?.name ?? null, ask?.agent ?? null, `${COCKPIT_TITLE} · acted for you`);
      const news = c.news.splice(0);
      const sent = clip(output, OUTPUT_MAX) + (news.length ? `\n\n<news>\n${news.map((n) => `- ${n}`).join("\n")}\n</news>` : "");
      this.#d.record?.({ id: `cockpit:${call.id}`, at: t0, until: this.#now(), type: "tool.call", source: "cmd", parentId: turnId, workspaceId: ws?.id ?? null, windowId: target, text: item.why, data: { caller: COCKPIT_TITLE, tool: item.tool, acts: item.acts, state, input, permission: approval?.ask.permission ?? null, site: approval?.ask.site ?? null, ask: approval?.ask.title ?? null, exact: approval?.ask.exact ?? null, allowed: approval?.allowed ?? null, reason: approval?.reason ?? null, remembered: approval?.remembered ?? null, ms: next.ms }, content: sent });
      return { output: sent, isError };
    };
    if (scopeError) return end("failed", scopeError, true);
    try {
      ask = tool.confirm ? await tool.confirm(call.input, bench) : null;
      // Approvals are a workspace's: one that acts must have one.
      if (ask && !ws) return end("failed", bench.unscoped ? "say which workspace (workspace: its name), or give the window's ref" : "no workspace", true);
      const who = `cockpit:${ws?.id}`;
      // A message to an agent: never what the deny-list refuses; without asking under a shepherd grant, unless it is the person's to decide.
      const msg = ask ? this.shepherd.judge(ask) : null;
      if (msg && "refuse" in msg) return this.held(`Didn't pass a message on to ${ask!.agent!.name}: ${msg.refuse.replace(/^Refused: the message /, "it ").replace(/, so it.*$/, "")}.`), end("failed", msg.refuse, true);
      if (ask && msg && "ask" in msg && msg.ask) ask = { ...ask, title: `${ask.title} (it asks to ${msg.ask}: that is always yours)` };
      let d = ask && ws ? this.#d.approvals.decide(who, ws.id, ask) : null;
      if (d && "ask" in d && msg && "run" in msg) d = { run: true, kept: msg.run };
      if (d && "refuse" in d) return end("failed", d.refuse, true);
      if (ask && d && "run" in d) {
        if (d.kept) {
          approval = { ask, allowed: true, reason: null, remembered: d.kept };
          this.#update({ ...item, ask: ask.title, exact: ask.exact, remembered: d.kept });
        }
        return end("done", await tool.run(call.input, { ...bench, call: this.#gate(true, abort.signal) }), false);
      }
      if (ask && ws && d && "ask" in d) {
        const agent = ask.agent;
        c.pending.set(item.id, { ask, scopes: agent ? [...d.ask, "agent"] : d.ask, workspaceId: ws.id });
        this.#update({ ...item, state: "waiting", ask: ask.title, exact: ask.exact, ...(d.ask.includes("always") ? { offer: approvalLabel(ask.permission, ask.site) } : {}), ...(agent ? { grant: agent.name } : {}) });
        this.#d.notify?.({ title: `${c.name ?? COCKPIT_TITLE} asks`, body: `${ws.name}: ${ask.title}`, urgent: true });
        c.approvals.add(item.id);
        const a = await this.#d.approvals.wait(item.id, ws.id).finally(() => (c.approvals.delete(item.id), c.pending.delete(item.id)));
        approval = { ask, allowed: a.allow, reason: a.reason ?? null };
        if (!a.allow) {
          if (++c.denials >= DENIALS) queueMicrotask(() => abort.abort(new Error("denied")));
          return end("denied", `The person said no${a.reason ? `: ${a.reason}` : ""}. Don't do this another way; ask what they want instead.`, true);
        }
        if (a.scope === "agent" && agent) this.shepherd.grant(agent, "person");
        else this.#d.approvals.grant(who, ws.id, ask, a.scope);
        this.#sessions.add(who);
        c.denials = 0;
        this.#update({ ...item, ask: ask.title, exact: ask.exact, state: "running" });
        return end("done", await tool.run(call.input, { ...bench, call: this.#gate(true, abort.signal) }), false);
      }
      return end("done", await tool.run(call.input, bench), false);
    } catch (e) {
      return end("failed", (e as Error).message, true);
    }
  }

  /** The tools' view of cmd: the Cockpit as the caller, no workspace of its own, its methods gated by TOOL_ACCESS. */
  #bench(signal: AbortSignal): ToolContext {
    const c = this.#c;
    const attached = new Set(c.items.flatMap((i) => (i.kind === "user" ? (i.attachments ?? []).map((a) => a.path) : [])));
    return {
      caller: { kind: "agent", workspaceId: "", name: c.name ?? COCKPIT_TITLE, windowId: null },
      workspace: () => {
        throw new Error("say which workspace (workspace: its name)");
      },
      unscoped: true,
      call: this.#gate(false, signal),
      refs: c.refs,
      started: { agent: (id) => this.watchAgent(id), command: (paneId, label) => this.watchCommand(paneId, label) },
      signal,
      attached,
      cockpit: {
        workspaces: () => this.#d.workspaces(),
        overview: () => this.overview(),
        direct: (i, b) => this.#direct(i, b),
        decide: (d) => this.#decide(d),
        watch: (i, b) => (this.#d.watch ? this.#d.watch(i, b) : Promise.reject(new Error("monitors aren't set up here"))),
      },
    };
  }

  #gate(allowed: boolean, signal: AbortSignal): ToolContext["call"] {
    return <M extends Method>(method: M, params: Params<M>) => {
      if (signal.aborted) return Promise.reject(new Error("stopped"));
      const access = TOOL_ACCESS[method];
      if (access === "never") return Promise.reject(new Error(`the Cockpit may not call ${method}`));
      const dry = method === "browser.act" && (params as Params<"browser.act">).dry === true;
      if (access === "confirm" && !allowed && !dry) return Promise.reject(new Error(`${method} needs the person's approval first`));
      return this.#d.call(method, params) as Promise<Result<M>>;
    };
  }

  // ── direction and decisions ────────────────────────────

  /** `direct`: add, change or end an entry (manage.ts); a row says what was noted. */
  async #direct(i: Input, b: ToolContext): Promise<string> {
    const r = await applyDirect(i, b, this.direction, this.#now(), (id) => this.#wsName(id));
    // Direction naming agents may let it direct them without asking ("keep Parser going"): the row says so.
    for (const a of r.shepherd) this.shepherd.grant(a, "direction", typeof r.entry.until === "number" ? r.entry.until : null);
    this.#directionChanged(r.entry, r.change, r.shepherd.map((a) => a.name));
    if (r.overrules) this.#overrule(r.overrules, r.entry);
    return r.reply;
  }


  /** `decide`: a decision row, citing the direction it applied; the agent messaged reports back. */
  #decide(d: Decided): string {
    const c = this.#c;
    const dir = d.direction ? this.direction.get(d.direction) : null;
    const ref = `dec${++c.decisions}`;
    const workspaceId = d.agent?.workspaceId ?? d.workspace?.id ?? null;
    this.#add(decisionItem(d, { ref, direction: dir, at: this.#now(), workspace: workspaceId ? this.#wsName(workspaceId) : null }));
    if (d.agent && d.message) this.watchAgent(d.agent.id, d.agent.state);
    this.#save();
    const missing = d.direction && !dir ? ` (${d.direction} isn't a direction entry: recorded without one)` : "";
    return `Recorded as ${ref}${missing}.`;
  }

  /** The person corrected a decision: its row says it was overruled, and by what. */
  #overrule(ref: string, by: DirectionEntry): void {
    const item = this.#c.items.find((i): i is Extract<CockpitItem, { kind: "decision" }> => i.kind === "decision" && i.ref === ref);
    if (!item) return;
    this.#update({ ...item, overruled: { at: this.#now(), direction: { id: by.id, text: by.text } } });
  }

  #directionChanged(e: DirectionEntry, change?: "added" | "updated" | "ended", granted: string[] = []): void {
    if (change) this.#add({ kind: "direction", id: randomUUID(), at: this.#now(), change, entry: e, ...(granted.length ? { granted } : {}) });
    this.#save();
    this.#broadcastDirection();
  }

  /** Entries that ended by themselves: a row each, and the list. */
  #ended(entries: DirectionEntry[]): void {
    if (!entries.length) return;
    for (const e of entries) this.#add({ kind: "direction", id: randomUUID(), at: this.#now(), change: "ended", entry: e });
    this.#save();
    this.#broadcastDirection();
  }

  #broadcastDirection(): void {
    this.#d.broadcast({ type: "cockpit.changed", direction: this.direction.active() });
  }

  /** An agent no longer tracked, or exited. */
  #agentGone(id: AgentId): boolean {
    return !!this.#d.agentGone?.(id);
  }

  /** Name the conversation once it has a request and an answer. */
  async #nameIt(): Promise<void> {
    const c = this.#c;
    if (!this.#d.name) return;
    const turns = turnsOf(c.items);
    if (!turns.length) return;
    const name = await this.#d.name(turns).catch(() => null);
    if (!name || c.name || this.#c !== c) return;
    c.name = name;
    this.#save();
    this.#d.broadcast({ type: "cockpit.changed", name });
  }

  // ── items and storage ──────────────────────────────────

  #add(item: CockpitItem): void {
    const c = this.#c;
    this.#acting(item);
    c.items.push(item);
    if (c.items.length > ITEMS_MAX) c.items.splice(0, c.items.length - ITEMS_MAX);
    this.#d.broadcast({ type: "cockpit.changed", items: [item] });
  }

  #update(item: CockpitItem): void {
    const c = this.#c;
    this.#acting(item);
    const i = c.items.findIndex((x) => x.id === item.id);
    if (i >= 0) c.items[i] = item;
    this.#d.broadcast({ type: "cockpit.changed", items: [item] });
  }

  /** A step on the board of its workspace, as every caller's are. */
  #acting(item: CockpitItem): void {
    if (item.kind !== "tool" || !item.workspaceId || (!item.acts && item.state !== "waiting")) return;
    const p = item.state === "waiting" ? this.#c.pending.get(item.id) : undefined;
    const approval = p ? { title: p.ask.title, ...(p.ask.exact ? { exact: p.ask.exact } : {}), permission: p.ask.permission, ...(p.ask.site ? { site: p.ask.site } : {}), ...(p.ask.risky ? { risky: true } : {}), scopes: p.scopes, ...(p.ask.agent ? { agent: p.ask.agent.name } : {}) } : undefined;
    this.#d.acting?.({ id: item.id, workspaceId: item.workspaceId, caller: this.#c.name ?? COCKPIT_TITLE, callerKind: "cockpit", callerWindowId: null, tool: item.tool, why: item.why, acts: item.acts, target: item.target, state: item.state, ...(approval ? { approval } : {}) });
  }


  /** The conversation becomes `saved` (null: a new one), keeping what it waits on; the app is told. */
  #replace(saved: Saved | null): void {
    const was = this.#c;
    const c = conversationOf(saved);
    // What the old one started still reports back, to this one.
    for (const [id, s] of was.agents) if (!c.agents.has(id)) c.agents.set(id, s);
    for (const [id, s] of was.commands) if (!c.commands.has(id)) c.commands.set(id, s);
    this.#c = c;
    this.#save();
    this.#d.broadcast({ type: "cockpit.changed", reset: true, id: c.id, name: c.name, items: c.items, busy: false, usage: c.usage, model: c.model, latency: null });
  }

  /** Into the past conversations, if there is anything in it. */
  #putAway(): void {
    const c = this.#c;
    if (!c.items.length) return;
    const requests = c.items.filter((i) => i.kind === "user");
    const title = (c.name ?? requests[0]?.text ?? c.items.find((i) => i.kind === "event")?.text ?? "Conversation").replace(/\s+/g, " ").slice(0, 120);
    this.#store.putAway({ title, at: c.items.at(-1)!.at, requests: requests.length }, savedOf(c));
  }


  #save(): void {
    const c = this.#c;
    this.#store.save(c.items.length || c.messages.length || c.agents.size || c.commands.size ? savedOf(c) : null);
  }
}

