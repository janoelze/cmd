# Window colours

**Status:** built (2026-12-25), branch `window-colors`.

A window's title bar can take a colour, to tell windows apart at a glance: right-click its title bar (or its row in the Navigator, or inside a terminal) and pick one from the row of swatches, as with Finder's tags. Also Window → Window Colour and the command palette ("Window Colour: Red"); each is a command (`window.color.<name>`), so keybindings.json can give it a shortcut.

## The colours

Eight names, the same in every theme: red, orange, yellow, green, teal, blue, purple, pink. A window stores the name, never a value, so it changes with the theme.

Each theme's version is made from its own colours (`packages/ui/src/themes/tints.ts`):

- **Hue:** that of the theme colour nearest the name's hue (terminal, accent and syntax colours, within 8°), else the name's own. Not by terminal slot: Rosé Pine's cyan is pink and Dracula's blue is purple.
- **Chroma:** one for all eight, the middle of the theme's terminal colours, so a muted theme gets a muted set.
- **Lightness:** one per appearance.

`themeVars` sets them as `--tint-<name>`. A theme can set its own in `vars` (`"tint-red": "#…"`, `THEME_VARS`). The kit's `WindowBar tint` mixes `--window-tint-mix` of it over `--window-bar-bg`, and writes on it in the theme's text colour moved toward white or black (`--window-tint-pole`): a tint takes contrast from the text, and Solarized's has none to spare. `packages/ui/test/tints.test.ts` checks every built-in theme: the eight can be told apart, and the text stays readable. See them all in the UI Workbench: `pnpm workbench ui/window EveryTheme`.

Only the title bar is coloured: the outline already says selected or needs you. The selected title bar's own tint (`ui.focusTitleBar`) mixes over the colour.

## Where it is kept

In the workspace's view, `window.colors` (window id → name; `renderer/src/lib/window-colors.ts`), beside the rest of the layout. So it survives restarts, and a reopened window (same id) has its colour back. A window that moves to another workspace takes it along, whoever moved it: the lookup finds it in the old workspace's view at once, and `useColorsFollow` moves the entry. Ids that are neither open nor reopenable go at the next change.

## The menu

Native, like cmd's other context menus. macOS 14 and later draw the row (Electron's `palette` menu type); elsewhere it is a submenu with the same swatches and a checkmark. The swatches are drawn as bitmaps in the theme's colours (`main/swatch.ts`), the current one with a check in it.
