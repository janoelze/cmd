// The Cockpit's window (docs/64, phase 1) as a feature (kernel/features.ts): `cmd cockpit`
// asks the app to show or hide it. The window is the app's (main/cockpit.ts); the core only
// passes the request on as a cockpit.toggle event (protocol cockpit.ts).

import type { CockpitShellMethods } from "@cmd/protocol";
import type { CoreContext } from "../kernel/context.ts";
import type { Feature } from "../kernel/features.ts";
import type { HandlerSlice } from "../kernel/handlers.ts";

export const cockpitShellFeature = {
  id: "cockpit-shell",
  prefixes: ["cockpit"],
  handlers: (core: CoreContext): HandlerSlice<keyof CockpitShellMethods> => ({
    "cockpit.toggle": () => (core.broadcast({ type: "cockpit.toggle" }), null),
  }),
} satisfies Feature;
