// The Cockpit page's view of the core: every workspace, agent, terminal and window, kept
// current through a subscription to just those events (not the app's store, which follows
// every terminal's output), plus the settings for the theme and agent integration, the conversation's changes
// (conversation.ts) and the AI's status (ai/status.ts). The status column is built from it
// (model.ts statusOf).

import { useSyncExternalStore } from "react";
import type { CoreEvent } from "@cmd/protocol";
import { cmd } from "../lib/bridge.ts";
import { applyLookSettings } from "../lib/look.ts";
import { applyThemeSettings } from "../lib/theme.ts";
import type { StatusSource } from "./model.ts";

export interface Live extends StatusSource {
  connected: boolean;
  /** Agent integration (`agents.integration`): agents in cmd's terminals have cmd's tools. null until the core answered. */
  integration: boolean | null;
}

let live: Live = { connected: false, integration: null, workspaces: new Map(), agents: new Map(), panes: new Map(), windows: new Map() };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

const TYPES = ["workspace.updated", "workspace.removed", "agent.updated", "agent.removed", "pane.updated", "pane.removed", "window.updated", "window.removed", "settings.updated", "cockpit.changed", "ai.updated"] as const satisfies CoreEvent["type"][];

/** A copy of one map with `key` set (or removed: undefined). */
function put<V>(m: Map<string, V>, key: string, v: V | undefined): Map<string, V> {
  const next = new Map(m);
  if (v === undefined) next.delete(key);
  else next.set(key, v);
  return next;
}

function apply(e: CoreEvent): boolean {
  switch (e.type) {
    case "workspace.updated":
      live = { ...live, workspaces: put(live.workspaces, e.workspace.id, e.workspace.closedAt === null ? e.workspace : undefined) };
      return true;
    case "workspace.removed":
      live = { ...live, workspaces: put(live.workspaces, e.id, undefined) };
      return true;
    case "agent.updated":
      live = { ...live, agents: put(live.agents, e.agent.id, e.agent) };
      return true;
    case "agent.removed":
      live = { ...live, agents: put(live.agents, e.agentId, undefined) };
      return true;
    case "pane.updated":
      live = { ...live, panes: put(live.panes, e.pane.id, e.pane) };
      return true;
    case "pane.removed":
      live = { ...live, panes: put(live.panes, e.paneId, undefined) };
      return true;
    case "window.updated":
      live = { ...live, windows: put(live.windows, e.window.id, e.window) };
      return true;
    case "window.removed":
      live = { ...live, windows: put(live.windows, e.id, undefined) };
      return true;
    case "settings.updated":
      applyThemeSettings(e.snapshot.settings);
      applyLookSettings(e.snapshot.settings);
      if (!!e.snapshot.settings["agents.integration"] === live.integration) return false;
      live = { ...live, integration: !!e.snapshot.settings["agents.integration"] };
      return true;
    default:
      return false;
  }
}

/** Start following the core (once, at the page's start). */
export function followCore(): void {
  cmd.onEvent((e) => apply(e) && emit());
  cmd.onStatus(async (status) => {
    if (status !== "connected") {
      live = { ...live, connected: false };
      return emit();
    }
    try {
      const snap = await cmd.call("events.subscribe", { types: [...TYPES] });
      applyThemeSettings(snap.settings.settings);
      applyLookSettings(snap.settings.settings);
      live = {
        connected: true,
        integration: !!snap.settings.settings["agents.integration"],
        workspaces: new Map(snap.workspaces.map((w) => [w.id, w])),
        agents: new Map(snap.agents.map((a) => [a.id, a])),
        panes: new Map(snap.panes.map((p) => [p.id, p])),
        windows: new Map(snap.windows.map((w) => [w.id, w])),
      };
      emit();
    } catch {
      // The core went away again: the next connection subscribes.
    }
  });
}

export function useLive(): Live {
  return useSyncExternalStore(
    (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
    () => live,
  );
}
