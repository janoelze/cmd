// The Cockpit's section of the Settings window (settings/layout.ts places it): its keys are
// COCKPIT_SETTINGS (protocol cockpit.ts).

import type { Section } from "../settings/layout.ts";

export const cockpitSettings: Section = { title: "Cockpit", items: ["cockpit.hotkey", "cockpit.wakeups", "cockpit.budget"] };
