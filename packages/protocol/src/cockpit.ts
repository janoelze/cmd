// The Cockpit (docs/64-cockpit.md): cmd's manager, one conversation above every workspace that
// knows what every agent is doing, keeps the person's direction and acts on it. The core owns
// the conversation (items, approvals, the direction it keeps); the Cockpit's window draws from
// cockpit.changed. The window itself is the app's (main/cockpit.ts): cockpit.toggle shows or
// hides it, and COCKPIT_SETTINGS (taken into SETTINGS_SCHEMA) holds its system-wide hotkey.

import type { AgentId, WindowId, WorkspaceId } from "./model.ts";
import type { Def } from "./settings.ts";

export const COCKPIT_SETTINGS = {
  "cockpit.hotkey": {
    title: "Cockpit hotkey",
    type: "string",
    default: "",
    placeholder: "Ctrl+Alt+Space",
    code: true,
    description: "Shows and hides the Cockpit from any app.",
    details: "Keys as in `keybindings.json`, like `Ctrl+Alt+Space`. Empty: only ⇧⌘C while cmd is in front, since other apps use that one too.",
  },
} as const satisfies Record<string, Def>;

// ── the conversation ─────────────────────────────────────

/** What the Cockpit's window and its menus call it; one place to rename. */
export const COCKPIT_TITLE = "Cockpit";

/** A tool call's state, as its row shows it: waiting is for your approval. */
export type CockpitToolState = "running" | "waiting" | "done" | "failed" | "denied";

/** A file the person dropped into the conversation: passed on as its path (agents read it themselves). */
export interface CockpitAttachment {
  /** Absolute. */
  path: string;
  /** Its file name. */
  name: string;
  /** By its extension. */
  kind: "image" | "pdf" | "file";
}

/** Who a direction entry is about: everything, a workspace, or one agent. */
export type DirectionScope = "global" | "workspace" | "agent";

/** Strategic: goals, priorities, constraints, how work is done. Tactical: a call on one issue, with an end. */
export type DirectionKind = "strategic" | "tactical";

/**
 * When a tactical entry ends: at a time (ms), when the Cockpit or the person says the issue is
 * done ("done"), or when the agent it is about exits ("agent-exits"). null: it doesn't end by itself.
 */
export type DirectionUntil = number | "done" | "agent-exits" | null;

/** Something the person said about where the work should go, kept and used in every turn. */
export interface DirectionEntry {
  /** "dir1", "dir2"…: what decisions cite; never reused. */
  id: string;
  /** In the person's words. */
  text: string;
  scope: DirectionScope;
  /** The workspace it is about (scope workspace, and an agent's). */
  workspaceId: WorkspaceId | null;
  /** The agent it is about (scope agent). */
  agentId: AgentId | null;
  /** Who it is about, as people say it ("cmd-tours", "Claude “Parser”"); null for global. */
  about: string | null;
  kind: DirectionKind;
  until: DirectionUntil;
  /** When it was said. */
  at: number;
  /** When it was last changed (corrected, narrowed). */
  updatedAt: number;
  /** When it ended (expired, done, or ended by the Cockpit); null while it holds. */
  endedAt: number | null;
}

/** A decision row's direction: the entry it applied, as it read then. */
export interface DecisionBasis {
  id: string;
  text: string;
}

export type CockpitItem =
  | { kind: "user"; id: string; at: number; text: string; attachments?: CockpitAttachment[] }
  /** What the Cockpit says; it grows while it streams. */
  | { kind: "text"; id: string; at: number; text: string }
  | {
      kind: "tool";
      id: string;
      at: number;
      /** The tool's name ("run", "look"). */
      tool: string;
      /** One line for people: what this step does ("Running the tests"). */
      why: string;
      /** Whether it changes something (marked on the board) or only looks. */
      acts: boolean;
      /** The workspace it acts in or reads ("cmd-tours › Parser"); null: across all of them. approvals.answer takes it. */
      workspaceId: WorkspaceId | null;
      /** That workspace's name, as the brief shows it. */
      workspace: string | null;
      /** The window it acts on or reads, when there is one. */
      target: WindowId | null;
      state: CockpitToolState;
      input: Record<string, unknown>;
      /** What it asks you to allow, in words. */
      ask?: string;
      /** Exactly what would happen: the text to type, a file's diff. */
      exact?: string;
      /** What "Always allow" would remember for this workspace. */
      offer?: string;
      /** It ran without asking: the person allows this here (the remembered approval's label). */
      remembered?: string;
      /** The result as the model got it, or why it failed or was denied. */
      output?: string;
      ms?: number;
    }
  | { kind: "error"; id: string; at: number; text: string }
  /** News the Cockpit was told without being asked: an agent it started is done, failed or needs input. */
  | { kind: "event"; id: string; at: number; text: string; workspaceId?: WorkspaceId | null }
  /** "Noted as direction: …": an entry added, changed or ended (`direct`). */
  | { kind: "direction"; id: string; at: number; change: "added" | "updated" | "ended"; entry: DirectionEntry }
  /**
   * What the Cockpit decided on the person's behalf (`decide`): what, for whom, and the direction it
   * applied; `extrapolated` when that direction only nearly covered it; `overruled` once the person corrected it.
   */
  | {
      kind: "decision";
      id: string;
      at: number;
      /** "dec1", "dec2"…: what a correction names. */
      ref: string;
      text: string;
      /** The agent it was for, as people say it; null when it was about a workspace. */
      agent: string | null;
      agentId: AgentId | null;
      workspaceId: WorkspaceId | null;
      workspace: string | null;
      direction: DecisionBasis | null;
      extrapolated: boolean;
      /** The message sent to the agent, when there was one. */
      message?: string;
      overruled?: { at: number; direction: DecisionBasis | null };
    }
  /** A monitor fired (docs/64, Monitors; phase 3): declared, nothing makes it yet. */
  | { kind: "monitor-fire"; id: string; at: number; monitorId: string; text: string };

