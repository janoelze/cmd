# Themes

**Status:** built (2026-11-14), branch `plugins`: themes as data, apart from plugins.

A theme is data, a plugin is code: they are separate concepts with separate lists, as at Obsidian. A theme is one JSON file in the shape the app draws with; nothing in it runs, so installing one asks for no trust. Until 2026-11-14 plugins could contribute themes (`contributes.themes`); that is gone (a manifest that still lists it is refused with a pointer here), and the test plugin's Sunrise theme is a standalone fixture (`apps/desktop/test/fixtures/themes/test.sunrise.json`).

## The file

`@cmd/ui`'s `Theme` (`packages/ui/src/themes/types.ts`): `id`, `title`, `appearance` (`dark` or `light`), `colors` (16 UI colours), `terminal` (xterm's 19, `background` optional), `syntax?`, `vars?`. Protocol declares the same shape as `ThemeData` (`packages/protocol/src/themes.ts`), since neither package may import the other; `test/theme-shape.test.ts` keeps the two types equal, protocol's `BUILTIN_THEME_IDS` equal to the built-ins, `THEME_VARS` within the kit's tokens, and every built-in theme a file `parseTheme` takes.

`parseTheme` is strict, as the file comes from strangers and its values reach style properties:

- ids are lowercase letters, digits and inner dashes, optionally after a publisher and a dot (`jan.sunrise`); never a built-in's id (a file with one is listed with an error, never applied, so a download can't stand in for `dark`);
- every colour is `#rrggbb` or `#rrggbbaa` (no names, functions, `url()` or anything else CSS reads);
- `vars` only names tokens in `THEME_VARS` (a few colours and four 0–1 numbers), each with the value kind it allows;
- unknown fields are errors, the title is one line of at most 80 characters, the file at most 256 KB.

The community index's README ([Submit a theme](https://github.com/janoelze/cmd-community#submit-a-theme)) is the reference for authors.

## Your themes

`~/.cmd/themes/<id>.json` (`CMD_THEMES_HOME` moves it; tests and e2e use a throwaway). The themes feature (`packages/core/src/themes/feature.ts`, `store.ts`) lists them (`themes.list`; a broken file, one named for another id or one with a built-in's id is listed with `error`, a blocked one with `blocked`), watches the folder (fs.watch, plus a cheap stat comparison every 3 s since fs.watch can miss a file rewritten in place) and broadcasts `themes.changed`. The app window and the Settings window register the usable ones with `registerTheme` (`renderer/src/lib/user-themes.ts`), so they appear in Settings → Appearance's gallery beside the built-ins and apply live; a setting naming a theme that went falls back to the built-in of its appearance, as unknown ids always did (`resolveTheme`).

## The community index

One index for plugins and themes ([janoelze/cmd-community](https://github.com/janoelze/cmd-community), read from `PLUGINS_INDEX_URL`, no setting; one copy kept by the plugin store's registry): `index.json` gains a top-level `themes` array.

```json
{ "id": "jan.sunrise", "title": "Sunrise", "author": "Jan", "description": "A warm light theme.", "appearance": "light",
  "repo": "https://github.com/jan/cmd-sunrise", "version": "1.0.0",
  "asset": "https://github.com/jan/cmd-sunrise/releases/download/v1.0.0/jan.sunrise.json", "sha256": "…",
  "preview": { "background": "#fffdf9", "foreground": "#3b2a1a", "accent": "#e07a2f", "colors": ["…8 colours…"] } }
```

`preview` is what Settings → Appearance and the website draw before anyone installs it: the terminal's background (else `colors.well`) and foreground, the accent, and the terminal's colours in a fixed order, red, green, yellow, blue, magenta, cyan, bright black, white (`PREVIEW_COLORS`, `themePreview`). `cmd theme validate` prints a ready entry; the registry's CI downloads each new or changed entry's file, checks its sha256, parses it, compares id, appearance and `preview` with what the file gives. A block with `"kind": "theme"` refuses to install it; without `versions` it also turns off an installed copy (a file has no version).

Install (`themes.install`): from the index by id, a file on this Mac, or a URL with its sha256 → at most 256 KB → sha256 → `parseTheme` → from the index, id and appearance must be the entry's → not a built-in's id, not blocked → `<home>/<id>.json` in one rename. Uninstall deletes the file. Methods `themes.list | registry | install | uninstall`: never reachable from a paired device; `themes.list` is `read` for agents' tools, the rest `never`.

## The app

- **Settings → Appearance → Themes** (docs/63; `settings/themes/`, `ThemesPage.tsx`, `ThemesArea.tsx`): Appearance (`theme.appearance`) and the themed Dock icon in one group, then one gallery of `ThemeCard`s (kit: a swatch in the theme's colours, its window lights and a few lines of code, with the name under it; in use: an accent ring, a check on the swatch and the name in bold) for one appearance at a time, Dark or Light beside the title (it follows `theme.appearance`, and a link turns it to its theme's). Yours first (Installed, with ⋯: Show in Finder, Uninstall…; a broken or blocked file says why), then the 29 built-in ones, then the community's you don't have (author under the name, description as the swatch's tooltip, Install with one press; blocked ones unavailable with the reason). Pressing a card sets `theme.dark` or `theme.light` by its appearance; those two keys stay in the layout, so settings search finds them as popups. One search looks through both appearances. Offline and missing-link rows sit above the grid; "Check for New Themes" below it. Themes only change colours, so there is no trust step.
- **`cmd theme ls | install ID|FILE|URL [--sha256] | uninstall ID | validate FILE`** (`packages/cli/src/themes.ts`). A theme is one file, so there is no `pack`.
- **`cmd://theme/<id>`** (and `cmd://plugin/<id>`, the website's Add to cmd): the packaged release app registers the scheme (electron-builder `protocols`, `setAsDefaultProtocolClient`; the dev build's config replaces the list, so it never takes the installed app's links). A link opens Settings (Plugins or Appearance) on that entry, scrolled into view and highlighted; only the kind and a valid id are read (`apps/desktop/src/shared/links.ts`), and nothing is installed until the person presses Install. Handled from `open-url` (held until the windows are there at a cold launch), argv and `second-instance` (which only fires once a single-instance lock is taken; cmd takes none today, so on Windows a link would start a second app). The parsing and the Settings focus are unit-tested; the OS handing a link to the packaged app was not exercised in the sandbox.

Tests: `packages/protocol/test/themes.test.ts` (parser, hostile values, index entries, blocks), `packages/core/test/themes.test.ts` (list, watch, install, uninstall, blocklist), `packages/cli/test/themes.test.ts`, `test/registry.test.ts` (the validator's theme checks), `test/theme-shape.test.ts`, `apps/desktop/test/settings-themes.test.ts`, `apps/desktop/test/links.test.ts`, e2e `theme-store`.
