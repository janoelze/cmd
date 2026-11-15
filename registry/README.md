# cmd community

Plugins and themes for [cmd](https://github.com/janoelze/cmd), the macOS app for terminals and coding agents. Everything here is one file, [`index.json`](index.json); the plugins and themes themselves live in their authors' repositories.

## Install something

Pick a plugin in Settings → Plugins (Browse community) or a theme in Settings → Appearance, press the website's Add to cmd, or use the CLI:

```sh
cmd plugin install <id>
cmd theme install <id>
```

Browse the catalogue at [endtime-instruments.org/cmd/plugins](https://endtime-instruments.org/cmd/plugins/).

## Submit a plugin

1. **Make it:** `cmd plugin new my-plugin`, then `cmd plugin link .` to load it while you work. Give `package.json` an `author`, a `description` and a `repository` on GitHub.
2. **Build and pack it:** `npm run build`, then `cmd plugin pack`. It prints the sha256 and a ready entry for the index.
3. **Release it:** create a release `v<version>` in your repository and attach the `.tgz`.
4. **Open a pull request** that adds the entry to `plugins` in `index.json`, sorted by id.

The entry's fields and how updates work are in [docs/plugin-entry.md](docs/plugin-entry.md). The authoring guide is [packages/api/README.md](https://github.com/janoelze/cmd/blob/master/packages/api/README.md).

## Submit a theme

A theme is one `.json` file of colours. Nothing in it runs.

1. **Make it:** put the file in `~/.cmd/themes/<id>.json` and cmd applies it live as you edit. Choose it in Settings → Appearance.
2. **Check it:** `cmd theme validate my-theme.json` names every problem, or prints the sha256 and a ready entry.
3. **Release it:** attach the file to a release (`v<version>`) of a public repository.
4. **Open a pull request** that adds the entry to `themes` in `index.json`, sorted by id.

The file format and the entry are in [docs/theme-format.md](docs/theme-format.md).

## What happens to your pull request

CI validates the index and downloads and checks every new or changed release. Run the same check yourself first: `node scripts/validate.mjs` (Node 22 or later; `--offline` skips the downloads). Then a maintainer reviews it. What CI checks and what a maintainer looks for are in [docs/review.md](docs/review.md).

## Trust

Plugins run with cmd's full access to your Mac, like an extension in VS Code, and their `permissions` are a promise, not a lock. So every plugin and every update is reviewed by a maintainer, and the index pins each release by its sha256: what you install is what was reviewed. Themes are colours only and run nothing. The whole model, and how a harmful plugin is blocked, is in [docs/trust.md](docs/trust.md).

## Maintaining

How cmd reads the index, and where `scripts/vendor/` comes from: [docs/maintaining.md](docs/maintaining.md).
