# Plugins

**Status:** partly built: the plugin API (`@cmd/api` 1.0.0), the host in the core and the app, Settings → Plugins, `cmd plugin`, the community index template and the store are built and merged on branch `plugins`. What has moved into built-in plugins is listed in `plugins/` (see its README). The public community index repository, publishing `@cmd/api` to npm (the package is ready, `pnpm api:pack`; it waits for Jan's go) and everything under "Not in 1.0" are not done.

> Status (2026-11-14), branch `plugins`: built: manifest and API range check (`protocol/src/plugins.ts`, `plugin-check.ts`), `@cmd/api` with its API report, the host (`packages/core/src/plugins/`), the app's loader and adapters (`renderer/src/plugins/`, `main/plugins.ts`), Settings → Plugins (Included, Installed, Browse community), the Plugins menu, the store (`install.ts`, `registry.ts`, `archive.ts`), `cmd plugin …`, `registry/`, e2e scenarios `plugins` and `plugin-store`; Timer and Now Playing are built-in plugins. Themes were taken out of plugins (2026-11-14): a theme is data, its own concept, [docs/62](62-themes.md). Open: the decisions in "Open decisions".

Plugins let anyone add windows, commands and settings to cmd (themes are data, not plugins: [docs/62](62-themes.md)), and let cmd's own small windows and viewers be built the same way. A plugin is a folder with a `package.json` and up to two bundles: a core half that runs in the core, and a view half that draws in the app. Both talk to cmd through one versioned API, `@cmd/api`, which has its own version number and a checked-in report of its surface so it cannot change by accident. Plugins are trusted code with no sandbox; people see what a plugin says it does before they install it.

Read first: this doc, `packages/api/README.md` (the authoring guide), the community index's README ([janoelze/cmd-community](https://github.com/janoelze/cmd-community), source `registry/`), docs/09 (window types, which plugins register), docs/16 (windows Magic makes; its Library is gone, docs/63), docs/58 (Quick Commands, the precedent for commands that come and go at run time).

## Why

Everything cmd can show is built in. A new viewer or widget means a change to the app, a release, and a decision about whether it belongs. Magic makes windows from a prompt, but they are one-offs in a sandbox with a fixed format, not things you share, version or install.

An earlier attempt, **Widgets V3** (branch `widgets-v3`, about 52,000 lines), made windows packages: one sandboxed Deno process per window, a custom React reconciler that sent UI trees over a wire, a mirrored element API, grants sheets and a fake host. It was dropped as over-engineered, and it was not a core capability: it could only add windows, not commands, settings, themes or window types, and cmd's own features could not use it. Kept from it: `package.json` as the manifest, an API version separate from the app's, and a thin registry. Nothing of its runtime was reused.

This design starts from the other side. cmd already has registries (window types and their views, commands, the settings schema, themes, features). They become dynamic, a thin API in the product's own words sits over them, and cmd's own features use it where they can.

## What others do

| | Manifest | Code | UI | Index |
|---|---|---|---|---|
| **VS Code** | `package.json` with `engines.vscode`, `contributes` | `activate(context)`, disposables, one extension host process | Webviews, or contribution points; no shared kit | Marketplace |
| **Obsidian** | `manifest.json` with `minAppVersion` | `onload` / `onunload`, registrations undone on unload | Plain DOM in the app's own page, with its CSS variables | A PR-reviewed list of repositories; releases pinned by version |
| **Grafana** | `plugin.json` | A bundle that imports `@grafana/ui`, `react` and `@grafana/data` as externals the host provides | The host's React and kit | Catalogue |
| **Zed** | `extension.toml` | WebAssembly | Declarative | A PR-reviewed index |
| **Raycast** | `package.json` with `commands` | React in their runtime | Their components only | Store, reviewed |

What cmd takes: a manifest with a host API range, `activate` plus disposables, host-provided UI modules as externals, and a PR-reviewed index with pinned hashes. What nobody has: a stable UI facade over the internal kit. Grafana plugins break on `@grafana/ui` and React majors, because the plugin sees the kit itself. cmd puts the promise lower (CSS tokens) and treats the kit and React as opt-in modules whose types the API owns.

## Principles

1. **Trusted code, said plainly.** No sandbox, no per-call grants. Safety comes from disclosure, review, pinned hashes, a blocklist and switches.
2. **One API, in the product's words.** Workspaces, windows, agents, terminals, commands, settings. Never `Methods` or `CoreContext`.
3. **The API only grows within a major.** A report of its surface is checked in; changing the surface without the right version bump fails a test.
4. **A plugin owns its UI.** The view contract is a DOM container. React and the kit are opt-in, provided by the app so there is one of each.
5. **Declarative first.** What a plugin adds is in its `package.json`, read without running code, so New…, the palette, menus, Settings and `open` know before anything loads.
6. **Mistakes stay the plugin's.** A throwing plugin is turned off and says why; the core carries on.
7. **First-party code uses the public API** where it can be built on it without widening it for itself.
8. **The registry is thin.** An index file in a repository, not a service.

## Names

A **plugin** is the package you install. **Windows, commands and settings** are what a plugin contributes. A theme is not a plugin's: it is one JSON file of its own (docs/62). "Widget" is retired as a user-facing word (docs/63): it stays only as the manifest's `role: "widget"`, a small glanceable window. The word "extension" is not used; the codebase already said plugin and reserves `plugins.<id>.*` in the settings.

| Thing | Name | Example |
|---|---|---|
| Plugin id | `<publisher>.<name>`, lowercase letters, digits, inner dashes | `jan.pomodoro` |
| Window kind | `plugin:<id>/<name>` (a built-in plugin's window may keep a kind of cmd's: `legacyKind`) | `plugin:jan.pomodoro/timer` |
| Command id | `plugin:<id>.<name>` | `plugin:jan.pomodoro.start` |
| Setting key | `plugins.<id>.<key>`, key in camelCase words joined by dots | `plugins.jan.pomodoro.minutes` |
| Log scope | `plugin:<id>` | |
| Package | `@cmd/api` in `packages/api` | |

Names inside a plugin (`timer`, `start`) are lowercase letters, digits and dashes. The helpers are in `protocol/src/plugins.ts` (`pluginKind`, `pluginCommandId`, `pluginSettingKey` and their `parse…`).

## The manifest

A plugin's `package.json` is its manifest. `engines.cmd` is a range of the **API** version, not of the app: `^1.2.0` (1.2.0 and later 1.x; for 0.x the same minor, npm's caret) or an exact `1.2.0`, nothing else. The `cmd` block holds the rest. `parsePluginManifest` (`protocol/src/plugin-check.ts`) is the one parser: the core, `cmd plugin validate` and the registry's CI all use it, and it names every problem with where it is. Unknown fields in the `cmd` block are errors (a typo would do nothing).

