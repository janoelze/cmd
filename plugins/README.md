# Built-in plugins

Plugins that ship with cmd. A built-in plugin is a plugin like any other (docs/61): a folder with a `package.json` whose `cmd` block says what it adds, and up to two bundles, a core half and a view half, built with the same `build.mjs` as `cmd plugin new` makes. cmd's own features move here when they can be built on the public API without widening it just for themselves; the rest stay in the app.

One folder per plugin: `plugins/<name>/package.json`. The core's plugin host loads each as `source: "builtin"` from `<code root>/plugins` (`packages/core/src/plugins/discover.ts`): the checkout, or the shipped app (`scripts/stage-runtime.mjs` copies this folder to `Resources/runtime/plugins`).

## Rules

- **Public API only.** A built-in plugin imports `@cmd/api*` and React, nothing from `@cmd/core`, `@cmd/protocol`, `@cmd/ui` or the app. If it needs something the API lacks, the answer is a considered addition to the API (a minor bump, `pnpm api-report`, docs/61) that other plugins could use, not a private seam. A feature that can't be written without one stays in the app. (`test/imports.test.ts` doesn't check `plugins/` yet; reviewers do.)
- **Its id** has the publisher `cmd` (`cmd.timer`), so its window kinds are `plugin:cmd.timer/<window>`, its commands `plugin:cmd.timer.<command>` and its settings `plugins.cmd.timer.<key>`.
- **Turned off, never uninstalled.** A built-in plugin can be turned off in the Library, and keeps running in safe mode (`CMD_NO_PLUGINS=1`, Settings → Plugins → Load plugins), because it is part of cmd.
- **Linked, installed, built-in.** A plugin you link or install with the same id takes over from the built-in one, which is how a built-in plugin is developed: `cmd plugin link plugins/<name>`.
- **After adding or changing one**, run `node scripts/plugins-catalog.mjs`: `registry/builtin.json` lists what ships with cmd, and a test fails while it is stale.

What moves, in waves: 1 Timer, Now Playing, YouTube, Jam, Visualizer; 2 the viewers (JSON, Image, Markdown, Video, PDF, SQLite); 3 the data widgets (Recent Commands, Resources, Events, Stats, Journal, Live Diff, Workspace Actions, Agent Activity). Terminal, browser and inspector, files, text, the navigator, notifications, Magic and Operator stay in the app. See the folders here for what has moved so far.
