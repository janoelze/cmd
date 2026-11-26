// Claude's subagents ("workers", docs/66) as virtual children of the agent whose
// pane they run in: who launched them (the host's Agent call, or a worker's),
// what they are called, and where their transcript is. Claude's hooks name
// neither, so two sources are joined: the Agent call's PreToolUse (description,
// prompt, model; the event just before its SubagentStart), and the meta file
// Claude writes beside the worker's transcript (read off the core's thread,
// retried briefly: it is written the same instant). The tracker owns the agents
// and lends this the operations it needs (WorkerOps).

import fs from "node:fs/promises";
import path from "node:path";
import type { ActivityEvent, ActivityTool, Agent, AgentId, AgentKind, NameSource } from "@cmd/protocol";
import { logger } from "@cmd/protocol/node";
import type { StateChange } from "./state.ts";

const log = logger("workers");

/** When the meta file is tried after a worker starts (ms): it is usually there at once. */
export const META_RETRIES = [0, 150, 400, 800, 1500];
/** An Agent call this much older than a SubagentStart didn't launch it (it was denied, or failed). */
const LAUNCH_WINDOW_MS = 30_000;
/** Agent calls remembered (for a meta file that names one a moment later). */
const MAX_LAUNCHES = 200;

/** The meta file Claude Code writes for a worker (`agent-<id>.meta.json`): the fields cmd reads. */
export interface WorkerMeta {
  agentType?: string;
  description?: string;
  toolUseId?: string;
  /** The worker that launched it (depth 2 and deeper). */
  parentAgentId?: string;
  model?: string;
  pickedEffortModel?: string;
  /** "background" for a worker the launcher didn't wait for. */
  requestShape?: string;
  spawnDepth?: number;
}

/** An Agent call seen in a host's events: what it asked for, and who made it. */
interface Launch extends NonNullable<ActivityTool["launch"]> {
  hostId: AgentId;
  /** The worker that made the call (its Claude agent id); null: the host. */
  launcher: string | null;
  toolUseId?: string;
  at: number;
  /** The worker it launched (Claude agent id), once known. */
  claimedBy?: string;
}

/** What the tracker lends: its agents and the ways it changes them. */
export interface WorkerOps {
  agents(): Iterable<Agent>;
  get(id: AgentId): Agent | undefined;
  create(o: { kind: AgentKind; parentId: AgentId; name: string; nameBy: NameSource | null; cwd: string; prompt?: string }): Agent;
  update(agent: Agent, change: StateChange, fields?: Partial<Agent>): void;
  remove(id: AgentId): void;
}

/** A session's folder of worker files: `<transcript minus .jsonl>/subagents`. */
const folderOf = (transcriptPath: string) => path.join(transcriptPath.replace(/\.jsonl$/, ""), "subagents");
export const workerMetaPath = (transcriptPath: string, id: string) => path.join(folderOf(transcriptPath), `agent-${id}.meta.json`);
export const workerTranscriptPath = (transcriptPath: string, id: string) => path.join(folderOf(transcriptPath), `agent-${id}.jsonl`);

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v : undefined);

/** The meta file, tried at each of `delays` until it is there and whole; null if it never is. */
export async function readWorkerMeta(file: string, delays = META_RETRIES): Promise<WorkerMeta | null> {
  let waited = 0;
  for (const at of delays) {
    if (at > waited) await new Promise((r) => setTimeout(r, at - waited).unref());
    waited = at;
    try {
      const o = JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>;
      if (!o || typeof o !== "object") return null;
      const m: WorkerMeta = {};
      for (const k of ["agentType", "description", "toolUseId", "parentAgentId", "model", "pickedEffortModel", "requestShape"] as const) if (str(o[k])) m[k] = str(o[k]);
      if (typeof o.spawnDepth === "number") m.spawnDepth = o.spawnDepth;
      return m;
    } catch {}
  }
  return null;
}

export class Workers {
  #ops: WorkerOps;
  #delays: number[];
  /** Agent calls by tool_use_id (or a made-up key), oldest first. */
  #launches = new Map<string, Launch>();
  /** Workers whose meta file is being read or was. */
  #metaRead = new Set<string>();
  /** Meta reads in flight (tests wait on them). */
  #reading = new Set<Promise<void>>();

  constructor(ops: WorkerOps, o: { metaDelays?: number[] } = {}) {
    this.#ops = ops;
    this.#delays = o.metaDelays ?? META_RETRIES;
  }