```json
{
  "name": "pomodoro",
  "version": "1.0.0",
  "description": "A pomodoro timer.",
  "license": "MIT",
  "engines": { "cmd": "^1.0.0" },
  "cmd": {
    "id": "jan.pomodoro",
    "title": "Pomodoro",
    "icon": "timer",
    "main": "dist/main.js",
    "view": "dist/view.js",
    "styles": "dist/view.css",
    "permissions": ["agents"],
    "contributes": {
      "windows": [{ "name": "timer", "title": "Pomodoro", "role": "widget", "description": "Work in 25 minute blocks.", "opens": { "extensions": ["pomo"] } }],
      "commands": [{ "name": "start", "title": "Start Pomodoro", "keys": "CmdOrCtrl+Alt+P" }],
      "settings": [{ "key": "minutes", "title": "Block length", "type": "number", "default": 25, "description": "Minutes per block." }]
    }
  }
}
```

The full field reference is in `packages/api/README.md`. Three rules matter for the design:

- `main`, `view` and `styles` are optional. `contributes.themes` is refused with a pointer to `cmd theme validate`. A plugin that contributes windows must have a `view` (its view half draws them); a window type without a core half keeps whatever it was opened with as its state.
- `permissions` is a fixed vocabulary (`network`, `files`, `shell`, `terminals`, `agents`, `secrets`) with one line of copy each, shown before install. It is disclosure; nothing enforces it.
- `scripts` is never run, install scripts included. Plugins arrive prebuilt.

A window's `legacyKind` (`"timer"`) makes its type's kind that word instead of `plugin:<id>/<name>`, so a feature that moved out of the app into a built-in plugin keeps the windows saved on boards, `cmd open` scripts, tools and tests. Only built-in plugins may set it; anyone else's plugin fails to load with it. Such a type is listed with cmd's own windows in New….

## The two halves

```
apps/desktop renderer  ──  view half  (browser, DOM, optional React)   ─┐
                                                                         ├─ plugins.call / plugins.event
packages/core          ──  core half  (Node, in the core process)       ─┘
```

They mirror the app. The **core half** (`@cmd/api`) runs in the core process with the state: the window type's `create` and `update`, command handlers, rpc handlers, app events, storage, agents, terminals. The **view half** (`@cmd/api/view`) runs in each app window with the screen: what a window draws, its menus, view commands, toasts. A plugin can have either or both. The halves talk through `rpc`: the view half calls `rpc.call(method, params)`, which reaches the core half's `rpc.handle(method, (params, caller) => …)` over `plugins.call`; `caller.from` is `"view"` (the app said it is the app when it connected, at `core.hello`), `"cli"` (any other client) or `"core"` (from inside the core), and says no workspace: a view half serves every workspace of its app window, so a handler that needs one takes it in its params. The core half sends events with `rpc.emit`, which arrive as `plugins.event` to `rpc.on(event, …)` in every window. `cmd plugin call <id> <method> [JSON]` reaches the same handlers.

