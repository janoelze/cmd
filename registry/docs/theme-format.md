# The theme format

A theme's file, its fields, and its entry in `index.json`. To submit a theme, start at [Submit a theme](../README.md#submit-a-theme).

A theme is data, not a plugin: one `.json` file with the colours cmd draws with. Nothing in it runs, so cmd installs one without asking you to trust it (it still checks it, see [review.md](review.md)). cmd's own themes are in `packages/ui/src/themes/` in the cmd repository (the same shape, as TypeScript), a good place to start.

## The file

```json
{
  "id": "jan.sunrise",
  "title": "Sunrise",
  "appearance": "light",
  "colors": { "bg": "#fbf3e8", "bgSidebar": "#f6ead9", "bgElevated": "#fffaf2", "well": "#fffdf9", "text": "#3b2a1a", "textDim": "#86705a", "icon": "#6d5640",
              "accent": "#e07a2f", "link": "#c4621c", "match": "#f2c14e", "ink": "#3b2a1a", "scrim": "#1e140b",
              "stateNeeds": "#d9603b", "stateDone": "#5f9e4f", "stateWorking": "#3f7cc4", "stateIdle": "#b9a58f" },
  "terminal": { "foreground": "#3b2a1a", "cursor": "#e07a2f", "selectionBackground": "#f3dcc0",
                "black": "#3b2a1a", "red": "#c2452d", "green": "#5f8f3e", "yellow": "#b7811c", "blue": "#3f6fb0", "magenta": "#a1508f", "cyan": "#2f8a8a", "white": "#efe3d2",
                "brightBlack": "#86705a", "brightRed": "#d9603b", "brightGreen": "#77a854", "brightYellow": "#d49a2a", "brightBlue": "#5486c8", "brightMagenta": "#b86aa5", "brightCyan": "#45a0a0", "brightWhite": "#fffaf2" }
}
```

- `id` is lowercase letters, digits and dashes, best after your name and a dot (`jan.sunrise`), so it never clashes with someone else's. It can't be the id of a theme that comes with cmd (`dark`, `nord`, …). cmd keeps the file as `<id>.json`.
- `appearance` is `dark` or `light`: the theme is offered for that one (Settings → Appearance has a theme for each).
- Every colour is `#rrggbb` or `#rrggbbaa`: no colour names, no CSS functions, no URLs. `colors` and `terminal` need every key above; `terminal.background` is optional (the window's `well` when absent).
- `syntax` is optional: `keyword`, `string`, `number`, `comment`, `function`, `type`, `property`, `heading`, `punct`, `cursor`, `selection` (each unset one comes from the terminal's colours).
- `vars` is optional and sets a few more of cmd's tokens, only these: colours `on-accent`, `knob`, `folder`, `danger`, `warning`, `success`, `info`, `text-faint`, `bg-hover`, `bg-selected`, `separator`, `field-bg`, `popover-bg`, `code-bg`, `input-bg`, `control-bg`, `switch-off`, `window-bg`, `window-bar-bg`, `toolbar-bg`, `window-highlight`, `scrollbar-tint`, `media-ink`; numbers from 0 to 1 (as strings, `"0.5"`) `window-dim`, `window-elevation`, `focus-glow`, `disabled-opacity`.
- Any other field is an error, and the file may be at most 256 KB.

## The entry

```json
{
  "id": "jan.sunrise",
  "title": "Sunrise",
  "author": "Jan",
  "description": "A warm light theme, like the first hour of the day.",
  "appearance": "light",
  "repo": "https://github.com/jan/cmd-sunrise",
  "version": "1.0.0",
  "asset": "https://github.com/jan/cmd-sunrise/releases/download/v1.0.0/jan.sunrise.json",
  "sha256": "…64 hex digits…",
  "preview": { "background": "#fffdf9", "foreground": "#3b2a1a", "accent": "#e07a2f",
               "colors": ["#c2452d", "#5f8f3e", "#b7811c", "#3f6fb0", "#a1508f", "#2f8a8a", "#86705a", "#efe3d2"] }
}
```

- `asset` is the https URL of the theme's `.json`; `sha256` its 64 lowercase hex digits.
- `preview` is what the Library and the website draw before anyone installs the theme: `background` is the terminal's background (`terminal.background`, else `colors.well`), `foreground` the terminal's foreground, `accent` `colors.accent`, and `colors` exactly eight of the terminal's colours, **in this order: red, green, yellow, blue, magenta, cyan, bright black, white**. A catalogue may name each swatch by its place in that order. `cmd theme validate` writes it for you, and CI fails an entry whose `preview` isn't what the file gives.

## Updates

An update is a pull request that changes the entry's `version`, `asset` and `sha256`. A released version's file never changes, as for plugins.
