# Maintaining the index

How cmd reads this index, and where the checks come from. Back to the [README](../README.md).

[cmd](https://github.com/janoelze/cmd) is a macOS app for terminals and coding agents. The design of its plugins and themes is in [docs/61](https://github.com/janoelze/cmd/blob/master/docs/61-plugins.md) and [docs/62](https://github.com/janoelze/cmd/blob/master/docs/62-themes.md). The index is one file, [`index.json`](../index.json): for each plugin, where its prebuilt release is and that release's sha256, and for each theme, where its `.json` is and that file's sha256. Nothing here is code that runs in cmd.

cmd reads the index at most once a day (and when you press Check for Updates in the Library or run `cmd plugin search --refresh`), keeps a copy for when you're offline, and installs only a release whose sha256 matches the entry. It reads it from `https://raw.githubusercontent.com/janoelze/cmd-community/main/index.json` (one index for plugins and themes).

## This repository

`scripts/vendor/` is generated from cmd's own parser, not edited here: in [the cmd repository](https://github.com/janoelze/cmd/blob/master/registry), `node scripts/registry-vendor.mjs` refreshes it in `registry/`, the source of this repository, which is then copied here.