export interface CockpitUsage {
  input: number;
  output: number;
  cacheRead: number;
}

export interface CockpitConversation {
  /** Stable for the conversation (the AI's session key); a new one with each New Conversation. */
  id: string;
  /** 1–3 nouns for what it is about, once its first turn ended; null until then. */
  name: string | null;
  items: CockpitItem[];
  /** A turn is running (thinking, calling tools or waiting for you). */
  busy: boolean;
  usage: CockpitUsage;
  model: string | null;
  /** The last turn's timing: until its first tool started, and in all. */
  latency: { firstStepMs: number | null; totalMs: number } | null;
}

/** A conversation put away by New Conversation, to open again. */
export interface CockpitPast {
  id: string;
  /** Its name, else its first request. */
  title: string;
  /** When it was last added to. */
  at: number;
  /** Requests in it. */
  requests: number;
}

/** The Cockpit changed: items added or updated (by id), its state, or the direction it keeps. Part of CoreEvent (rpc.ts). */
export type CockpitEvent = {
  type: "cockpit.changed";
  /** New or changed items, in order; replace those with the same id. */
  items?: CockpitItem[];
  /** The whole conversation was replaced (cockpit.reset, cockpit.open): `id` and `items` are the new one's. */
  reset?: boolean;
  id?: string;
  name?: string | null;
  busy?: boolean;
  usage?: CockpitUsage;
  model?: string | null;
  latency?: CockpitConversation["latency"];
  /** The direction in force, whole, when it changed. */
  direction?: DirectionEntry[];
};

/** `cmd cockpit`: show the Cockpit, or hide it when it's in front (the app's main process acts on it). Part of CoreEvent (rpc.ts). */
export type CockpitToggleEvent = { type: "cockpit.toggle" };

/** The Cockpit's RPC methods, part of `Methods` (rpc.ts). */
export interface CockpitMethods {
  /** Show or hide the Cockpit's window (`cmd cockpit`): broadcasts cockpit.toggle, which the app's main process acts on. */
  "cockpit.toggle": { params: {}; result: null };
  /** The conversation; changes arrive as cockpit.changed. */
  "cockpit.get": { params: {}; result: CockpitConversation };
  /**
   * Tell the Cockpit something. Starts a turn, or waits for the running one to end. `selected`: the
   * window the person means by "this". `attachments`: absolute paths of files dropped in (each must
   * exist, be a file and not be private).
   */
  "cockpit.send": { params: { text: string; selected?: WindowId | null; attachments?: string[] }; result: null };
  /** Stop the running turn: the model call and the tools it runs. */
  "cockpit.stop": { params: {}; result: null };
  /** Start a new conversation: the current one is put away (cockpit.history), a running turn stopped first. */
  "cockpit.reset": { params: {}; result: null };
  /** Past conversations, newest first. */
  "cockpit.history": { params: {}; result: CockpitPast[] };
  /** Go back to a past conversation: the current one is put away in its place. */
  "cockpit.open": { params: { id: string }; result: null };
  /** The direction in force (`ended`: the ended entries too, newest first after them). */
  "cockpit.direction": { params: { ended?: boolean }; result: DirectionEntry[] };
  /**
   * Edit a direction entry (the Direction sheet): its words, kind or end; `end` ends it now (kept,
   * so decisions citing it still read), `delete` removes it. Without `id`, adds one in the person's
   * words (global unless `workspaceId`). Returns the entry, null once deleted.
   */
  "cockpit.setDirection": { params: { id?: string; text?: string; kind?: DirectionKind; until?: DirectionUntil; workspaceId?: WorkspaceId | null; end?: boolean; delete?: boolean }; result: DirectionEntry | null };
}
