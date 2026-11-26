// What the Cockpit's own tools do to its state (docs/64, The manager), apart from the
// conversation that shows it: `direct` turned into a direction entry added, changed or ended;
// `decide` turned into a decision row; files the person drops in checked and named. Also the
// small text helpers its turns share (news lines, notifications, keeping history in size).

import fs from "node:fs";
import path from "node:path";
import type { ModelMessage } from "ai";
import type { Agent, AgentId, CockpitAttachment, CockpitItem, DirectionEntry, DirectionKind, DirectionScope, DirectionUntil, Workspace, WorkspaceId } from "@cmd/protocol";
import { AiNotConfigured } from "../ai/service.ts";
import { isDeniedPath, remotePrivatePaths } from "../lib/paths-deny.ts";
import { agentIn, str, windowOf, type Input, type ToolContext } from "../tools/kit.ts";
import { agentName } from "./brief.ts";
import { parseUntil, type DirectionStore } from "./direction.ts";

// ── direct ───────────────────────────────────────────────

export interface Directed {
  entry: DirectionEntry;
  change: "added" | "updated" | "ended";
  /** The decision (dec…) the correction overrules. */
  overrules: string | null;
  /** What the model is told. */
  reply: string;
  /** Agents it may now direct without asking (`shepherd`: the agent it is about, or the workspace's agents). */
  shepherd: { id: AgentId; name: string; workspaceId: WorkspaceId }[];
}

const kindOf = (v: unknown): DirectionKind | undefined => {
  if (v === undefined || v === "strategic" || v === "tactical") return v;
  throw new Error("kind is strategic or tactical");
};

/** `direct`'s input applied to the store. Throws a message the model can act on. */
export async function applyDirect(i: Input, b: ToolContext, store: DirectionStore, now: number, wsName: (id: WorkspaceId) => string): Promise<Directed> {
  const what = str(i.do);
  const text = str(i.text)?.trim();
  if (what === "end") {
    const id = str(i.id) ?? "";
    const e = store.end(id, now);
    if (!e) throw new Error(store.get(id) ? `${id} already ended` : `no direction ${id}: the ones in force are in <direction>`);
    return { entry: e, change: "ended", overrules: null, reply: `Ended ${e.id}.`, shepherd: [] };
  }
  // What it is about: an agent (its terminal), a workspace (named, or a window's), or everything.
  const target = async (): Promise<{ scope: DirectionScope; workspaceId: WorkspaceId | null; agentId: AgentId | null; about: string | null }> => {
    const scope = (str(i.scope) as DirectionScope | undefined) ?? (i.ref ? "agent" : i.workspace ? "workspace" : "global");
    if (scope === "agent") {
      if (!i.ref) throw new Error("scope agent needs the agent's terminal (ref)");
      const a = await agentIn(b, await windowOf(b, i.ref));
      if (!a) throw new Error(`${String(i.ref)} has no agent`);
      return { scope, workspaceId: a.workspaceId, agentId: a.id, about: `${agentName(a)} in ${wsName(a.workspaceId)}` };
    }
    if (scope === "workspace") {
      const ws = b.workspace();
      return { scope, workspaceId: ws.id, agentId: null, about: ws.name };
    }
    if (scope !== "global") throw new Error("scope is global, workspace or agent");
    return { scope, workspaceId: null, agentId: null, about: null };
  };
  // "keep Parser going": the agents it is about may be messaged without asking (never to push, deploy…).
  const shepherd = async (e: DirectionEntry) => {
    if (i.shepherd !== true) return [];
    if (e.scope === "global") throw new Error("shepherd needs direction about an agent or a workspace");
    const agents = (await b.call("agent.list", {})).filter((a) => a.state !== "exited" && (e.agentId ? a.id === e.agentId : a.workspaceId === e.workspaceId));
    return agents.map((a) => ({ id: a.id, name: agentName(a), workspaceId: a.workspaceId }));
  };
  const said = (r: string, s: { name: string }[]) => (s.length ? `${r} You may now message ${s.map((a) => a.name).join(", ")} without asking (not to push, deploy, publish, delete, force or spend).` : r);
  if (what === "add") {
    if (!text) throw new Error("give the direction's text, in the person's words");
    const until = parseUntil(i.until);
    const about = await target();
    // A call about one agent is tactical: it holds while the agent works.
    const kind = kindOf(i.kind) ?? (until !== null || about.scope === "agent" ? "tactical" : "strategic");
    const e = store.add({ text, ...about, kind, until: kind === "tactical" ? (until ?? (about.scope === "agent" ? "agent-exits" : "done")) : null }, now);
    const s = await shepherd(e);
    return { entry: e, change: "added", overrules: null, reply: said(`Noted as ${e.id}.`, s), shepherd: s };
  }
  if (what === "change") {
    const id = str(i.id) ?? "";
    const was = store.get(id);
    if (!was || was.endedAt) throw new Error(`no direction ${id} in force: the ones in force are in <direction>`);
    const e = store.update(id, { text, kind: kindOf(i.kind), until: i.until === undefined ? undefined : parseUntil(i.until), ...(i.scope || i.ref || i.workspace ? await target() : {}) }, now)!;
    const over = str(i.overrules)?.trim() || null;
    const s = await shepherd(e);
    return { entry: e, change: "updated", overrules: over, reply: said(`Changed ${e.id}${over ? `; ${over} is marked overruled` : ""}.`, s), shepherd: s };
  }
  throw new Error("do is add, change or end");
}

/** What the person may change in the Direction sheet (cockpit.setDirection). */
export interface DirectionEdit {
  id?: string;
  text?: string;
  kind?: DirectionKind;
  until?: DirectionUntil;
  workspaceId?: WorkspaceId | null;
  end?: boolean;
  delete?: boolean;
}

