// The Cockpit (docs/64): cmd's manager, one conversation in a floating window above every
// app, with every workspace's status beside it. Phase 1 here: showing and hiding it (the
// window is the app's, main/cockpit.ts) and its system-wide hotkey. Its settings are
// COCKPIT_SETTINGS (taken into SETTINGS_SCHEMA), its methods CockpitShellMethods (part of
// `Methods`), its event CockpitShellEvent (part of CoreEvent).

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

/** `cmd cockpit`: show the Cockpit, or hide it when it's in front (the app's main process acts on it). Part of CoreEvent (rpc.ts). */
export type CockpitShellEvent = { type: "cockpit.toggle" };

/** The Cockpit's window methods, part of `Methods` (rpc.ts). */
export interface CockpitShellMethods {
  /** Show or hide the Cockpit (`cmd cockpit`): broadcasts cockpit.toggle, which the app's main process acts on. */
  "cockpit.toggle": { params: {}; result: null };
}
