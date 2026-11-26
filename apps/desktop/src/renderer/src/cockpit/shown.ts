// Whether the Cockpit (docs/64) is shown, as app windows know it: main tells every page when
// it shows or hides (main/cockpit.ts). The top bar's button is pressed and View → Show Cockpit
// checked while it is.

import { useSyncExternalStore } from "react";
import { cmd } from "../lib/bridge.ts";

let shown = false;
const listeners = new Set<() => void>();
const set = (v: boolean) => {
  if (v === shown) return;
  shown = v;
  for (const fn of listeners) fn();
};
// Outside the app (tests, a plain browser) there is no bridge: never shown.
if (typeof cmd?.onCockpitShown === "function") {
  cmd.onCockpitShown(set);
  void cmd.cockpitShown().then(set, () => {});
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
 * waiting for you or with news (the attention tone), active monitors (in its label). Only
 * `shown` is known yet; the rest arrive with its conversation and monitors (docs/64, phases 2–3).
 */
export interface CockpitStatus {
  shown: boolean;
  busy: boolean;
  attention: boolean;
  monitors: number;
}

export function useCockpitStatus(): CockpitStatus {
  return { shown: useCockpitShown(), busy: false, attention: false, monitors: 0 };
}