/** The person's edit applied: the entry as it is now, null once deleted. Without id, a new one (global unless a workspace). */
export function editDirection(store: DirectionStore, p: DirectionEdit, now: number, open: Workspace[]): DirectionEntry | null {
  if (!p.id) {
    const text = p.text?.trim();
    if (!text) throw new Error("say what the direction is");
    const ws = p.workspaceId ? open.find((w) => w.id === p.workspaceId) : null;
    if (p.workspaceId && !ws) throw new Error("that workspace isn't open");
    const kind = p.kind ?? (p.until ? "tactical" : "strategic");
    return store.add({ text, scope: ws ? "workspace" : "global", workspaceId: ws?.id ?? null, about: ws?.name ?? null, kind, until: kind === "tactical" ? (p.until ?? "done") : null }, now);
  }
  if (!store.get(p.id)) throw new Error(`no direction ${p.id}`);
  if (p.delete) return (store.delete(p.id), null);
  if (p.end) return store.end(p.id, now) ?? store.get(p.id)!;
  return store.update(p.id, { text: p.text?.trim() || undefined, kind: p.kind, until: p.until === undefined ? undefined : parseUntil(p.until) }, now)!;
}

// ── decide ───────────────────────────────────────────────

export interface Decided {
  text: string;
  agent: Agent | null;
  workspace: Workspace | null;
  direction: string | null;
  extrapolated: boolean;
  message: string | null;
}

/** A decision row: what, for whom, and the direction it applied (as it read then). */
export function decisionItem(d: Decided, o: { ref: string; direction: DirectionEntry | null; at: number; workspace: string | null }): Extract<CockpitItem, { kind: "decision" }> {
  return {
    kind: "decision",
    id: `${o.ref}:${o.at}`,
    at: o.at,
    ref: o.ref,
    text: d.text,
    agent: d.agent ? agentName(d.agent) : null,
    agentId: d.agent?.id ?? null,
    workspaceId: d.agent?.workspaceId ?? d.workspace?.id ?? null,
    workspace: o.workspace,
    direction: o.direction ? { id: o.direction.id, text: o.direction.text } : null,
    extrapolated: d.extrapolated,
    ...(d.message ? { message: d.message } : {}),
  };
}

// ── attachments ──────────────────────────────────────────

const IMAGE = /\.(png|jpe?g|gif|webp|heic|heif|tiff?|bmp|svg|avif)$/i;
/** A dropped file's kind, by its extension. */
export const attachmentKind = (p: string): CockpitAttachment["kind"] => (IMAGE.test(p) ? "image" : /\.pdf$/i.test(p) ? "pdf" : "file");

/** Check dropped files: absolute, there, files, not private. Throws a message for the person. */
export function checkAttachments(paths: readonly string[]): CockpitAttachment[] {
  return paths.map((p) => {
    if (typeof p !== "string" || !path.isAbsolute(p)) throw new Error(`attachments are absolute paths: ${String(p)}`);
    const abs = path.resolve(p);
    if (isDeniedPath(abs, remotePrivatePaths())) throw new Error(`${abs} stays private: it can't be attached`);
    let st: fs.Stats;
    try {
      st = fs.statSync(abs);
    } catch {
      throw new Error(`${abs} isn't there`);
    }
    if (!st.isFile()) throw new Error(`${abs} isn't a file`);
    return { path: abs, name: path.basename(abs), kind: attachmentKind(abs) };
  });
}

/** The person's requests and the answers to them, for naming the conversation. */
export function turnsOf(items: CockpitItem[]): { prompt: string; final: string | null; at: number }[] {
  const turns: { prompt: string; final: string | null; at: number }[] = [];
  for (const i of items) {
    if (i.kind === "user") turns.push({ prompt: i.text, final: null, at: i.at });
    else if (i.kind === "text" && turns.length) turns.at(-1)!.final = i.text;
  }
  return turns;
}

// ── text ─────────────────────────────────────────────────

/** News for the person: "Claude “Bug hunt” is done." */
export function newsLine(a: Agent): string {
  const what = a.state === "done" ? "is done" : a.state === "needs_input" ? "needs input" : a.state === "failed" ? "failed" : "ended";
  return `${agentName(a)} ${what}.`;
}

/** The start of an answer as one plain line, for a notification. */
export function plainLine(md: string): string {
  const t = md.replace(/```[\s\S]*?```/g, " ").replace(/[*_`#>]|\[([^\]]*)\]\([^)]*\)/g, (_m, link) => link ?? "").replace(/\s+/g, " ").trim();
  return t.length > 160 ? `${t.slice(0, 159)}…` : t;
}

export function friendly(e: Error): string {
  if (e instanceof AiNotConfigured) return "Set up AI first: Settings → AI.";
  return `Something went wrong: ${e.message}`;
}

/** Old tool results go first when the history grows past `max` characters: a line says what was there (it can be read again; what the person said can't). */
export function trimHistory(messages: ModelMessage[], max: number): void {
  let size = JSON.stringify(messages).length;
  for (const m of messages) {
    if (size <= max) break;
    if (m.role !== "tool" || !Array.isArray(m.content)) continue;
    for (const part of m.content as { type: string; output?: { type: string; value: unknown } }[]) {
      if (part.type !== "tool-result" || !part.output || part.output.type !== "text") continue;
      const before = String(part.output.value).length;
      if (before < 400) continue;
      part.output = { type: "text", value: "(An earlier result, left out to save room: call the tool again if you need it.)" };
      size -= before;
    }
  }
}
