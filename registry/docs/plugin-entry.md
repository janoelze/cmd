# A plugin's entry

What a plugin's entry in `index.json` looks like, and how to update one. To submit a plugin, start at [Submit a plugin](../README.md#submit-a-plugin).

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

## Fields

- `id` is `<publisher>.<name>`, the same as `cmd.id` in the plugin's `package.json`. The publisher is yours: use the same one for all your plugins.
- `api` is the plugin's `engines.cmd`: the plugin API versions it works with (not cmd's version), `^1.2.0` (1.2.0 and later 1.x) or an exact `1.2.0`. cmd installs a plugin only where its API is in that range, and the Library shows it as needing a newer (or made for an older) cmd otherwise.
- `asset` is an https URL of a `.tgz` of the plugin's folder (`package.json` at its root or under `package/`), at most 20 MB, 100 MB unpacked, 2,000 files; `sha256` is 64 lowercase hex digits.
- `icon` is a [Phosphor](https://phosphoricons.com) icon name or the https URL of an `.svg` or `.png`; leave it out and cmd draws one from the id.
- `permissions` and `contributes` must say what the plugin's `package.json` says: they are what people read before they install it, and cmd refuses to install a release that says otherwise. `contributes.windows` lists each window's title and its `role`, `widget` or `window`, so a catalogue can tell them apart; the rest are titles.

`scripts/validate.mjs` is the definition of the format: it runs cmd's own parser (see [review.md](review.md)).

## Updates

An update is a pull request that changes your entry's `version`, `asset` and `sha256` (and anything else that changed). A released version's asset never changes (CI fails a pull request that changes the `asset` or `sha256` of a version already in the index): release a new version instead. People see the update in the Library and choose when to install it; cmd never updates a plugin by itself.
