# cmd community plugins and themes

The index of plugins and themes anyone can install from cmd's Library (⇧⌘L: its Plugins and Themes areas), `cmd plugin install <id>` or `cmd theme install <id>`. [cmd](https://github.com/janoelze/cmd) is a macOS app for terminals and coding agents; the design of its plugins and themes is in [docs/61](https://github.com/janoelze/cmd/blob/master/docs/61-plugins.md) and [docs/62](https://github.com/janoelze/cmd/blob/master/docs/62-themes.md), and the plugin authoring guide is [packages/api/README.md](https://github.com/janoelze/cmd/blob/master/packages/api/README.md). It is one file, [`index.json`](index.json): for each plugin, where its prebuilt release is and that release's sha256, and for each theme, where its `.json` is and that file's sha256. The plugins and themes themselves live in their authors' repositories; nothing here is code that runs in cmd.

cmd reads this index at most once a day (and when you press Check for Updates in the Library or run `cmd plugin search --refresh`), keeps a copy for when you're offline, and installs only a release whose sha256 matches the entry. cmd reads it from `https://raw.githubusercontent.com/janoelze/cmd-community/main/index.json` (one index for plugins and themes).

## Submit a plugin

1. **Make it.** `cmd plugin new my-plugin` scaffolds one; `cmd plugin link .` loads it from its folder while you work. Give `package.json` an `author`, a `description` and a `repository` on GitHub.
2. **Build and pack it.** `npm run build`, then `cmd plugin pack`. It writes `my-plugin-<version>.tgz` and prints its sha256 and a ready entry for this index.
3. **Release it.** Create a release `v<version>` in your plugin's repository and attach the `.tgz`. The printed entry's `asset` already points there when `repository` is set.
4. **Open a pull request** here that adds the entry to `plugins` in `index.json`, sorted by id. CI checks it (below); a maintainer reviews it.

**An update** is a pull request that changes your entry's `version`, `asset` and `sha256` (and anything else that changed). A released version's asset never changes (CI fails a pull request that changes the `asset` or `sha256` of a version already in the index): release a new version instead. People see the update in the Library and choose when to install it; cmd never updates a plugin by itself.

## A plugin's entry

```json
{
  "id": "jan.pomodoro",
  "title": "Pomodoro",
  "description": "A pomodoro timer that tells your agents when you're on a break.",
  "author": "Jan",
  "repo": "https://github.com/jan/cmd-pomodoro",
  "icon": "timer",
  "version": "1.0.0",
  "api": "^1.0.0",
  "asset": "https://github.com/jan/cmd-pomodoro/releases/download/v1.0.0/pomodoro-1.0.0.tgz",
  "sha256": "…64 hex digits…",
  "permissions": ["agents"],
  "contributes": { "windows": [{ "title": "Pomodoro", "role": "widget" }], "commands": ["Start Pomodoro"], "settings": ["Block length"] }
}
```

- `id` is `<publisher>.<name>`, the same as `cmd.id` in the plugin's `package.json`. The publisher is yours: use the same one for all your plugins.
- `api` is the plugin's `engines.cmd`: the plugin API versions it works with (not cmd's version), `^1.2.0` (1.2.0 and later 1.x) or an exact `1.2.0`. cmd installs a plugin only where its API is in that range, and the Library shows it as needing a newer (or made for an older) cmd otherwise.
- `asset` is an https URL of a `.tgz` of the plugin's folder (`package.json` at its root or under `package/`), at most 20 MB, 100 MB unpacked, 2,000 files; `sha256` is 64 lowercase hex digits.
- `icon` is a [Phosphor](https://phosphoricons.com) icon name or the https URL of an `.svg` or `.png`; leave it out and cmd draws one from the id.
- `permissions` and `contributes` must say what the plugin's `package.json` says: they are what people read before they install it, and cmd refuses to install a release that says otherwise. `contributes.windows` lists each window's title and its `role`, `widget` or `window`, so a catalogue can tell them apart; the rest are titles.
- `scripts/validate.mjs` is the definition of the format: it runs cmd's own parser (below).

## Submit a theme

A theme is data, not a plugin: one `.json` file with the colours cmd draws with. Nothing in it runs, so cmd installs one without asking you to trust it (it still checks it, below).

1. **Make it.** Start from a theme you like: cmd's own are in `packages/ui/src/themes/` (the same shape, as TypeScript). Put the file in `~/.cmd/themes/<id>.json` and cmd applies it live as you edit: choose it in Settings → Appearance.
2. **Check it.** `cmd theme validate my-theme.json` names every problem, or prints the file's sha256 and a ready entry for this index, `preview` computed from the file.
3. **Release it.** Put the file in a public repository and attach it to a release (`v<version>`), so the file at that URL never changes.
4. **Open a pull request** here that adds the entry to `themes` in `index.json`, sorted by id. CI checks it; a maintainer looks at it.

An update is a pull request that changes the entry's `version`, `asset` and `sha256` (a released version's file never changes, as for plugins).

