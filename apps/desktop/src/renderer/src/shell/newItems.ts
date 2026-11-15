// What New… (⌘N, the top bar's +) offers (docs/63, 5.1): the windows first (the four
// everyday ones, then cmd's others, then included plugins', then other plugins', each with
// its plugin's name), then the windows you made with Magic by last use, then Magic. Typing a
// URL or a path opens it; any other text makes a window of it. Each of the four runs its own
// command, so it opens where that command would; the rest are added by their ref.

import { COMMAND_BY_ID, prettyAccelerator, type CommandId, type Keybindings } from "../../../shared/commands.ts";
import type { PaletteItem } from "./Palette.tsx";
import { openPath } from "../lib/actions.ts";
import type { State } from "../lib/store.ts";
import { iconOr, type IconName } from "@cmd/ui";

/** Magic's row, last, in a group of its own with no label: it makes a window, it isn't one you made. */
export const MAGIC_GROUP = "";
export const NEW_GROUPS = ["Open", "Windows", "Made by you", MAGIC_GROUP];

/** The four everyday windows, by their commands; `label` where the type's title isn't the command's minus "New ". */
const FIXED: { id: CommandId; icon: IconName; label?: string }[] = [
  { id: "file.newTerminal", icon: "terminal-window" },
  { id: "file.newBrowser", icon: "globe" },
  { id: "file.newFiles", icon: "folder", label: "Files" },
  { id: "file.newText", icon: "file-text" },
];

/** An entry of the core's list (the store's `library`): a window type, or one you made. */
export type Entry = State["library"][number];

/** A row of New…: a palette item, and for a library entry the entry itself (its ref and source, for its own actions). */
export type NewItem = PaletteItem & { entry?: Entry };

/** Where an entry goes among the windows: cmd's, an included plugin's, another plugin's (community or linked). */
const block = (e: Entry): number => (e.source === "plugin" ? 2 : e.plugin ? 1 : 0);
const used = (e: Entry) => e.usedAt ?? e.createdAt ?? 0;

/**
 * The windows and the ones you made, in the order New… lists them. `pluginTitle` names a
 * community or linked plugin for its windows' hint (its id when it doesn't know).
 */
export function newItems(library: Entry[], bindings: Keybindings, run: (id: CommandId) => void, add: (ref: string) => void, pluginTitle: (id: string) => string | undefined = () => undefined): NewItem[] {
  const fixed = FIXED.map(({ id, icon, label }) => ({
    id,
    group: "Windows",
    // "New Terminal" → "Terminal": the picker is already New….
    label: label ?? COMMAND_BY_ID.get(id)!.label.replace(/^New /, ""),
    icon,
    hint: prettyAccelerator(bindings[id]?.[0]),
    run: () => run(id),
  }));
  const row = (e: Entry, group: string): NewItem => ({
    id: e.ref,
    group,
    label: e.title,
    icon: iconOr(e.icon, "sparkle"),
    ...(e.source === "plugin" && e.plugin ? { hint: pluginTitle(e.plugin) ?? e.plugin } : {}),
    entry: e,
    run: () => add(e.ref),
  });
  const windows = library
    .filter((e) => e.source !== "yours")
    .sort((a, b) => block(a) - block(b) || a.title.localeCompare(b.title))
    .map((e) => row(e, "Windows"));
  const yours = library
    .filter((e) => e.source === "yours")
    .sort((a, b) => used(b) - used(a))
    .map((e) => row(e, "Made by you"));
  return [...fixed, ...windows, ...yours];
}

/** A typed URL or path, to open in the window that suits it; `icon` where the picker's rows have them. */
export function openItems(query: string, group: string, o: { icon?: boolean } = {}): PaletteItem[] {
  const t = openableTarget(query);
  if (!t) return [];
  const icon: { icon?: IconName } = o.icon ? { icon: t.kind === "url" ? "globe" : "folder" } : {};
  return [{ id: `open-${t.kind}`, group, label: `Open ${t.value}`, hint: t.kind, ...icon, run: () => void openPath(t.value, "user") }];
}

/** Last: Make a Window with Magic, or, with text typed, a window made from it. */
export function magicItem(query: string, bindings: Keybindings, make: (prompt?: string) => void): PaletteItem[] {
  const q = query.trim();
  if (openableTarget(q)) return [];
  return q
    ? [{ id: "magic-prompt", group: MAGIC_GROUP, label: `Make “${q}” with Magic`, icon: "sparkle", run: () => make(q) }]
    : [{ id: "file.newMagic", group: MAGIC_GROUP, label: "Make a Window with Magic", icon: "sparkle", hint: prettyAccelerator(bindings["file.newMagic"]?.[0]), run: () => make() }];
}

/** Does typed text look like a URL or a path we can open? */
export function openableTarget(text: string): { kind: "url" | "path"; value: string } | null {
  const t = text.trim();
  if (!t || /\s/.test(t)) return null;
  if (/^[a-z][\w+.-]+:\/\//i.test(t) || /^(localhost(:\d+)?|127\.0\.0\.1)/i.test(t) || /^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(t)) {
    return { kind: "url", value: t };
  }
  if (/^(~|\/)/.test(t)) return { kind: "path", value: t };
  return null;
}
