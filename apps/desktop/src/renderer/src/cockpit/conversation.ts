// The Cockpit's conversation as the core keeps it (docs/64; protocol cockpit.ts): cockpit.get,
// then cockpit.changed (items merged by id, a reset replacing them), loaded again on every
// connect (a restarted core knows it from its database). The direction it keeps and its monitors come with it.
// Read by the Cockpit's page, and by app windows for the top bar's button (shown.ts).

import { useSyncExternalStore } from "react";
import type { CockpitConversation, CockpitEvent, CockpitGrants, CockpitItem, CockpitMonitors, DirectionEntry } from "@cmd/protocol";
import { cmd } from "../lib/bridge.ts";

let conv: CockpitConversation | null = null;
let direction: DirectionEntry[] | null = null;
let monitors: CockpitMonitors | null = null;
let grants: CockpitGrants | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));

/** Items merged by id: a changed one replaces its old self, a new one goes last. */
export function mergeItems(items: CockpitItem[], next: CockpitItem[] = []): CockpitItem[] {
  let out = items;
  for (const item of next) {
    const i = out.findIndex((x) => x.id === item.id);
    out = i >= 0 ? out.map((x, j) => (j === i ? item : x)) : [...out, item];
  }
  return out;
}

/** A conversation after a cockpit.changed. */
export function applyChange(c: CockpitConversation, e: CockpitEvent): CockpitConversation {
  return {
    ...c,
    ...(e.reset ? { id: e.id ?? c.id, latency: null } : {}),
    items: mergeItems(e.reset ? [] : c.items, e.items),
    ...(e.busy !== undefined ? { busy: e.busy } : {}),
    ...(e.name !== undefined ? { name: e.name } : {}),
    ...(e.usage ? { usage: e.usage } : {}),
    ...(e.model !== undefined ? { model: e.model } : {}),
    ...(e.latency !== undefined ? { latency: e.latency } : {}),
  };
}

const listeners2 = new Set<(e: CockpitEvent) => void>();
/** Every change as it comes (shown.ts marks news that arrived while the Cockpit was hidden). */
export const onCockpitChange = (fn: (e: CockpitEvent) => void) => (listeners2.add(fn), () => void listeners2.delete(fn));

async function load(): Promise<void> {
  if (!cmd.has("cockpit.get")) return;
  try {
    conv = await cmd.call("cockpit.get", {});
    direction = await cmd.call("cockpit.direction", {});
    monitors = cmd.has("cockpit.monitors") ? await cmd.call("cockpit.monitors", {}) : null;
    grants = cmd.has("cockpit.grants") ? await cmd.call("cockpit.grants", {}) : null;
    changed();
  } catch {
    // the core went away again: the next connect loads it
  }
}

let started = false;
/** Follow the core's conversation (once per page; the page must get cockpit.changed). */
export function followConversation(): void {
  if (started) return;
  started = true;
  cmd.onEvent((e) => {
    if (e.type !== "cockpit.changed") return;
    if (conv) conv = applyChange(conv, e);
    if (e.direction) direction = e.direction;
    if (e.monitors) monitors = e.monitors;
    if (e.grants) grants = e.grants;
    for (const fn of listeners2) fn(e);
    changed();
  });
  cmd.onStatus((s) => void (s === "connected" && load()));
}

/** The conversation, null until the core answered. */
export function useConversation(): CockpitConversation | null {
  return useSyncExternalStore(subscribe, () => conv);
}
export const conversation = () => conv;

/** The direction in force, null until the core answered. */
export function useDirection(): DirectionEntry[] | null {
  return useSyncExternalStore(subscribe, () => direction);
}

/** The monitors it set itself and the wake-up budget, null until the core answered. */
export function useMonitors(): CockpitMonitors | null {
  return useSyncExternalStore(subscribe, () => monitors);
}

/** Its shepherd grants and the agents it directed while you were away, null until the core answered. */
export function useGrants(): CockpitGrants | null {
  return useSyncExternalStore(subscribe, () => grants);
}

export const cockpitCall = {
  unwatch: (id: string) => cmd.call("cockpit.unwatch", { id }),
  send: (text: string, attachments: string[]) => cmd.call("cockpit.send", { text, attachments }),
  stop: () => cmd.call("cockpit.stop", {}),
  reset: () => cmd.call("cockpit.reset", {}),
  open: (id: string) => cmd.call("cockpit.open", { id }),
  history: () => cmd.call("cockpit.history", {}),
  answer: (workspaceId: string, itemId: string, allow: boolean, reason?: string, keep?: "always" | "agent") => cmd.call("approvals.answer", { workspaceId, itemId, allow, reason, scope: keep ?? "once" }),
  setDirection: (p: { id?: string; text?: string; end?: boolean; delete?: boolean }) => cmd.call("cockpit.setDirection", p),
};
