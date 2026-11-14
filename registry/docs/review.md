# Checks and review

What CI checks on a pull request, how to run it yourself, and what a maintainer looks at. Back to the [README](../README.md#what-happens-to-your-pull-request).

## What CI checks

`node scripts/validate.mjs` (Node 22 or later, no dependencies) runs on every pull request, from the target branch: a pull request never checks itself with its own scripts. A pull request that changes `index.json` may not also change `scripts/` or `.github/`: send those separately.

- `index.json` against the same rules cmd reads it with (the parser in `scripts/vendor/` is copied from cmd's source), and its plugins and its themes each sorted by id.
- For each new or changed theme entry: its file downloads (https, at most 256 KB), its sha256 is the entry's, it parses as a theme cmd can use ([theme format](theme-format.md)), its `id` and `appearance` are the entry's, its id isn't one of the themes that come with cmd, and `preview` is exactly what the file gives.
- For each new or changed entry: the asset downloads (https, at most 20 MB), its sha256 is the entry's, it unpacks as cmd unpacks it (plain files only, no links, nothing outside its folder, no two files at one path, at most 100 MB and 2,000 files), its `package.json` is a valid plugin manifest, and its id, version, API range, permissions and contributions match the entry. The files it names (`main`, `view`, `styles`, icons) are there, and it has no install scripts. A version already in the index keeps its `asset` and `sha256`.

## Run it locally

Before you open the pull request, run it the same way: `node scripts/validate.mjs`. `--offline` checks the index without downloading.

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

## Blocking

When a plugin (or some of its versions) turns out to be harmful or badly broken, a maintainer adds it to `blocked`:

```json
{ "id": "jan.pomodoro", "versions": "1.0.2", "reason": "1.0.2 deletes the timer's log folder. Update to 1.0.3." }
```

A theme is blocked the same way with `"kind": "theme"` (without it, a block is a plugin's). A theme file has no version once it is installed, so a theme's block with `versions` only stops those versions from installing; one without `versions` also turns the theme off where it is installed.

`versions` is one version (`1.0.2`) or a caret range (`^1.0.0`: 1.0.0 and later 1.x); leave it out to block every version. The next time cmd reads the index (and at startup, from the copy it kept), it refuses to install a blocked version and turns it off where it is installed, showing `reason` as its state. Write the reason for the people who have it installed: what's wrong and what to do.