### The file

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

### The entry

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

- `preview` is what the Library and the website draw before anyone installs the theme: `background` is the terminal's background (`terminal.background`, else `colors.well`), `foreground` the terminal's foreground, `accent` `colors.accent`, and `colors` exactly eight of the terminal's colours, **in this order: red, green, yellow, blue, magenta, cyan, bright black, white**. A catalogue may name each swatch by its place in that order. `cmd theme validate` writes it for you, and CI fails an entry whose `preview` isn't what the file gives.
- `asset` is the https URL of the theme's `.json`; `sha256` its 64 lowercase hex digits.

## What CI checks

`node scripts/validate.mjs` (Node 22 or later, no dependencies) runs on every pull request, from the target branch: a pull request never checks itself with its own scripts. A pull request that changes `index.json` may not also change `scripts/` or `.github/`: send those separately.

- `index.json` against the same rules cmd reads it with (the parser in `scripts/vendor/` is copied from cmd's source), and its plugins and its themes each sorted by id.
- For each new or changed theme entry: its file downloads (https, at most 256 KB), its sha256 is the entry's, it parses as a theme cmd can use (below), its `id` and `appearance` are the entry's, its id isn't one of the themes that come with cmd, and `preview` is exactly what the file gives.
- For each new or changed entry: the asset downloads (https, at most 20 MB), its sha256 is the entry's, it unpacks as cmd unpacks it (plain files only, no links, nothing outside its folder, no two files at one path, at most 100 MB and 2,000 files), its `package.json` is a valid plugin manifest, and its id, version, API range, permissions and contributions match the entry. The files it names (`main`, `view`, `styles`, icons) are there, and it has no install scripts. A version already in the index keeps its `asset` and `sha256`.

Run it locally the same way before you open the pull request: `node scripts/validate.mjs` (`--offline` checks the index without downloading).

## Review checklist

A maintainer looks at what CI can't:

- [ ] The repository is public, and its source builds the released `.tgz` (the bundle isn't obfuscated or minified beyond what a bundler does).
- [ ] The plugin does what the description says, and nothing it doesn't say.
- [ ] `permissions` covers what the code does: network access, files, running programs, terminals, agents, stored keys.
- [ ] Network calls go where the README says, and nothing about you or your work is sent anywhere without saying so.
- [ ] No code is downloaded and run at run time (`eval`, remote `import()`).
- [ ] The id's publisher is the author's own, and the title doesn't imitate cmd or another plugin.
- [ ] An update's changes since the last reviewed version have been read.

For a theme, the file is all there is: its title doesn't imitate another theme, its description says what it looks like, and its text and terminal colours are readable on its backgrounds.

## The trust model, in plain words

**Plugins run with cmd's full access to your Mac.** A plugin's code runs inside cmd, like an extension in VS Code or a plugin in Obsidian: it can do anything cmd can, which is anything you can. There is no sandbox, and `permissions` are a promise the author makes, shown to you before you install, not a lock.

What keeps that safe enough:

- **You choose.** cmd installs a plugin only when you ask, and asks you to confirm first, with what it says it does.
- **Review.** Every plugin and every update enters this index by a pull request a maintainer reviews against the checklist above.
- **Pinned releases.** The index pins each release by its sha256, so what you install is exactly what was reviewed; a changed file doesn't install.
- **No scripts.** cmd never runs install scripts and never installs dependencies: a plugin arrives built.
- **Off switches.** Turn any plugin off in the Library. Settings → Plugins → Load plugins off (or `CMD_NO_PLUGINS=1`) starts cmd without any, except the ones that ship with it.
- **Isolation.** A plugin that throws is turned off and the reason shown; cmd keeps running.
- **Blocking**, below.

Install only plugins you trust, as you would any app.

## Blocking

When a plugin (or some of its versions) turns out to be harmful or badly broken, a maintainer adds it to `blocked`:

```json
{ "id": "jan.pomodoro", "versions": "1.0.2", "reason": "1.0.2 deletes the timer's log folder. Update to 1.0.3." }
```

A theme is blocked the same way with `"kind": "theme"` (without it, a block is a plugin's). A theme file has no version once it is installed, so a theme's block with `versions` only stops those versions from installing; one without `versions` also turns the theme off where it is installed.

`versions` is one version (`1.0.2`) or a caret range (`^1.0.0`: 1.0.0 and later 1.x); leave it out to block every version. The next time cmd reads the index (and at startup, from the copy it kept), it refuses to install a blocked version and turns it off where it is installed, showing `reason` as its state. Write the reason for the people who have it installed: what's wrong and what to do.

## This repository

`scripts/vendor/` is generated from cmd's own parser, not edited here: in [the cmd repository](https://github.com/janoelze/cmd/blob/master/registry), `node scripts/registry-vendor.mjs` refreshes it in `registry/`, the source of this repository, which is then copied here.