Every `activate(cmd)` gets one context (`PluginContext` or `ViewContext`). Everything registered returns a `Disposable`; `cmd.subscriptions` is disposed when the half deactivates, and the host takes back whatever a plugin forgot to.

## The API

`@cmd/api` is `packages/api`. It must not import `@cmd/core` or app code; it owns its model types (`Workspace`, `Window`, `Agent`, `Terminal`), small shapes the host maps from the app's own. Every export and member carries `@since`. Core-half calls into the app are async, so the core half could move to a process of its own later without an API change.

| Entry | For | Holds |
|---|---|---|
| `@cmd/api` | core half | `definePlugin`, `PluginContext`, the model types, `AppEvents`, `APP_EVENTS`, `AppSettings`, `APP_SETTINGS`, `WindowKind`, `WINDOW_KINDS`, `API_VERSION` |
| `@cmd/api/view` | view half | `defineView`, `ViewContext`, `WindowHandle`, `WindowViewProvider`, `Command`, menu and status types. DOM and the context only: no hooks, no components |
| `@cmd/api/react` | view half, opt-in | `reactView`, `useWindow`, `useView`, `useWindows`, `useWorkspace`, `useAgents`, `useTerminals`, `useSetting`, `useRpc`, `useRpcEvent` |
| `@cmd/api/ui` | view half, opt-in | The kit under API-owned prop types (below) |
| `@cmd/api/tokens` | either | `TOKENS` (the stable CSS custom properties), `token(name)` |

**Core half, by namespace** (`PluginContext`):

| Namespace | Members |
|---|---|
| `api` | `version`, `has(member)` ("agents.start") |
| `plugin` | `id`, `version`, `path` |
| `subscriptions`, `log` | the disposables; a logger in scope `plugin:<id>` |
| `commands` | `register(name, handler)`, `execute(id, …args)` |
| `windows` | `registerType(name, { create, update?, fromTarget?, remoteState? })`, `list`, `get`, `open`, `update`, `close`, `onDidChange` |
| `workspaces` | `list`, `current`, `onDidChange` |
| `agents` | `list`, `onDidChange`, `start({ kind, prompt?, cwd?, name?, workspace? })`, `send(id, text, { submit? })` |
| `terminals` | `list`, `read(id, { lines? })`, `open({ cwd?, command?, workspace? })`, `type(id, text)`, `onDidChange` |
| `settings` | `get(key)` (own keys, typed), `onDidChange(key, fn)`, `getApp(key)` (only the settings in `AppSettings`: appearance, the dark and light themes, the code and text fonts and their sizes) |
| `notifications` | `notify({ title, body, window?, alarm? })`; `alarm` rings like cmd's own timers (a sound, and it stays until dismissed) |
| `storage` | `get`, `set`, `delete`, `keys`; `secrets.get`, `secrets.set`, `secrets.delete` |
| `rpc` | `handle(method, fn)`, `emit(event, data?)` |
| `events` | `on(type, fn)` for `agent.started`, `agent.stopped`, `agent.waiting`, `command.finished`, `window.opened`, `window.closed`, `workspace.changed` |

**View half, by namespace** (`ViewContext`; reads are synchronous, each has a change event):

| Namespace | Members |
|---|---|
| `api`, `plugin`, `subscriptions` | as above |
| `windows` | `registerView(name, { mount, describe?, menu?, actions?, titleMenu? })`, `list`, `onDidChange`, `open`, `close`, `select`, `setState`, `setStatus` |
| `workspaces` | `current`, `list`, `onDidChange` |
| `agents` | `list`, `get`, `onDidChange` |
| `terminals` | `list`, `onDidChange` |
| `commands` | `register(name, { run, when?, checked? })` with a `CommandContext` (`workspace`, `window`, `folder`, `editing`) |
| `settings` | `get`, `onDidChange`, `getApp` |
| `rpc` | `call(method, params?)`, `on(event, fn)` |
| `ui` | `toast(message, options?)` |

`Window.kind` is an opaque string: compare it, don't parse it. The kinds that are API are `WINDOW_KINDS` (`terminal`, `browser`, `files`, `text`) and the plugin's own; `windows.open({ kind })` takes a plugin's own window by its short name in both halves. Other kinds of cmd's windows aren't API and may change. A workspace's `branch` comes from its terminals at its repository's top, the same in both halves (`workspaceBranch` in protocol). `storage.secrets` is kept apart from storage in a file only your macOS user can read (mode 0600); it isn't encrypted.

