// Stand-ins for the Library's stories: widget cards. The plugins' are in settings/plugins/fixtures.ts,
// the themes' in settings/themes/fixtures.ts.

import type { WidgetEntry } from "@cmd/protocol";

/** Widget cards for the Widgets area: one of yours, two from plugins (one with its own image), built-in ones. */
export const widgets: WidgetEntry[] = [
  { ref: "magic:w1", source: "yours", kind: "magic", title: "Weather · Lisbon", request: "The weather in Lisbon for the next days", icon: "sparkle", windows: [] },
  { ref: "type:plugin:jan.pomodoro/timer", source: "plugin", plugin: "jan.pomodoro", kind: "plugin:jan.pomodoro/timer", title: "Pomodoro", description: "Work in 25 minute blocks.", icon: "timer", windows: [] },
  { ref: "type:plugin:mira.linear/linear", source: "plugin", plugin: "mira.linear", kind: "plugin:mira.linear/linear", title: "Linear", description: "Your assigned Linear issues.", icon: "puzzle-piece", iconUrl: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%235E6AD2'/%3E%3Cpath d='M16 36 L28 48 L48 20' stroke='white' stroke-width='6' fill='none' stroke-linecap='round'/%3E%3C/svg%3E", windows: [] },
  { ref: "type:timer", source: "builtin", kind: "timer", title: "Timer", description: "A countdown that tells you when it's done.", icon: "timer", windows: [] },
  { ref: "type:agents", source: "builtin", kind: "agents", title: "Agent Activity", description: "Every agent at a glance: who is working, who waits for you, what just finished.", icon: "robot", windows: [] },
];
