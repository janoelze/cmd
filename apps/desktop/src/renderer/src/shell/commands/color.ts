// Window Colour (docs/67): a window's title bar in one of the theme's tints. A command each, so the
// menu bar, the palette and keybindings.json have them; right-click menus show them as one row of
// swatches in the theme's own colours.

import type { WindowId } from "@cmd/protocol";
import { currentTheme, themeTints, TINTS, type TintName } from "@cmd/ui/themes";
import { COMMAND_BY_ID, type CommandId } from "../../../../shared/commands.ts";
import type { MenuEntry } from "../../lib/context.ts";
import { getState } from "../../lib/store.ts";
import { setWindowColor, windowColor } from "../../lib/window-colors.ts";
import { registerCommands, runCommand, type Command } from "./registry.ts";

const idOf = (tint: TintName | null): CommandId => `window.color.${tint ?? "none"}`;

const color = (tint: TintName | null): Command => ({
  when: (c) => !!c.selected,
  run: (c) => setWindowColor(c.selected!, tint),
  checked: (c) => !!c.selected && windowColor(c.state, c.selected) === tint,
});

const CHOICES = [null, ...TINTS] as const;
registerCommands(Object.fromEntries(CHOICES.map((t) => [idOf(t), color(t)])));

/** A window's colours as a context-menu entry. */
export function colorEntry(windowId: WindowId): MenuEntry {
  const now = windowColor(getState(), windowId);
  const tints = themeTints(currentTheme());
  return {
    label: "Window Colour",
    swatches: CHOICES.map((t) => ({
      label: COMMAND_BY_ID.get(idOf(t))!.menuLabel!,
      color: t && tints[t].slice(0, 7),
      checked: t === now,
      run: () => runCommand(idOf(t), "other", { windowId }),
    })),
  };
}