Registered names must be declared in the manifest: `commands.register("start", …)` and `windows.registerType("timer", …)` throw when `start` or `timer` isn't in `contributes`. A command can have a core handler, a view handler, or both; the view's runs (and says when it applies) if there is one, else the core's through `plugins.command`.

**App events** are an open set: a minor version may add events, never remove or change one, so a plugin that handles events by name must ignore names it doesn't know. `command.finished` comes from shell integration. `agent.started` fires for agents that appear while the plugin runs, not for ones restored at startup.

**Not in 1.0**, because there is no clean service behind them: agent tools from plugins (the tools registry is not open to them), activation events, status-bar items, sidebar sections.

## Views

A window type's view is `mount(container, win)`: plain DOM, framework-agnostic. The host draws a container `div` that fills the window's body, carries `data-plugin="<id>"` and is a flex column, calls `mount`, and runs what it returns (a `Disposable` or a function) when the window closes or the plugin stops. A `mount` that throws shows its error in the tile.

`win` is a `WindowHandle`: `id`, `kind`, `title`, `state`, `focused`, `placement` (`"board"` or `"sidebar"`), `context` (the view half's `ViewContext`), `onDidChange(fn)`, `setState(patch)` (through the core half's `update`; the new state arrives through `onDidChange`) and `setStatus(status | null)` (the title bar's status text).

**What is stable.** The promise to plugins that draw their own way is **the tokens**: a named subset of cmd's CSS custom properties (`--bg`, `--text`, `--accent`, `--space-2`, `--radius`, …; the list is `packages/api/src/tokens.ts`, and a test checks each is a real token). They follow the theme and the app's sizes. Within API major 1 none is removed or changes meaning. A plugin's `styles` file is loaded as a stylesheet and scopes itself by convention with `[data-plugin="<id>"]`.

**What is opt-in.** `@cmd/api/react` (`reactView(Component)` makes a `mount` from a component, plus hooks) and `@cmd/api/ui` (31 kit components and `toast`, with props the API owns) are provided by the app at run time: one React, one kit, the app's, never bundled. Because they are the app's React, **a host React major is an API major** for plugins that opt in. A plugin that only uses DOM and tokens is unaffected.

The UI facade: each component is the kit's, bound under API-owned props with a compile-time check (`bind` in `ui.ts`): a kit refactor that stops accepting the facade's props fails tsc, and gets an adapter instead of breaking plugins. It has the window pieces (View, Stack, Inline, Toolbar, List, ListRow, ListRowIcon, ListRowContent, ListRowEnd), a window's toolbar (WindowToolbar, ToolbarButton, ToolbarSegmented, ToolbarSpacer, and View's `state` for loading, empty and error), Dial and TimeBar, text and data (Text, Stat, KeyValue, Badge, StatusDot, Callout, EmptyState, CodeBlock, Spinner, Progress, Icon), controls (Button, IconButton, Switch, Checkbox, Segmented, Select, TextField, SearchField, NumberField) and overlays (Menu, Dialog, `toast`; one `ToastOptions` with the view half's `ui.toast`). `IconName` is a real union of the icon names, generated with the kit's (`pnpm symbols` writes `packages/api/src/icons.gen.ts`), so a plugin's tsc catches a name that isn't an icon. Window designs follow the `window-design` skill.

## How modules reach a bundle

A plugin is built with esbuild into **one ES module per half**: no code splitting, nothing imported relative to it at run time. `@cmd/api`, `@cmd/api/*`, `react`, `react/jsx-runtime`, `react-dom` and `react-dom/client` stay bare imports (external). The template's `build.mjs` is the one place that says how (`cmd plugin new` writes it; a CLI test keeps it equal to the test plugin's).