  /** The worker with this Claude agent id. */
  find(claudeAgentId: string): Agent | undefined {
    for (const a of this.#ops.agents()) if (!a.paneId && a.native.claudeAgentId === claudeAgentId) return a;
    return undefined;
  }

  /** Resolves once the meta files being read are in. */
  async settled(): Promise<void> {
    while (this.#reading.size) await Promise.all([...this.#reading]);
  }

  /**
   * Every live event of a host: an Agent call is remembered for the worker it is
   * about to start; an event from a worker cmd doesn't know (it started before
   * this core did) makes it, from its meta file. Claude's own helpers send no type.
   */
  observe(host: Agent, ev: ActivityEvent): void {
    if (ev.kind === "tool.start" && ev.tool?.launch) {
      const key = ev.tool.id ?? `${host.id}:${ev.id}:${ev.at}`;
      this.#launches.set(key, { ...ev.tool.launch, hostId: host.id, launcher: ev.subagent ?? null, ...(ev.tool.id ? { toolUseId: ev.tool.id } : {}), at: ev.at });
      if (this.#launches.size > MAX_LAUNCHES) this.#launches.delete(this.#launches.keys().next().value!);
    }
    if (ev.subagent && ev.subagentType && ev.kind !== "subagent.start" && ev.kind !== "subagent.stop" && !this.find(ev.subagent)) {
      this.#make(host, ev.subagent, ev.subagentType, ev, null);
    }
  }

  /**
   * A worker's lifecycle event, from the host's reducer. `hostBusy`: the host's
   * turn is open. A start for a worker cmd knows is a resume: the same child works again.
   */
  apply(host: Agent, s: NonNullable<StateChange["subagent"]>, hostBusy: boolean, ev: ActivityEvent): void {
    const child = this.find(s.id);
    if (s.op === "start") {
      if (child) this.#ops.update(child, { state: "working", detail: null });
      else this.#make(host, s.id, s.type ?? "subagent", ev, this.#claim(host, s.id, ev.at));
    } else if (s.op === "fail") {
      if (child) this.#ops.update(child, { state: "failed", detail: line1(s.text ?? "Request failed"), lastMessage: s.text ?? "Request failed" });
    } else if (child) {
      // One that finishes after its host went idle (a background task) reported back through the host's prompt already.
      if (!hostBusy) this.#ops.remove(child.id);
      else this.#ops.update(child, { state: "done", detail: null, lastMessage: s.lastMessage });
    }
  }

  /** The latest Agent call of this host no worker claimed yet: the one that launched `id` (they arrive in pairs). */
  #claim(host: Agent, id: string, at: number): Launch | null {
    const open = [...this.#launches.values()].filter((l) => l.hostId === host.id && !l.claimedBy && at - l.at <= LAUNCH_WINDOW_MS);
    const l = open.at(-1) ?? null;
    if (l) l.claimedBy = id;
    return l;
  }

  #make(host: Agent, id: string, type: string, ev: ActivityEvent, launch: Launch | null): Agent {
    const parent = (launch?.launcher && this.find(launch.launcher)) || host;
    const child = this.#ops.create({
      kind: host.kind,
      parentId: parent.id,
      name: launch?.description ?? type,
      nameBy: launch?.description ? "spawn" : null,
      cwd: parent.cwd,
      ...(launch?.prompt ? { prompt: launch.prompt } : {}),
    });
    child.native.claudeAgentId = id;
    if (ev.transcriptPath) child.native.transcriptPath = workerTranscriptPath(ev.transcriptPath, id);
    child.spawn = { ...child.spawn, ...spawnOf(launch), agentType: type };
    this.#ops.update(child, { state: "working" });
    if (ev.transcriptPath) this.#readMeta(id, workerMetaPath(ev.transcriptPath, id));
    return child;
  }

  #readMeta(id: string, file: string): void {
    if (this.#metaRead.has(id)) return;
    this.#metaRead.add(id);
    const p = readWorkerMeta(file, this.#delays)
      .then((m) => void (m && this.#applyMeta(id, m)))
      .catch((err) => log.warn(`worker ${id}: could not read its meta file: ${(err as Error).message}`))
      .finally(() => this.#reading.delete(p));
    this.#reading.add(p);
  }

  /** What the meta file says, over what was guessed: the Agent call it names, its name, its parent. */
  #applyMeta(id: string, m: WorkerMeta): void {
    const child = this.find(id);
    if (!child) return;
    let launch: Launch | null = null;
    if (m.toolUseId && child.spawn.toolUseId !== m.toolUseId) {
      launch = this.#launches.get(m.toolUseId) ?? null;
      if (launch) {
        for (const l of this.#launches.values()) if (l.claimedBy === id) delete l.claimedBy;
        launch.claimedBy = id;
      }
    }
    const name = m.description ?? launch?.description;
    const fields: Partial<Agent> = {
      spawn: {
        ...child.spawn,
        ...spawnOf(launch),
        ...(launch?.prompt ? { prompt: launch.prompt } : {}),
        ...(m.agentType ? { agentType: m.agentType } : {}),
        ...(m.model ? { model: m.model } : {}),
        ...(m.requestShape ? { background: m.requestShape === "background" } : {}),
        ...(m.toolUseId ? { toolUseId: m.toolUseId } : {}),
      },
    };
    if (m.pickedEffortModel) fields.model = m.pickedEffortModel;
    if (name && (!child.nameBy || child.nameBy === "spawn")) Object.assign(fields, { name, nameBy: "spawn" });
    this.#ops.update(child, {}, fields);
    const by = m.parentAgentId ?? launch?.launcher;
    const parent = by ? this.find(by) : undefined;
    if (parent && parent.id !== child.parentId) this.#relink(child, parent);
  }

  /** Moves a worker (and its workers) under another; never under itself or its own. */
  #relink(child: Agent, parent: Agent): void {
    for (let p: Agent | undefined = parent; p; p = p.parentId ? this.#ops.get(p.parentId) : undefined) if (p.id === child.id) return;
    const move = (a: Agent, to: Agent) => {
      this.#ops.update(a, {}, { parentId: to.id, rootId: to.rootId, depth: to.depth + 1 });
      for (const c of [...this.#ops.agents()]) if (c.parentId === a.id) move(c, a);
    };
    move(child, parent);
  }
}

const line1 = (s: string) => (s.split(/\r?\n/).find((l) => l.trim()) ?? s).trim();

function spawnOf(l: Launch | null): Partial<Agent["spawn"]> {
  if (!l) return {};
  return {
    ...(l.agentType ? { agentType: l.agentType } : {}),
    ...(l.model ? { model: l.model } : {}),
    ...(l.background ? { background: true } : {}),
    ...(l.toolUseId ? { toolUseId: l.toolUseId } : {}),
  };
}
