# cmd community plugins

The index of plugins anyone can install from cmd's Library (⇧⌘L, its Plugins area, or `cmd plugin install <id>`). The design is in [docs/61](../docs/61-plugins.md); the authoring guide is `packages/api/README.md`. It is one file, [`index.json`](index.json): for each plugin, where its prebuilt release is and that release's sha256. The plugins themselves live in their authors' repositories; nothing here is code that runs in cmd.

cmd reads this index at most once a day (and when you press Check for Updates in the Library or run `cmd plugin search --refresh`), keeps a copy for when you're offline, and installs only a release whose sha256 matches the entry. The index's address is the `plugins.registry` setting.

## Submit a plugin

1. **Make it.** `cmd plugin new my-plugin` scaffolds one; `cmd plugin link .` loads it from its folder while you work. Give `package.json` an `author`, a `description` and a `repository` on GitHub.
2. **Build and pack it.** `npm run build`, then `cmd plugin pack`. It writes `my-plugin-<version>.tgz` and prints its sha256 and a ready entry for this index.
3. **Release it.** Create a release `v<version>` in your plugin's repository and attach the `.tgz`. The printed entry's `asset` already points there when `repository` is set.
4. **Open a pull request** here that adds the entry to `plugins` in `index.json`, sorted by id. CI checks it (below); a maintainer reviews it.

**An update** is a pull request that changes your entry's `version`, `asset` and `sha256` (and anything else that changed). A released version's asset never changes (CI fails a pull request that changes the `asset` or `sha256` of a version already in the index): release a new version instead. People see the update in the Library and choose when to install it; cmd never updates a plugin by itself.

## The entry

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
  "contributes": { "windows": [{ "title": "Pomodoro", "role": "widget" }], "commands": ["Start Pomodoro"], "settings": ["Block length"], "themes": [] }
}
```

- `id` is `<publisher>.<name>`, the same as `cmd.id` in the plugin's `package.json`. The publisher is yours: use the same one for all your plugins.
- `api` is the plugin's `engines.cmd`: the plugin API versions it works with (not cmd's version), `^1.2.0` (1.2.0 and later 1.x) or an exact `1.2.0`. cmd installs a plugin only where its API is in that range, and the Library shows it as needing a newer (or made for an older) cmd otherwise.
- `asset` is an https URL of a `.tgz` of the plugin's folder (`package.json` at its root or under `package/`), at most 20 MB, 100 MB unpacked, 2,000 files; `sha256` is 64 lowercase hex digits.
- `icon` is a [Phosphor](https://phosphoricons.com) icon name or the https URL of an `.svg` or `.png`; leave it out and cmd draws one from the id.
- `permissions` and `contributes` must say what the plugin's `package.json` says: they are what people read before they install it, and cmd refuses to install a release that says otherwise. `contributes.windows` lists each window's title and its `role`, `widget` or `window`, so a catalogue can tell them apart; the rest are titles.
- `scripts/validate.mjs` is the definition of the format: it runs cmd's own parser (below).

## What CI checks

`node scripts/validate.mjs` (Node 22 or later, no dependencies) runs on every pull request, from the target branch: a pull request never checks itself with its own scripts. A pull request that changes `index.json` may not also change `scripts/` or `.github/`: send those separately.

- `index.json` against the same rules cmd reads it with (the parser in `scripts/vendor/` is copied from cmd's source), and its entries sorted by id.
- For each new or changed entry: the asset downloads (https, at most 20 MB), its sha256 is the entry's, it unpacks as cmd unpacks it (plain files only, no links, nothing outside its folder, no two files at one path, at most 100 MB and 2,000 files), its `package.json` is a valid plugin manifest, and its id, version, API range, permissions and contributions match the entry. The files it names (`main`, `view`, `styles`, icons, themes) are there, and it has no install scripts. A version already in the index keeps its `asset` and `sha256`.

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

`versions` is one version (`1.0.2`) or a caret range (`^1.0.0`: 1.0.0 and later 1.x); leave it out to block every version. The next time cmd reads the index (and at startup, from the copy it kept), it refuses to install a blocked version and turns it off where it is installed, showing `reason` as its state. Write the reason for the people who have it installed: what's wrong and what to do.

## This repository

This folder is a template kept in cmd's repository (`registry/`), copied as is into the public index repository. In cmd's repository, `node scripts/registry-vendor.mjs` refreshes `scripts/vendor/` from cmd's parser (cmd's tests fail while the copy is stale), and `node scripts/plugins-catalog.mjs` writes `builtin.json`, the catalogue of what ships with cmd (its own window types and the plugins included with it) that the website lists beside this index.