- **Core half.** The core `import()`s `main` (`.js`, `.mjs`, or `.ts`/`.mts`, which Node strips of types). A resolve hook (`module.registerHooks`, in `core/src/plugins/loader.ts`) maps `@cmd/api` to the core's own copy and carries a reload counter (`?cmdv=N`) onto the plugin's relative imports, so a reload gets fresh code. Only `@cmd/api` resolves there; `@cmd/api/view`, `/react` and `/ui` are view-half entries.
- **View half.** The app's `index.html` carries an **import map** (`apps/desktop/src/renderer/index.html`, built from `HOST_MODULES` in `renderer/src/plugins/modules.ts`; a test compares them and the CSP hash) that sends each bare specifier to `cmd-plugin://host/<file>.js`. Those shim modules are written by the renderer, which re-exports the app's own modules from a global (`__cmdPluginHost`) before the first plugin loads, in a chunk of their own so an app with no plugins never parses the kit facade. They stay made at run time, not at build time: their export names are the names the bundled modules have at run time (React's CommonJS namespace, the kit facade, which imports CSS and TSX that Node can't load), and listing them at build time would be a second resolver that could drift from what Vite bundles. The view `import()`s from `cmd-plugin://<id>/<path>`.
- **`cmd-plugin://`** is a privileged scheme (`main/plugins.ts`, registered before app ready, default session only, so browser windows' pages cannot reach it). It serves files of a plugin's folder, asking the core where the folder is (at most once a second, and once more for an id the list in hand lacks, so a plugin installed a moment ago loads): no `..`, no dot-files, only types a page has use for (js, css, json, images, fonts, short audio), and the real path must stay inside the folder after links are followed.

## Lifecycle and errors

The core finds plugins at startup as a startup job (after `listen()`, docs/34): built-in (`plugins/<name>/` in the code folder), installed (`~/.cmd/plugins/<id>/`; `CMD_PLUGINS_HOME` moves it) and linked folders (per instance). One id loads once: **linked over built-in over installed**; an installed folder never takes a built-in plugin's place (installing refuses `cmd.*` ids), only `cmd plugin link` stands in for one, to develop it.

For each plugin the host decides whether it runs, in this order: a valid manifest (else `failed`); `engines.cmd` includes this cmd's API (else `incompatible`); the community index doesn't block this version, which built-in plugins don't need (else `blocked`; at startup the index read last time applies before any plugin activates); you haven't turned it off (else `disabled`); and safe mode is off, which built-in plugins don't need (else `disabled`). If it runs, its **declarative contributions apply first** (window types, settings), so New…, Settings before any code runs; then its core half's `activate`, and the app loads its view half.

- **One change at a time.** Loading, stopping, reloading, turning on and off, rescans (installing, uninstalling, linking) and the blocklist go through a queue per plugin, so one never starts on a plugin another is still stopping.
- **Activation** is awaited up to 3 s by whoever asked (reload, enable, a call); it carries on after that. The startup job doesn't wait for it, so the startup jobs after it aren't held up. `deactivate` gets 2 s.
- **Stopping** (off, reload, uninstall, failure, core stop): subscriptions are disposed newest first, then `deactivate`, then everything else the plugin registered.
- **Reload** (`cmd plugin reload`, or automatic for linked plugins 300 ms after their files stop changing) re-reads `package.json` and the code.
- **Error isolation.** A throw or rejection from code nobody waits on (`activate`, a listener, a timer) turns the plugin off with state `failed` and the message; an uncaught error with a stack frame in the plugin's folder is claimed the same way (frames only: a core error whose message names a plugin's file isn't the plugin's), and one from code a stopped or removed plugin left running (a timer it didn't clear) is logged and never ends the core. A throw from code someone called (an rpc handler, a command, a window type's `create`) goes back to that caller and the plugin stays on. Plugin code runs under the scheduler's mark `plugin: <id>`, so the lag watchdog names it. A view half that fails to load is shown in its windows, never in the app, and is tried again with the next `plugins.changed`. A window whose plugin is off, failed or loading says so and offers what brings it back.

Per-instance state is under `$CMD_HOME/plugins/`: `plugins.json` (turned-off ids, linked folders), `storage/<id>.json`, `secrets.json` (mode 0600), `registry.json` (the kept index). Installed plugins themselves are shared by instances.

## The trust model

Plugins are **trusted code**, like VS Code's and Obsidian's. A plugin's core half runs in cmd's core process and its view half in cmd's app; either can do anything cmd can, which is anything you can. There is no sandbox, no per-call grants, and `permissions` are a promise the author makes, not a lock. cmd says so in the install confirmation: "Plugins have cmd's full access to this Mac."

What keeps that safe enough:

