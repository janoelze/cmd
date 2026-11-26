// Whether the Cockpit (docs/64) is shown, as app windows know it: main tells every page when
// it shows or hides (main/cockpit.ts). The top bar's button is pressed and View → Show Cockpit
// checked while it is.

import { useSyncExternalStore } from "react";
import { cmd } from "../lib/bridge.ts";
import { followConversation, onCockpitChange, useConversation, useMonitors } from "./conversation.ts";

let shown = false;
const listeners = new Set<() => void>();
/** It said something while it was hidden (an answer to news, a reply to `cmd cockpit say`): until it's shown. */
let unseen = false;
const emit = () => listeners.forEach((fn) => fn());
const set = (v: boolean) => {
  if (v === shown) return;
  shown = v;
  if (v) unseen = false;
  emit();
};
// Outside the app (tests, a plain browser) there is no bridge: never shown.
if (typeof cmd?.onCockpitShown === "function") {
  cmd.onCockpitShown(set);
  void cmd.cockpitShown().then(set, () => {});
  followConversation();
  onCockpitChange((e) => {
    if (shown || unseen || !e.items?.some((i) => i.kind === "text")) return;
    unseen = true;
    emit();
  });
}

export const cockpitShown = () => shown;
export function useCockpitShown(): boolean {
  return useSyncExternalStore(
    (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
    () => shown,
  );
}

/**
 * What the top bar's button carries about the Cockpit: shown (pressed), working (a spinner),
 * waiting for your approval or with news it told while hidden (the attention tone), active
 * monitors (in its label).
 */
const useUnseen = () =>
  useSyncExternalStore(
    (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
    () => unseen,
  );

export interface CockpitStatus {
  shown: boolean;
  busy: boolean;
  attention: boolean;
  monitors: number;
}

export function useCockpitStatus(): CockpitStatus {
  const conv = useConversation();
  const shown = useCockpitShown();
  const unseen = useUnseen();
  const monitors = useMonitors();
  const waiting = !!conv?.items.some((i) => i.kind === "tool" && i.state === "waiting");
  return { shown, busy: !!conv?.busy, attention: waiting || unseen, monitors: monitors?.monitors.length ?? 0 };
}
