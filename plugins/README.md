# Built-in plugins

Plugins that ship with cmd: one folder per plugin (`plugins/<name>/package.json` with its
`cmd` block, id `cmd.<name>`), loaded by the core's plugin host as `source: "builtin"` from
`<code root>/plugins` (packages/core/src/plugins/discover.ts). They are features of cmd built only
on the plugin API, as anyone's plugin would be (docs/61). If one needs something the API lacks, the
answer is a considered addition to the API (a minor bump, `pnpm api-report`) that other plugins
could use, not a private seam; a feature that can't be written without one stays in the app. They import
`@cmd/api*`, React (in the view half)
and their own files, and Node's modules in the core half (`src/main.ts`, `src/core/`);
test/imports.test.ts holds them to that. A built-in plugin can be turned off (Library → Plugins)
but not uninstalled, and it keeps running in safe mode and whatever the community index's blocklist
says. The publisher `cmd` is theirs: the index refuses `cmd.*` entries, installing refuses `cmd.*`
ids, and an installed folder never takes a built-in plugin's place (discovery: linked over built-in
over installed); only `cmd plugin link` stands in for one, to develop it.

| Plugin | What it is |
| --- | --- |
| `nowplaying/` (cmd.nowplaying) | The Now Playing widget: reads what the Mac plays through its MediaRemote adapter (`native/`, built by postinstall) in the core half; its window and stylesheet in the view half. |
| `timer/` (cmd.timer) | The Timer widget: its state and alarms (core half), its window (view half). |

## Layout and build

- `src/main.ts` (core half), `src/core/` (what only it uses), `src/view.tsx` (view half),
  `src/view/` (what only it uses), anything else in `src/` shared by both (no Node, no React);
  `test/` for its own tests (vitest picks up `plugins/*/test`).
- Built like any plugin, with the esbuild configs of the template `cmd plugin new` writes
  (packages/cli/templates/plugin/build.mjs): `pnpm plugins:build` (scripts/build-plugins.mjs,
  `--watch` while you work). `dist/` is checked in, so the core, the app, tests and packaging load
  it with no build step; test/builtin-plugins.test.ts fails while a `dist/` is stale.
- `plugins/package.json` makes this folder a workspace package for the editor, typecheck
  (`plugins/tsconfig.json`, part of `pnpm typecheck`) and tests: `@cmd/api` and React resolve
  from `plugins/node_modules`. It is no plugin itself, and isn't packaged.

## Features that were part of cmd

A window type that moved into a plugin keeps its kind: `contributes.windows[].legacyKind`
("timer") makes the type's kind that word instead of `plugin:<id>/<name>`, so windows saved on
boards, `cmd open`/`window.open` scripts, tools and tests keep working, and New… and the Widget
Library list it with cmd's own widgets. Only built-in plugins may set it (anyone else's fails
to load). When the plugin is off, its windows stay and say so, and come back with it.

Packaging copies this folder into the app without sources, tests and node_modules
(`scripts/stage-runtime.mjs` → `Resources/runtime/plugins`). After adding one, run
`node scripts/plugins-catalog.mjs` (website/plugins-builtin.json lists what ships).