| Measure | What it does |
|---|---|
| **Disclosure** | Before install the dialog shows what the plugin adds and what it says it does, in the words of `PLUGIN_PERMISSIONS` |
| **Your choice** | Nothing installs without you; the plugin's source link is in the dialog. An update that asks for more permissions asks you again |
| **Pinned sha256** | The index pins each release; an asset that doesn't match is refused |
| **Review by PR** | Every plugin and every update enters the community index through a pull request reviewed against a checklist (the [cmd-community](https://github.com/janoelze/cmd-community) README); a released version's asset can't change |
| **No scripts** | cmd never runs install scripts or installs dependencies; a strict archive reader refuses links, paths outside the folder and two entries at one path (case and Unicode normalisation folded), with size and file caps |
| **Blocklist** | The index's `blocked` list stops a plugin (or versions of it) on the next read and shows why |
| **Switches** | Per plugin in Settings → Plugins; Settings → Plugins → Use plugins off, or `CMD_NO_PLUGINS=1`, starts cmd with none but the built-in ones |
| **Isolation** | A failing plugin stops alone |
| **Out of reach** | No `plugins.*` method but `plugins.list` is available to agents' tools (`read`), and none to paired phones |

Linked and built-in plugins are not reviewed by anyone but you and us; linking a folder is a developer's act.

## Versioning

`API_VERSION` (`packages/api/src/version.ts`, 1.0.0) is semver and independent of the app's version. `plugins.list` reports it. A plugin's `engines.cmd` (`^x.y.z` or `x.y.z`) is checked against it (`satisfiesApi`); outside the range, the plugin is `incompatible` and Settings → Plugins and `cmd plugin ls` say "Needs a newer cmd" when updating cmd would help (`wantsNewerApi`) and "Made for an older cmd" when it wouldn't (`apiMismatch`).

**Within a major, the API only grows.** Additions need a higher version; anything else is a major. `@deprecated since x.y` stays for the rest of the major.

**The ratchet** (like `design-debt` and `layout-debt`): `packages/api/api-report.md` is the checked-in surface of `@cmd/api`, `/view`, `/react`, `/ui` and `/tokens`, written by `pnpm api-report` from the TypeScript compiler (`scripts/api-report.ts`, `scripts/api-report/`): each export and member on a line with its type and `@since`. One rule: the report must match the code; when it changes, `API_VERSION` must be higher than the report's; when a line was removed or changed (not only added), a new major. Nothing works out who makes a type's values: adding a required member to a type plugins pass in is only a line added, so the reviewer judges that, and the test plugin and the built-in plugins compile against the API. The test fails while the report is stale and says what changed; the script refuses to write the report until the version is far enough, and every export and member needs an `@since` no newer than `API_VERSION`, new ones exactly it. `AppEvents`' names are an open set: plugins ignore events they don't know.

The host provides one API major; how two would coexist is not designed. Until a second exists, `engines.cmd` is the only gate.

The conformance check is the test plugin `apps/desktop/test/fixtures/plugins/hello` (plain DOM and React windows, both halves' commands, a setting, storage, an app event and rpc) with its host tests and the e2e scenarios `plugins` and `plugin-store`.

## The store

**The index** is one JSON file, `index.json`, in its own repository, [janoelze/cmd-community](https://github.com/janoelze/cmd-community) (source: `registry/` here, with a validation script that is the format's definition and a pull-request workflow that runs the target branch's copy of it). `{ "version": 1, "plugins": [entry…], "blocked": [{ id, versions?, reason }…] }`. An entry: `id`, `title`, `description`, `author`, `repo`, optional `homepage` and `icon`, `version`, `api`, `asset` (URL of a `.tgz`), `sha256`, `permissions` and a summary of what it `contributes` (each window's `title` and `role`, `widget` or `window`; titles of the rest). `blocked[].versions` is `^x.y.z` or `x.y.z`. Its URL is `PLUGINS_INDEX_URL`, `https://raw.githubusercontent.com/janoelze/cmd-community/main/index.json`: not a setting (it was one, `plugins.registry`, until 2026-11-14; a leftover value is ignored). `CMD_PLUGINS_INDEX` replaces it for tests and development (DEVELOPMENT.md).

**Reading it.** At most once a day (`REGISTRY_TTL`), or when asked ("Check for Updates" in Settings → Plugins, `cmd plugin search --refresh`). A kept copy (`$CMD_HOME/plugins/registry.json`) serves offline with `error` set, and a failed read isn't retried for a minute. At startup the kept copy's blocklist and updates apply without a download. A broken entry is left out and logged (the registry's CI fails on any problem); a broken index (not version 1) is refused whole. Size cap 5 MB.

**Installing** (`plugins.install`, one change at a time):

1. Resolve: by id from the index, a folder or `.tgz` on this Mac, or a `.tgz` URL (with an optional sha256).
2. Refuse when the index blocks the version, or its `api` range excludes this cmd.
3. Download (https; an index on this Mac, `file:` or http to localhost, may also name assets on this Mac), at most 20 MB, timeout 60 s. Compare sha256 with the entry's; refuse a mismatch.
4. Unpack into a staging folder in the plugins home: plain files and folders only; no links, devices, `..` or absolute paths, no two entries at one path; at most 100 MB unpacked and 2,000 files. `package.json` at the root or under `package/`.
5. Check the manifest: it parses; its id, version, permissions and contributions are the entry's; its API range includes this cmd; every file it names (`main`, `view`, `styles`, icons) exists.
6. Move to `~/.cmd/plugins/<id>/` in one rename (an old copy stays until the new one is in place) and rescan.

Installing from a folder copies the files `cmd plugin pack` would ship (what `files` lists, or the built folders, plus every file the manifest names), with the same caps. Staging leftovers older than an hour are swept.

**Updates.** The index read marks installed plugins with `update` when it holds a newer version this cmd can run and that isn't blocked. Updating is explicit (a button, `cmd plugin update <id>`): the same install. An update whose new version asks for permissions the installed one didn't is confirmed again in Settings → Plugins, and `cmd plugin update` lists them. No auto-update. **Uninstalling** deletes the folder; the plugin's settings and storage stay in case you install it again. Built-in plugins are turned off, not uninstalled; linked ones are unlinked.

## Settings → Plugins

Plugins have one place: **Settings → Plugins** (docs/63; the Library sheet is gone, and ⇧⌘L is unbound: the command id `widget.library` stays as a hidden alias that opens this page). One callout at the top ("Plugins run with cmd's full access to your Mac. Install ones you trust."), then:

- **Plugins.** The switch `plugins.enabled`, "Use plugins": off stops the ones you installed; included ones keep running.
- **Included.** Timer and Now Playing: a row each with the plugin tile, what it adds and a switch. No Uninstall.
- **Installed.** Each plugin with its version, where it comes from (Installed, Linked), a state (Failed, Blocked, Needs a newer cmd), a switch, Update when the index has a newer version, and a menu (Reload for linked, Show in Finder, Uninstall…).
- **Browse community.** A search field and the index's plugins matching it, with what each adds; Install opens the confirmation described above. Blocked and incompatible ones show as unavailable with the reason. "Check for Updates" refreshes the index.

A plugin's windows are windows: New… (⌘N) lists every window type of every enabled plugin, whatever its `role`, with the plugin's title as a quiet hint for community and linked ones. `role` only says what kind of window it is: `"window"` (default), or `"widget"`, a small window meant for glancing, which sits after the others in the sidebar.

Elsewhere: a **Plugins menu** in the menu bar lists every active plugin's commands (a separator between plugins) with their shortcuts, the palette lists them too, and `keybindings.json` remaps them by command id (`plugin:<id>.<name>`; main builds these from a runtime list, as for Quick Commands). After those parts, Settings → Plugins has a section per plugin with settings, rows generated from the manifest like cmd's own and applying live.

## The CLI

`cmd plugin …`, over the `plugins.*` methods; `validate`, `pack` and `new` work on a folder with no core running.

| Command | Does |
|---|---|
| `plugin [ls] [--json]` | List plugins and whether they run |
| `plugin info ID` | One plugin: what it adds and what it says it does |
| `plugin enable ID`, `disable ID`, `reload ID` | |
| `plugin install ID\|DIR\|URL` | From the index, a folder or a `.tgz` URL |
| `plugin uninstall ID`, `update ID` | |
| `plugin link DIR`, `unlink ID` | Load a plugin you develop from its folder |
| `plugin call ID METHOD [JSON]` | Call a method of its core half |
| `plugin run COMMAND-ID [JSON…]` | Run its command (`plugin:<id>.<name>`) |
| `plugin search [--refresh] [--json]` | The community index |
| `plugin validate [DIR]` | Check its `package.json` and that the files it names exist |
| `plugin new NAME` | Scaffold a folder from `packages/cli/templates/plugin` |
| `plugin pack [DIR] [--out FILE]` | The release `.tgz`, its sha256 and a ready index entry |

## Icons

A plugin's `icon` (and each window's, which falls back to the plugin's) is one of: a **Phosphor name** (`"timer"`), a **file in the package** (`.svg` or `.png`, no `..`, no dot-files), or nothing, in which case an icon is **generated from the id**: a rounded square in one of 12 hues with a symmetric 5×5 pattern, the same in the app, the CLI and the website (`generatedIcon` in protocol). A file icon is served as `cmd-plugin://<id>/<path>`. In the community index the `icon` is a Phosphor name or the https URL of an `.svg` or `.png`.

## What stays and what moves

cmd's own features become built-in plugins when they can be built on the public API **without widening it just for them**. A built-in plugin lives in `plugins/<name>/`, is built like any plugin, may import only `@cmd/api*` and React, can be turned off but not uninstalled, and keeps running in safe mode. The API stays a thin facade; a feature that needs a seam only it uses stays in the app, with the internal registries it already has.

**Moved.** Timer (`plugins/timer`, `cmd.timer`) and Now Playing (`plugins/nowplaying`, `cmd.nowplaying`), each built only on `@cmd/api`. Their windows keep the kinds `timer` and `nowplaying` (`legacyKind`). What they needed went into the API as pieces any plugin can use: `notify({ alarm })`, the window-toolbar facade (WindowToolbar, ToolbarButton, ToolbarSegmented, ToolbarSpacer, View's `state`), Dial and TimeBar.

**Stays in the app, and why:**

| Feature | Why |
|---|---|
| YouTube | It embeds the web session (the browser's partition and cookies); a view half has no such seam |
| Jam, Visualizer | They run in sandboxed frames of their own (`cmd-jam://`, `cmd-visualizer://`) with audio capture; the API has neither |
| JSON viewer, Recent Commands | Each needs API pieces not there yet (below) |
| Terminal, browser and inspector, files, text, the navigator, notifications, Magic, Operator | The rest of the app is built around them, or they need seams no plugin should have |

**Next for the API**, each only if another plugin could use it too: reading a file a window opens (with the `files` permission) and a tree/code view in the UI facade, for the JSON viewer; the command history (beyond `command.finished` from now on), for Recent Commands. Then the other viewers (Image, Markdown, Video, PDF, SQLite) and data windows (Resources, Events, Stats, Journal, Live Diff, Workspace Actions, Agent Activity) are looked at one by one; `plugins/` shows what has moved.

**The website catalogue.** `website/plugins-builtin.json`, written by `node scripts/plugins-catalog.mjs` (a test fails while it is stale), lists what ships with cmd: the core's window types (`kind: "core"`) and the plugins in `plugins/` (`kind: "included"`); every core window type has a one-line `description` at its source (`windows/builtin.ts`, `browser.ts`), which the catalogue carries. The website shows it beside the community index (`registry/index.json`): built-in, included and community.

## Not in 1.0

Candidates for 1.1 and later, in no order:

- An extension host process for core halves (the API is async for it), and sandboxing or grants.
- Agent tools contributed by plugins (needs the tools registry opened).
- Activation events (every plugin activates at start today), status-bar items and sidebar sections as contribution points.
- Magic producing plugins.
- Auto-update, signing of plugins, paid plugins.
- Plugins on the phone client.
- A second API major loaded beside the first.

## Open decisions

For Jan:

1. **Publishing `@cmd/api` to npm** (name decided 2026-11-14; publishing pending Jan's go). The `@cmd` scope isn't ours: the package is `@endtime-instruments/cmd-api` (the `endtime-instruments` npm org), and authors install it under the import name, `"@cmd/api": "npm:@endtime-instruments/cmd-api@^1.0.0"`, which `cmd plugin new` writes. It is types only, plus a small `.js` for the pure entries (`index`, `view`, `tokens`), and MIT, unlike cmd and `packages/api`'s sources (AGPL-3.0-only), since a plugin takes only types from it. The scaffold's `tsconfig.json` tries the installed package first and falls back to the running cmd's declarations. `pnpm api:pack` writes the publishable folder; publishing is a person's `npm publish` (DEVELOPMENT.md, "The plugin API on npm"), not CI's. Until the first publish, `npm install` in a new scaffold fails on that devDependency: publish 1.0.0 before releasing a cmd with this template.
2. **The public community index repository** (decided 2026-11-14): [janoelze/cmd-community](https://github.com/janoelze/cmd-community), branch `main`, holding `registry/`'s contents; cmd reads `https://raw.githubusercontent.com/janoelze/cmd-community/main/index.json` (`PLUGINS_INDEX_URL`, no setting; `CMD_PLUGINS_INDEX` replaces it in development, DEVELOPMENT.md).

## Where things are

| | |
|---|---|
| API | `packages/api/src/` (`index.ts`, `view.ts`, `react.ts`, `ui.ts`, `tokens.ts`, `version.ts`), `packages/api/api-report.md`, `scripts/api-report.ts`; the npm package: `scripts/api-pack.mjs`, `packages/api/CHANGELOG.md`, `test/api-publish.test.ts` |
| Contract | `packages/protocol/src/plugins.ts` (types, methods, events, settings), `plugin-check.ts` (parser, range check, generated icons) |
| Core | `packages/core/src/plugins/`: `feature.ts` (handlers, startup), `host.ts`, `watch.ts` (linked folders), `api.ts` (the core's adapter: the only file that maps `PluginContext` onto services), `discover.ts`, `contributions.ts`, `loader.ts`, `scope.ts`, `state.ts`, `install.ts`, `registry.ts`, `archive.ts` |
| App | `apps/desktop/src/renderer/src/plugins/` (`api.ts` the view adapter, `loader.ts`, `modules.ts`, `host.ts`, `PluginView.tsx`, `commands.ts`, `list.ts`, `app.ts`; your themes: `lib/user-themes.ts`, docs/62), `main/plugins.ts`, `settings/plugins/`, `settings/PluginSettings.tsx` |
| CLI | `packages/cli/src/plugins.ts`, `packages/cli/templates/plugin/` |
| Built-in | `plugins/` |
| Index | `registry/` |
| Tests | `packages/api/test`, `packages/core/test` plugin host and store tests, `apps/desktop/test` (loader, import map; `settings-plugins.test.ts` for Settings → Plugins), `packages/cli/test/plugins.test.ts`, `test/registry.test.ts`, e2e `plugins` and `plugin-store` |
