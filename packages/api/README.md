# Writing a cmd plugin

A plugin adds windows, commands and settings to [cmd](https://github.com/janoelze/cmd). It is a folder with a `package.json` and up to two bundles: a **core half** that runs in cmd's background process, and a **view half** that draws in the app. Both get the plugin API, `@cmd/api`, as the argument to `activate(cmd)`.

Plugins are trusted code: they run with cmd's full access to the Mac, with no sandbox ([the trust model](#the-trust-model)). The design is in [docs/61](../../docs/61-plugins.md).

## Quick start

```sh
cmd plugin new pomodoro        # a folder `pomodoro/`, id "<your user name>.pomodoro" (or: cmd plugin new jan.pomodoro)
cd pomodoro
npm install
npm run watch                  # builds dist/ and keeps it current
cmd plugin link .              # cmd loads it from this folder and reloads it as dist/ changes
```

The scaffold is a window that says hello: a window type (`panel`), a command (Say Hello) and a setting (Greeting). Open it from New… (⌘N), run Say Hello from the command palette or the Plugins menu, change Greeting in Settings → Plugins.

What `cmd plugin new` writes:

```
package.json     the manifest: id, what it adds, what it says it does
build.mjs        the esbuild config (the bundle format lives here alone)
src/main.ts      the core half
src/view.tsx     the view half
tsconfig.json    editor and tsc settings: where @cmd/api's types are
```

## Install

A plugin needs `@cmd/api` for its **types** only: cmd provides the modules at run time, and your bundles keep `@cmd/api` and its entries as bare imports (`build.mjs` leaves them out). The types are on npm as [`@endtime-instruments/cmd-api`](https://www.npmjs.com/package/@endtime-instruments/cmd-api); install them under the name your code imports:

```sh
npm install --save-dev "@cmd/api@npm:@endtime-instruments/cmd-api@^1.0.0"
```

which is this line in `package.json` (`cmd plugin new` writes it for you):

```json
"devDependencies": { "@cmd/api": "npm:@endtime-instruments/cmd-api@^1.0.0" }
```

Its version is the plugin API's, the same one `engines.cmd` names: ask for the API version your `engines.cmd` starts at. The views that use `@cmd/api/react` or `@cmd/api/ui` want `@types/react` too (the template has it).

Until it is installed (before `npm install`, or offline), the `tsconfig.json` that `cmd plugin new` writes falls back to the types of the cmd that made the folder: its `paths` try `node_modules` first. With the package installed you can drop `paths`.

## The manifest

A plugin's `package.json` is its manifest. The standard fields are checked; everything cmd-specific is in the `cmd` block. `cmd plugin validate` reports every problem at once, each with where it is; **unknown fields in the `cmd` block are errors**, so a typo can't silently do nothing.

### package.json

| Field | |
|---|---|
| `name` | Required. A valid npm package name. |
| `version` | Required. `1.2.3` (no prereleases). |
| `engines.cmd` | Required. The **plugin API** versions it works with: `"^1.0.0"`. Not cmd's version. `"^1.2.0"` (1.2.0 and any later 1.x) or an exact `"1.2.0"`; no other range forms. Outside the range, the plugin is listed as incompatible and doesn't load. |
| `description`, `license`, `homepage` | Optional strings. `description` is the line Settings → Plugins shows. |
| `author` | Optional: a string, or `{ "name": … }`. |
| `repository` | Optional, not read by cmd; `cmd plugin pack` uses it to write the index entry. |
| `files` | Optional: what `cmd plugin pack` ships (see [Packaging](#packaging)). |
| `scripts` | Never run by cmd, install scripts included. |

### The `cmd` block

| Field | |
|---|---|
| `id` | Required. `<publisher>.<name>`, each lowercase letters, digits and inner dashes: `jan.pomodoro`. Your publisher part is yours; use the same one for all your plugins. |
| `title` | Required. What New… and Settings → Plugins show. |
| `icon` | A [Phosphor](https://phosphoricons.com) icon name (`"timer"`), or an `.svg` or `.png` in the package (`"icon.svg"`; no `..`, no dot-files). Leave it out and cmd draws one from the id. |
| `main` | The core half: a path in the folder ending in `.js`, `.mjs`, `.ts` or `.mts`. Optional. |
| `view` | The view half: a path ending in `.js` or `.mjs`. Optional, but required when you contribute windows. |
| `styles` | A stylesheet loaded with the view half: a path ending in `.css`. Optional. |
| `permissions` | What the plugin says it does, shown before install: any of `network`, `files`, `shell`, `terminals`, `agents`, `secrets`. Disclosure only: nothing enforces it. |
| `contributes` | `windows`, `commands`, `settings`, each a list. All optional. (Themes are their own files, not plugins: below.) |

Paths are relative to the plugin's folder: no leading `/`, no `\`, no `..`.

### `contributes.windows`

| Field | |
|---|---|
| `name` | Required. Lowercase letters, digits, dashes. The window's kind is `plugin:<id>/<name>`. (`legacyKind` keeps a kind of cmd's own; only plugins that come with cmd may set it.) |
| `title` | Required. |
| `icon` | Its own icon (same forms as above); the plugin's by default. |
| `role` | `"window"` (default): where you work, offered like cmd's own windows and by `open`. `"widget"`: the same, a small window meant for glancing; it sits after your other windows in the sidebar. <!-- vocabulary: allow --> |
| `description` | One line for Settings → Plugins. |
| `opens` | What `open` routes to this window: `folders` (bool), `extensions` (lowercase, no dot: `["pomo"]`), `text` (bool: any text file), `schemes` (`["https"]`), `priority` (whole number; higher wins a tie). |

A window without a core-half `registerType` keeps whatever it was opened with as its state.

### `contributes.commands`

| Field | |
|---|---|
| `name` | Required. Lowercase letters, digits, dashes. The command's id is `plugin:<id>.<name>`. |
| `title` | Required. What the palette and the Plugins menu show. Title Case. |
| `keys` | A default shortcut or a list, in Electron accelerator syntax (`"CmdOrCtrl+Alt+P"`). People remap them in `keybindings.json` by command id. A shortcut an app command already has is left to it. |
| `icon` | A Phosphor name. |

### `contributes.settings`

Declared like cmd's own settings; the key is stored as `plugins.<id>.<key>` in `settings.json`, shown in Settings → Plugins (a section per plugin, rows generated from these), and applied live.

| Field | |
|---|---|
| `key` | Required. camelCase words joined by dots: `minutes`, `break.length`. |
| `title`, `description` | Required. |
| `details` | Optional longer text. |
| `type` | `"string"`, `"number"`, `"boolean"` or `"enum"`. |
| `default` | Required, of that type (within `min` and `max`; one of `options`). |
| per type | string: `multiline`, `placeholder`, `code`. number: `min`, `max`, `step`, `unit`. enum: `options` (required, strings), `labels` (option to text). |

A theme isn't part of a plugin: it is data, one `.json` file of its own that people install from Settings → Appearance or with `cmd theme install` (docs/62-themes.md in the repository; `cmd theme validate` checks one and prints its entry for the community index). A manifest that still lists `contributes.themes` is refused with a pointer to that.

## The core half

`src/main.ts`: default-export `definePlugin({ activate(cmd) { … }, deactivate?() { … } })`. `cmd` is a `PluginContext`. Push everything you register onto `cmd.subscriptions`; they are disposed when the plugin stops, and cmd takes back whatever you forgot.

```ts
import { definePlugin } from "@cmd/api";

export default definePlugin({
  activate(cmd) {
    let count = 0;
    cmd.subscriptions.push(
      // The window type from contributes.windows: what a new one starts with.
      cmd.windows.registerType("panel", { create: () => ({ state: {}, title: "Hello" }) }),
      // The command from contributes.commands.
      cmd.commands.register("hello", async () => {
        count++;
        const greeting = await cmd.settings.get<string>("greeting");
        await cmd.notifications.notify({ title: "Hello", body: `${greeting} (${count})` });
        cmd.rpc.emit("count", count);
      }),
      // What the view half asks for (cmd.rpc.call("count")), or `cmd plugin call <id> count`.
      cmd.rpc.handle("count", () => count),
    );
    cmd.log.info("on");
  },
});
```

The core half runs in the core process. Imports from `@cmd/api` resolve to cmd's own copy; the other entries (`/view`, `/react`, `/ui`) are for the view half. TypeScript is fine (Node strips the types), but bundle it anyway: a plugin is one file.

### The context

| | |
|---|---|
| `api.version`, `api.has("agents.start")` | The API this cmd provides. `has` says whether a member exists, for a plugin that runs on several versions. |
| `plugin.id`, `.version`, `.path` | This plugin. |
| `subscriptions` | `Disposable[]`, disposed on deactivate. |
| `log` | `debug`, `info`, `warn`, `error`: in cmd's logs under `plugin:<id>`. |
| `commands.register(name, handler)` | Handle a command from the manifest by its name. It runs from the palette, the menu, its shortcut, `cmd plugin run` and `execute`. |
| `commands.execute(id, …args)` | Run a command: `"plugin:<id>.<name>"`, or one of yours by its name. Resolves with its result. |
| `windows.registerType(name, { create, update?, fromTarget?, remoteState? })` | The core half of a window type. `create(input)` returns `{ state, title }` (throw to refuse the input); `update(state, patch)` returns `{ state, title? }`; `fromTarget(target)` turns what `open` routed to you (`{ type: "path", path, isDir, ext }` or `{ type: "url", url, scheme }`) into `create`'s input; `remoteState(state)` is what a paired phone may see (nothing by default). |
| `windows.list()`, `get(id)`, `open(options)`, `update(id, patch)`, `close(id)`, `onDidChange(fn)` | Windows in every workspace. `open({ kind: "panel" })` takes one of your own names or one of cmd's kinds that are API (`WINDOW_KINDS`: `"terminal"`, `"browser"`, `"files"`, `"text"`); a window's `kind` is an opaque string: compare it, don't parse it, and don't rely on cmd's other kinds; `open({ path })` and `open({ url })` route like `open`; add `workspace` to choose where. |
| `workspaces.list()`, `current()`, `onDidChange(fn)` | `{ id, name, root, home, open, branch }`; `branch` is what its terminals at the repository's top have checked out (null while none is there). |
| `agents.list()`, `onDidChange(fn)`, `start({ kind, prompt?, cwd?, name?, workspace? })`, `send(id, text, { submit? })` | Agents: `{ id, kind, name, state, since, workspace, cwd, terminal, parent, lastMessage }`; `state` is `starting`, `working`, `idle`, `needs_input`, `done`, `exited` or `failed`. |
| `terminals.list()`, `read(id, { lines? })`, `open({ cwd?, command?, workspace? })`, `type(id, text)`, `onDidChange(fn)` | `{ id, workspace, title, cwd, foreground, agent, exitCode }`. `type` types as if you did (add `"\r"` for Return). |
| `settings.get(key)`, `onDidChange(key, fn)`, `getApp(key)` | Your settings by their manifest key (the default until changed). `getApp(key)` reads one of cmd's own settings that are API (`AppSettings`: `theme.appearance`, `theme.dark`, `theme.light`, `font.code`, `font.codeSize`, `font.text`, `font.textSize`), typed, read only; any other key throws. |
| `notifications.notify({ title, body, window?, alarm? })` | Through cmd's notifications; cmd decides whether it is a system notification. `window` marks that window. `alarm: true` rings like cmd's timers: a sound, and it stays until dismissed. |
| `storage.get(key)`, `set`, `delete`, `keys()` | Your own key-value store, JSON values, kept per plugin on this Mac. |
| `storage.secrets.get(key)`, `set`, `delete` | Keys and tokens, kept apart from storage and settings in a file only your macOS user can read (not encrypted). Declare `secrets` in `permissions`. |
| `rpc.handle(method, (params, caller) => result)` | Answer your view half's `rpc.call` and `cmd plugin call`. `caller.from` is `"view"` (your view half, in the app), `"cli"` (`cmd plugin call`, any other client) or `"core"` (from inside cmd). It doesn't say a workspace: pass one in `params` when you need it. |
| `rpc.emit(event, data?)` | Tell your views (their `rpc.on(event)`). |
| `events.on(type, fn)` | Follow an app event. |

Calls into the app are async (they return promises), so the core half could move to a process of its own without an API change. Registrations return a `Disposable`.

### Events

`agent.started` `{ agent }`, `agent.stopped` `{ agent }`, `agent.waiting` `{ agent }` (it needs you), `command.finished` `{ terminal, command, cwd, exitCode, startedAt, endedAt }` (shell integration), `window.opened` `{ window }`, `window.closed` `{ id, kind, workspace }`, `workspace.changed` `{ workspace }` (you went to another one). `agent.started` is for agents that appear while you run; those restored at startup don't fire it.

**The set of events grows.** A minor version of the API may add events and never removes or changes one. If you handle events by name (a switch over `AppEventType`, a loop over `APP_EVENTS`), **ignore the names you don't know.**

## The view half

`src/view.tsx` (or `.ts`): default-export `defineView({ activate(cmd) { … } })`. `cmd` is a `ViewContext`. It runs in the app, in each app window. Reads are synchronous, because the app has the state; each has a change event.

A window type's view is `mount(container, win)`: plain DOM, whatever framework you like. cmd gives you an empty element that fills the window's body (a flex column, with `data-plugin="<id>"`) and calls `mount`; return a function, or a `Disposable`, to take it down.

```ts
import { defineView, type WindowHandle } from "@cmd/api/view";

function hello(container: HTMLElement, win: WindowHandle) {
  const cmd = win.context;
  const p = document.createElement("p");
  p.className = "hello-text";
  const draw = () => (p.textContent = `${cmd.settings.get<string>("greeting")} from ${win.title} (${win.focused ? "selected" : "not selected"})`);
  draw();
  container.append(p);
  const a = win.onDidChange(draw);
  const b = cmd.settings.onDidChange("greeting", draw);
  win.setStatus({ label: "Plain DOM" });
  return () => (a.dispose(), b.dispose(), p.remove());
}

export default defineView({
  activate(cmd) {
    cmd.subscriptions.push(
      cmd.windows.registerView("hello", {
        mount: hello,
        menu: () => [{ label: "Say Hello", run: () => cmd.ui.toast(`${cmd.settings.get<string>("greeting")}!`) }],
      }),
      cmd.commands.register("greet", { run: (c) => cmd.ui.toast(`Hello from ${c.workspace?.name ?? "cmd"}`) }),
    );
  },
});
```

### `WindowHandle`

| | |
|---|---|
| `id`, `kind`, `title`, `state` | Live: read them when you need them. `state` is what your core half's type keeps. |
| `focused` | It is the selected window: take keyboard focus, refresh. |
| `placement` | `"board"` or `"sidebar"`. |
| `context` | The `ViewContext`. |
| `onDidChange(fn)` | State, title, focus or placement changed. |
| `setState(patch)` | Patch the state through your core half's `update`; the result arrives through `onDidChange`. |
| `setStatus({ label, key?, action? } \| null)` | Status text in the title bar. A new label with the same `key` updates in place; a new key animates. `action: { title, run }` makes it clickable. |

### `registerView(name, provider)`

`provider` is `{ mount, describe?, menu?, actions?, titleMenu? }`. `describe(win)` returns `{ name?, place?, kind?, icon? }` for the title bar (`kind: null` hides the kind). `menu(win)` and `actions(win)` return entries of the window's context menu (`{ label, run, enabled?, checked? }`, `{ label, submenu }` or `"-"`); `actions` come first. `titleMenu(win)` returns `{ label, entries }`, a menu at the right of the title bar.

### The context

| | |
|---|---|
| `api`, `plugin`, `subscriptions` | As in the core half. |
| `windows` | `registerView`, `list()`, `onDidChange(fn)`, `open(options)`, `close(id)`, `select(id)`, `setState(id, patch)`, `setStatus(id, status)`. `open({ kind })` takes your window's short name or a `WINDOW_KINDS` kind, as in the core half. |
| `workspaces`, `agents`, `terminals` | `current()`/`list()`/`get(id)` and `onDidChange(fn)`. The listener gets the new list. |
| `commands.register(name, { run, when?, checked? })` | The view half of a command from the manifest. `run(c)`, `when(c)` (whether it applies; off, it is disabled in menus and left out of the palette) and `checked(c)` get a `CommandContext`: `{ workspace, window, folder, editing }`. With a view handler, it replaces the core's for that command. |
| `settings` | `get(key)`, `onDidChange(key, fn)`, `getApp(key)` (the `AppSettings`, as in the core half). |
| `rpc.call(method, params?)`, `rpc.on(event, fn)` | Your core half. A plugin without one can't be called. |
| `ui.toast(message, { tone?, action?, duration?, icon? })` | A brief message at the bottom of the app window. `duration` in ms (default 4000, 0 keeps it). The same `ToastOptions` as `@cmd/api/ui`'s `toast`. |

A throw in your handlers (menus, commands, listeners, `mount`) is logged under your id and never reaches the app; a `mount` that throws shows its error in the window.

## React and the kit

React and cmd's UI kit are **opt-in** and provided by the app: one React, one kit, the app's. Never bundle them.

```tsx
import { defineView } from "@cmd/api/view";
import { reactView, useRpc, useRpcEvent, useSetting } from "@cmd/api/react";
import { Button, Stack, Stat, Text, View } from "@cmd/api/ui";
import { useState } from "react";

function Panel() {
  const greeting = useSetting<string>("greeting");
  const first = useRpc<number>("count");
  const [count, setCount] = useState<number | null>(null);
  useRpcEvent("count", (n) => setCount(n as number));
  return (
    <View inset>
      <Stack gap={3}>
        <Stat label="Said hello" value={String(count ?? first.data ?? 0)} />
        <Text tone="dim">Run Say Hello from the command palette: it says “{greeting}”.</Text>
        <Button onClick={first.reload}>Refresh</Button>
      </Stack>
    </View>
  );
}

export default defineView({
  activate(cmd) {
    cmd.subscriptions.push(cmd.windows.registerView("panel", { mount: reactView(Panel) }));
  },
});
```

**`@cmd/api/react`:** `reactView(Component)` makes a `mount` from a component (it gets `{ win }`; unmounted when the window closes). Hooks, all inside a `reactView`: `useWindow()` (the `WindowHandle`, re-rendering on change), `useView()` (the `ViewContext`), `useWindows()`, `useWorkspace()`, `useAgents()`, `useTerminals()`, `useSetting(key)`, `useRpc(method, params)` (returns `{ data, error, loading, reload }`), `useRpcEvent(event, fn)`.

**`@cmd/api/ui`:** the kit's components under props the API owns, so a kit refactor doesn't break you.

| | |
|---|---|
| Window pieces | `View` (`toolbar`, `footer`, `inset`, `scroll`, `state` for loading, empty and error), `Stack`, `Inline`, `Toolbar`, `List`, `ListRow`, `ListRowIcon`, `ListRowContent`, `ListRowEnd` |
| A window's toolbar | `WindowToolbar`, `ToolbarButton`, `ToolbarSegmented`, `ToolbarSpacer` |
| Time | `Dial`, `TimeBar` |
| Text and data | `Text`, `Stat`, `KeyValue`, `Badge`, `StatusDot`, `Callout`, `EmptyState`, `CodeBlock`, `Spinner`, `Progress`, `Icon` |
| Controls | `Button`, `IconButton`, `Switch`, `Checkbox`, `Segmented`, `Select`, `TextField`, `SearchField`, `NumberField` |
| Overlays | `Menu`, `Dialog`, `toast` |

Props and their types are in the exports (`ButtonProps`, `StackProps`, …) and in `api-report.md`. Spacing props take a step of the 4 px scale (`0 0.5 1 1.5 2 3 4 5 6 8 10 12`), tones are `neutral`, `accent`, `success`, `warning`, `danger`, icons are [Phosphor](https://phosphoricons.com) names (`IconName`, a union of them all: tsc catches a name that isn't one).

**The cost of opting in.** React is the app's React, so **a host React major is an API major for plugins that use `@cmd/api/react` or `/ui`**: cmd would ship a new API major for it. A plugin that draws with DOM and tokens is unaffected.

## Styling and the stable tokens

If you draw your own way, **the tokens are the promise**: a named subset of cmd's CSS custom properties that follow the theme (dark, light, the person's own) and the app's sizes. Within API major 1 none is removed or changes meaning. Name a stylesheet in the manifest's `styles` and scope it by the container's attribute:

```css
[data-plugin="jan.pomodoro"] .time {
  color: var(--text);
  font-family: var(--font-ui);
  font-size: var(--text-display);
  margin: var(--space-4);
}
```

Use these and no others; cmd's other variables can change. `@cmd/api/tokens` exports them as `TOKENS` (name to use) and `token("--accent")` returns `var(--accent)` for inline styles.

| Group | Tokens |
|---|---|
| Surfaces | `--bg` (window), `--bg-sidebar`, `--bg-elevated` (cards, popovers), `--well` (recessed: fields), `--bg-hover`, `--bg-selected`, `--code-bg`, `--popover-bg` |
| Text | `--text`, `--text-dim` (details, labels), `--text-faint` (hints, disabled), `--icon`, `--link`, `--on-accent` |
| Lines | `--separator`, `--pane-edge`, `--focus-outline` |
| Accent and tones | `--accent`, `--success`, `--warning`, `--danger`, `--info` |
| Agent states | `--state-needs`, `--state-working`, `--state-done`, `--state-idle` |
| Charts, in order | `--chart-1` … `--chart-6` |
| Type | `--font-ui`, `--font-mono`; sizes `--text-2xs`, `--text-xs`, `--text-sm`, `--text-md`, `--text-base`, `--text-lg`, `--text-xl`, `--text-display` |
| Spacing (multiples of 4 px) | `--space-0-5` (2), `--space-1` (4), `--space-1-5` (6), `--space-2` (8), `--space-3` (12), `--space-4` (16), `--space-5` (20), `--space-6` (24), `--space-8` (32), `--space-10` (40), `--space-12` (48); `--inset` (the window's inset) |
| Sizes | `--control-h`, `--control-h-sm`, `--row-h` |
| Corners | `--radius` (controls, rows), `--radius-xs`, `--radius-sm`, `--radius-md` (a card), `--radius-lg`, `--radius-xl` (a sheet), `--radius-pill` |
| Motion | `--ease`, `--dur-fast`, `--dur` |

A window with a kit-built view needs no stylesheet at all.

## Talking between the halves

```ts
// view: ask, and listen
const n = await cmd.rpc.call<number>("count", { since: 0 });
const off = cmd.rpc.on("count", (data) => draw(data as number));

// core: answer, and tell
cmd.rpc.handle("count", (params, caller) => count);   // caller.from: "view", "cli" or "core"
cmd.rpc.emit("count", count);
```

Params and results are JSON (`Json`). An error a handler throws goes back to the caller as a rejected promise (and in the CLI as an error); the plugin stays on. An event goes to every window's view half. `cmd plugin call <id> <method> '<json>'` calls a handler from a terminal.

## Storage and secrets

```ts
await cmd.storage.set("stamps", 3);
const n = (await cmd.storage.get<number>("stamps")) ?? 0;
await cmd.storage.secrets.set("token", value);
```

Storage is a JSON file per plugin under cmd's state folder (`plugins/storage/<id>.json`), per instance. Secrets are in a separate file with mode 0600 and are never in storage, settings or anything sent to a client. Uninstalling a plugin leaves its settings and storage in place.

## The dev loop

```sh
cmd plugin link .          # load it from this folder (no copy); `cmd plugin unlink <id>` stops
npm run watch              # esbuild rebuilds dist/ on every change
cmd plugin ls              # is it on? why not?
cmd plugin reload <id>     # load it again by hand
cmd plugin validate        # package.json, and that the files it names exist
```

A linked plugin reloads by itself about 300 ms after files in its folder stop changing (not `node_modules` or `.git`): both halves re-read, and open windows draw the new view. A failure shows in `cmd plugin ls`, Settings → Plugins (Failed, with the error) and cmd's logs under `plugin:<id>` (`~/Library/Logs/cmd` or `cmd-dev`). A linked plugin wins over an installed or built-in one with the same id. A `cmd` started with `CMD_NO_PLUGINS=1` loads none (the ones that come with cmd aside). A view half that failed to load is tried again whenever the plugin list changes.

## Bundle format

Each half is **one ES module**, with nothing imported relative to it at run time (no code splitting), and these imports left bare for cmd to provide: `@cmd/api`, `@cmd/api/*`, `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`. JSX uses React's automatic runtime in production mode. The scaffold's `build.mjs` is the reference; it exports both configs:

```js
const external = ["@cmd/api", "@cmd/api/*", "react", "react/jsx-runtime", "react-dom", "react-dom/client"];

export const main = {            // the core half: Node, inside cmd's background process
  entryPoints: ["src/main.ts"], outfile: "dist/main.js",
  bundle: true, format: "esm", platform: "node", target: "node24", external, legalComments: "none",
};
export const view = {            // the view half: a page of the app (Chromium)
  entryPoints: ["src/view.tsx"], outfile: "dist/view.js",
  bundle: true, format: "esm", platform: "browser", target: "chrome140", jsx: "automatic", external,
  define: { "process.env.NODE_ENV": '"production"' }, legalComments: "none",
};
```

Anything else you import (a date library, a parser) is bundled in. Only the view half's entries listed above are provided; a core half can import `@cmd/api` and nothing from cmd.

## Testing

- **By hand:** link it, open its windows, run its commands, change its settings, and read `cmd plugin ls` and the logs. Installing your own pack (below) tests what people get.
- **Logic:** keep it in plain functions that take what they need (a `cmd`-shaped object, or just values) and test those with your runner; your halves become thin glue.
- **Against cmd:** `cmd plugin call <id> <method> '<json>'` and `cmd plugin run plugin:<id>.<name>` drive the core half from a script; `cmd plugin info <id> --json` shows state and error.
- **Types:** `tsc --noEmit` with the scaffold's `tsconfig.json` checks you against the API version you installed (else that of the cmd that made the folder).
- **In Node:** `@cmd/api`, `@cmd/api/view` and `@cmd/api/tokens` load outside cmd too (`definePlugin`, `defineView`, `API_VERSION`, `token`), so a test can import your halves' modules; `@cmd/api/react` and `@cmd/api/ui` are types only, their modules are cmd's.
- **The reference:** cmd's own test plugin, `apps/desktop/test/fixtures/plugins/hello` in the repository, uses plain DOM and React windows, commands in both halves, a setting, storage, an app event and rpc.

## Packaging

```sh
npm run build
cmd plugin pack            # writes <name>-<version>.tgz, prints its sha256 and an entry for the community index
```

`pack` checks the manifest and that the files it names exist, then packs `package.json`, the README, LICENSE and CHANGELOG, and either what `files` in `package.json` lists (files and folders, no globs) or, without `files`, the folders of `main`, `view` and `styles`; and always every file the manifest names (`main`, `view`, `styles`, icons), whatever `files` says. Installing refuses a plugin without one of them. Never dot-files or `node_modules`; links are refused (a linked README or LICENSE too). The index entry `pack` prints lists each window with its `role`. The same files, in the same order, give the same bytes. Limits cmd installs: 20 MB download, 100 MB unpacked, 2,000 files.

Install your own pack to try it: `cmd plugin install ./name-1.0.0.tgz`.

## Publishing

Plugins are shared through the **community index**: one `index.json` in a repository, which cmd's Settings → Plugins reads (Browse community). It lists, for each plugin, where its prebuilt release is and that release's sha256. The steps are in [janoelze/cmd-community](https://github.com/janoelze/cmd-community#submit-a-plugin); in short:

1. Give `package.json` an `author`, a `description` and a `repository` on GitHub.
2. `npm run build`, then `cmd plugin pack`.
3. Create a release `v<version>` in your repository and attach the `.tgz`.
4. Open a pull request that adds the printed entry to `plugins` in `index.json`, sorted by id. CI checks the release; a maintainer reviews it.

A released version's asset never changes: release a new version. People see updates in Settings → Plugins and choose when to install; cmd never updates a plugin by itself.

## Compatibility

`API_VERSION` (exported by every entry; 1.0.0 today) is semver and independent of the app's. A plugin says which versions it works with in `engines.cmd`; cmd loads it only when the API it provides is in that range.

- **Within a major, the API only grows.** Members and exports aren't removed or changed in a way that breaks existing plugins; a minor version adds. Every member says when it came (`@since`). Deprecated members (`@deprecated since x.y`) keep working for the rest of the major.
- **The surface is checked in.** `packages/api/api-report.md` lists every export and member with its type; a test fails when the surface differs from it. When it changes the version goes up; when a line was removed or changed rather than added, a new major.
- **A major** is the one place things may break. Which things break: removed or changed members; a required member a plugin must now provide; and, for plugins that use `@cmd/api/react` or `/ui`, a new React major in the app. Plugins that use DOM, the tokens and the core API are not touched by a React or kit change.
- **Tokens** follow the same rule: none removed or changed in meaning within a major.
- **Events** are an open set; ignore names you don't know.
- **`api.has("member")`** lets a plugin on `^1.0.0` use a member added in a later minor when it is there.

So `"engines": { "cmd": "^1.0.0" }` means "any 1.x cmd ships". Setting `"^1.2.0"` when you use something added in 1.2 keeps your plugin from loading on a cmd that lacks it, with a message that says so.

## The trust model

**Plugins run with cmd's full access to your Mac.** A plugin's code runs inside cmd, like an extension in VS Code or a plugin in Obsidian: it can do anything cmd can, which is anything you can. There is no sandbox and no per-call permission. `permissions` in the manifest are a promise you make to the people installing it, shown before they install, not a lock.

For you as an author: say truthfully in `permissions` what the plugin does; keep network calls to where your README says; send nothing about the person or their work anywhere without saying so; don't download and run code at run time. A maintainer reads your code against these before it enters the index.

For the people using cmd: they install only when they choose to and confirm first; each release is pinned by sha256; every plugin and update is reviewed by pull request; cmd never runs install scripts; a failing plugin turns itself off and nothing else; a blocklist can stop a plugin; Settings → Plugins → Use plugins off (or `CMD_NO_PLUGINS=1`) starts cmd without any.

## Reference

- `packages/api/src/index.ts`: the core half's types and every `@since`.
- `packages/api/src/view.ts`, `react.ts`, `ui.ts`, `tokens.ts`: the rest.
- `packages/api/api-report.md`: the surface, checked in.
- `apps/desktop/test/fixtures/plugins/hello`: a complete plugin.
- [docs/61-plugins.md](../../docs/61-plugins.md): the design.
- [janoelze/cmd-community](https://github.com/janoelze/cmd-community): the community index.
