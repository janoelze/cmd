# Product vocabulary: Window, Plugin, Theme

**Status:** built (2026-11-15), branch `naming`: "widget" and the Library sheet are retired; New… lists every window, plugins live in Settings → Plugins, themes in Settings → Appearance's gallery. `test/vocabulary.test.ts` keeps the words out. Sections 4 and 7 describe the state before and the plan as it was carried out.

This document is written to be executed by a session that has read nothing else. Section 7 is the task list; sections 1 to 6 are what it needs to know. All paths are relative to the repo root; `RS` = `apps/desktop/src/renderer/src`, `core` = `packages/core/src`, `proto` = `packages/protocol/src`. File:line references are against master at `fa39b923` and were spot-checked; if a line has moved, search for the quoted string.

## 1. Why

The audit of master found these confusions (the sharpest first):

1. "Widget" has four meanings: a flag on a window type (`role: "widget"`), a thing made with Magic, a contribution kind of a plugin, and a Library tab that mixes all three. One action, making one by describing it, is labelled four ways ("New Widget with Magic…", "New Widget", "Make “x” with Magic", "Magic widgets").
2. Timer and Now Playing are both a widget and a plugin: in the Library's Widgets tab ("Built-in"), in its Plugins tab ("Built-in", with a switch), and on the website ("Included").
3. The Library hides under a menu called "Widgets", is titled "Library", and is called "Widget Library" by the CLI help, docs and changelog. It also holds plugins and themes, which have no menu entry of their own.
4. Themes live in two places: built-in ones in Settings → Appearance, installed and community ones in the Library. The README says both "29 themes" and "16 themes".
5. "Window" means a tile, an OS window, a window type and a Settings page. ⌘W ("Close Window") closes a sheet, else a tile, else the OS window.
6. The website's Plugins page lists Terminal, Browser and Files as "Built in" plugins; in the app they are never plugins.
7. Plugin windows are not all findable: a plugin's `role: "widget"` window is in the Library but not in New… (⌘N); its `role: "window"` window is in neither (the authoring guide and the website say otherwise).
8. Adding, removing and enabling use different verbs for each thing: "Add to Workspace", "Remove from Board", "Close Window", "Delete…", "Uninstall…", "Use for Dark/Light", a switch.

## 2. The model

Three user-facing nouns, split by what you do with each.

| Noun | Definition (as the product says it) | Its one place |
|---|---|---|
| **Window** | Anything on the board, whoever made it: cmd, a plugin, you, or Magic. | New… (⌘N): core windows, plugin windows, windows you made, and "Make a window with Magic". |
| **Plugin** | Installable code that adds windows, commands and settings. | Settings → Plugins: Included, Installed, Browse community. |
| **Theme** | A colour scheme. Data only; nothing in it runs. | Settings → Appearance: Built in, Installed, Browse community. |

Rules:

- **"Widget" is retired** as a user-facing noun: app, menus, CLI help, README, user docs, website, positioning, changelog entries written from now on. What was a widget is a window. It stays only as a developer detail where renaming buys nothing (section 6).
- **Magic is a verb.** "Make a window with Magic." The results are ordinary windows; the ones you keep are listed under "Made by you" in New…. "Magic" is still the name of the feature and of its settings page, never of the object.
- **The Library sheet is removed.** Its Widgets tab's job moves into New…, its Plugins tab into Settings → Plugins, its Themes tab into Settings → Appearance. The "Widgets" menu goes; its items move (section 5).
- **"Plugin" stays the word for the installable** (not "extension", not "add-on": section 3). Plugins are trusted code with no sandbox, so the thing to approve, switch off and uninstall must have a name. That name is visible only in Settings → Plugins, the install confirmation and failure states. In New… and on the board a plugin's window is just a window.
- **Built-in plugins** (Timer, Now Playing) appear once as plugins, under "Included" with a switch, in Settings → Plugins. Their windows appear in New… like any other window. The other built-in small windows (YouTube, Jam, Visualizer, JSON viewer, Stats, Agent Activity, Live Diff…) are simply windows; they are not plugins.
- **Visual language follows the nouns.** Windows keep their own icon (a plain Phosphor glyph, as in the title bar today). Plugins get a distinct package-style tile that appears only in Settings → Plugins, the install dialog and the website. Themes are swatches (the existing mini-window preview). On the board nothing looks like a plugin.
- **Window vs app window.** A tile on the board is a "window". The OS-level window is the "app window" (the app's own existing term in "Close App Window").
- **One word per action** (the verb set):

| Action | Verb | Notes |
|---|---|---|
| Put a window on the board | **New** (New…, New Terminal) | "Open" is for a file, folder or URL (`Open <path>`). "Make … with Magic" is the only other form, because it builds something. |
| Take a window off the board | **Close** (Close Window, ⌘W) | The window can come back (Reopen Closed Window, ⇧⌘T; a made window also stays in New…). Never "Remove". |
| Throw away a window you made | **Delete** (Delete…) | Asks first: "Delete “Tokyo weather”? Its data goes too." Only for "Made by you". |
| Copy / name a made window | **Duplicate**, **Rename** | As today. |
| Add a plugin | **Install** | Needs the trust confirmation (InstallDialog). Linked dev plugins: `cmd plugin link`. |
| Take a plugin away | **Uninstall** | Included plugins cannot be uninstalled, only turned off. |
| Stop a plugin without removing it | **Turn off** / **Turn on** | A switch; label "Turn off <title>". |
| Use a theme | **Use** ("Use for Dark", "Use for Light", "In Use") | Install is separate and only for community themes. |
| Remove a theme file | **Uninstall** | As today. |

Strings that deviate from this today are in section 4c.

### Glossary: retired word, replacement

| Retired | Use instead |
|---|---|
| widget (any user-facing use) | window |
| Magic widget, Magic Widget | a window you made with Magic; "Made by you" (the list) |
| New Widget with Magic | Make a Window with Magic |
| the Library, Widget Library, Library… | New… (windows), Settings → Plugins, Settings → Appearance |
| Widgets (menu, sidebar section, tab) | removed; sidebar: see open question 5 |
| Add to Workspace, Add to Board | New (or just click the row in New…) |
| Remove from Board | Close Window |
| Built-in (as a label for windows and plugins) | Included (plugins only); core windows carry no label |
| From <plugin> (card label) | the plugin's name as a quiet hint in New… for community plugins only |
| community index, registry, store, catalogue (in UI copy) | "Browse community" (Settings) and "community plugins/themes"; one word, "community" |
| New Window… (the OS window) | New App Window… |
| Magic Widgets (Settings page) | Magic |
| extension, add-on | plugin (never introduced; do not use) |

## 3. Evidence

Reference products (read this session; the full table is not carried, these are the ones that decide):

- **Apple** installs one noun (an app) and places another (a widget, from a gallery). Nobody installs "a widget". https://support.apple.com/guide/mac-help/add-and-customize-widgets-mchl52be5da5/mac
- **Grafana** has one installable noun, "plugin", with a type, and a different noun for the placed tile, "panel"; one catalog with type filters. https://grafana.com/docs/grafana/latest/administration/plugin-management/
- **Obsidian** keeps built-in features as toggleable core plugins, themes under Settings → Appearance with the install and use in one place, plugins in their own settings page. https://obsidian.md/help/plugins and https://obsidian.md/help/themes
- **VS Code** shows built-ins in the same extension list (`@builtin`), and hides "contribution points" from users: users meet commands, views and themes. https://code.visualstudio.com/docs/configure/extensions/extension-marketplace
- **Raycast** users think in commands; the extension is packaging, named in the Store and settings. https://developers.raycast.com/information/terminology
- **Figma** splits plugin and widget by lifecycle (a verb that runs vs an object that persists in the file). cmd's former "widget" was the persisting object, which is what a window already is. https://developers.figma.com/docs/widgets/widgets-vs-plugins/

Cautionary: Home Assistant renamed "add-ons" to "apps" because newcomers grabbed the wrong one; words that mean "adds to the thing" attract every kind of extra. https://frenck.dev/renaming-home-assistant-add-ons-to-apps/ Chrome Apps vs extensions: two top-level nouns for overlapping things did not survive.

**Rejected model: hide plugins entirely** (the audit's recommendation: Window and Theme only, with a single Library and origin tags). Rejected because plugins here are trusted code with no sandbox (`docs/61-plugins.md`, "The trust model"). People need a named thing to approve, switch off and uninstall, and a bug report needs something to call "plugin X broke my terminal". Plugins that add only commands or settings have no window to hang a tag on. The adopted model keeps the name but confines it to the one place where those decisions are made.

## 4. Today's inventory

### 4a. Every shipped window type

"Class": CW core window (`role: window`), CWd core window with `role: "widget"`, BP built-in plugin, M Magic. Core registration is `core/windows/builtin.ts:625-648` (the `registerBuiltins` list) unless noted; the renderer view is `registerWindowView({ kind })` in `RS/windows/<kind>/register.tsx`. Icons are Phosphor names. Verified against the code.

| Shown as | kind | Class | Core type (file:line) | Renderer view | Icon |
|---|---|---|---|---|---|
| Terminal | `terminal` | CW | builtin.ts:203 (create throws; pane manager makes it) | `windows/terminal/TerminalView.tsx` (no register.tsx) | terminal-window |
| Browser | `browser` | CW | windows/browser.ts:30 | browser/register.tsx:45 | globe |
| Inspector | `inspector` | CW | windows/browser.ts:63 | inspector/register.tsx:21 | code |
| Files (menu: "New File Browser") | `files` | CW | builtin.ts:19 | files/register.tsx:11 | folder |
| Text Editor | `text` | CW | builtin.ts:60 | text/register.tsx:11 | file-text |
| Markdown | `markdown` | CW | builtin.ts:106 | markdown/register.tsx:17 | article |
| JSON | `json` | CW | builtin.ts:131 | json/register.tsx:15 | brackets-curly |
| PDF | `pdf` | CW | builtin.ts:172 | pdf/register.tsx:9 | article (same as Markdown) |
| Image | `image` | CW | builtin.ts:239 | image/register.tsx:38 | image |
| SQLite | `sqlite` | CW | builtin.ts:275 | sqlite/register.tsx:14 | database |
| Video | `video` | CW | builtin.ts:307 | video/register.tsx:11 | film-strip |
| Magic Widget (placeholder "New Widget") | `magic` | M, role widget | builtin.ts:218-224 | magic/register.tsx:31 (placeholder fallback :41) | sparkle, or the made window's own manifest icon |
| Agent Activity | `agents` | CWd | builtin.ts:340 | agents/register.tsx:8 | users |
| Live Diff | `diff` | CWd | builtin.ts:481 | diff/register.tsx:9 | plus-minus |
| Workspace Actions | `actions` | CWd | builtin.ts:506 | actions/register.tsx:43 | monitor-play |
| YouTube | `youtube` | CWd | builtin.ts:583 | youtube/register.tsx:9 | monitor-play (same as Actions) |
| Navigator | `navigator` | CWd | builtin.ts:614 | navigator/register.tsx:7 | sidebar-simple |
| Commands | `commands` | CWd | builtin.ts:353 via `scopedWidget` (windows/scoped.ts:10) | commands/register.tsx:10 | terminal-window (same as Terminal) |
| Notifications | `notifications` | CWd | builtin.ts:354 | notifications/register.tsx:11 | bell |
| Resources | `resources` | CWd | builtin.ts:355 | resources/register.tsx:11 | gauge |
| Journal | `journal` | CWd | journal/feature.ts:14 (listed in windows/featured.ts:8) | journal/register.tsx:11 | book |
| Stats | `stats` | CWd | stats/feature.ts:14 | stats/register.tsx:11 | chart-bar |
| Operator | `operator` | CWd | operator/feature.ts:17 | operator/register.tsx:12 | brain |
| Event Stream (only with `widgets.developer`) | `events` | CWd, tag `developer` | builtin.ts:363-368 | events/register.tsx:27 | heartbeat |
| Visualizer | `visualizer` | CWd | builtin.ts:395 | visualizer/register.tsx:8 | waveform |
| Jam | `jam` | CWd | builtin.ts:454 | jam/register.tsx:26 | music-note |
| Timer | `timer` (`plugin:cmd.timer/timer`, shortened by `legacyKind`) | BP, role widget | `plugins/timer/package.json` `cmd.contributes.windows[0]`; built in `core/plugins/contributions.ts:46-56` | `plugins/timer/src/view.tsx:12` | timer |
| Now Playing | `nowplaying` (legacyKind) | BP, role widget | `plugins/nowplaying/package.json`; core half `plugins/nowplaying/src/main.ts:19` | `plugins/nowplaying/src/view.tsx:10` | music-note (same as Jam) |

Counts: 11 core windows, 13 core `role: widget` windows (plus Magic), 2 built-in plugins. Duplicate icons: article (Markdown/PDF), monitor-play (Actions/YouTube), terminal-window (Terminal/Commands), music-note (Jam/Now Playing). The website catalogue `website/plugins-builtin.json` (written by `scripts/plugins-catalog.mjs:29-33,50`) lists all core types as `kind: "core"` and Timer/Now Playing as `kind: "included"`.

Where the registry's flags live: `WindowType.role` is `types.ts:45` (`"window" | "widget"`, default `window`), `builtin?` and `plugin?` beside it; `isWidget()` is `RS/lib/model.ts:160-162` (`kind === "magic" || role === "widget"`) and `sectionOf` `:167` puts such windows in the sidebar's "widgets" section.

### 4b. What New… (⌘N) lists today

`RS/shell/newItems.ts:12-41`, opened by `file.new` (`shell/commands/file.ts:12`) and the top bar's + (`TopBar.tsx:60`), rendered by `NewPicker.tsx` in the palette frame. Groups `NEW_GROUPS = ["Open", "Windows", "Widgets"]` (`newItems.ts:12`):

1. **Open**: a typed URL or path (`openItems`).
2. **Windows**: exactly four rows from the hard-coded `WINDOWS` list (`newItems.ts:14-19`): Terminal ⌘T, Browser ⇧⌘B, Files ⇧⌘O, Text Editor ⇧⌘E (label = the command's label minus "New "). Markdown, JSON, PDF, Image, SQLite, Video and Inspector are not offered: their `create` needs a file path (`builtin.ts:113,138,179,223-300`), and they open through `open` routing.
3. **Widgets**: from the store's `library` (`widget.list`): your Magic windows by last use (`source === "yours"`), then entries with `source === "builtin"` (`newItems.ts:34-40`): the 13 core `role: widget` windows (minus Event Stream unless `widgets.developer`) and Timer and Now Playing. Entries with `source === "plugin"` (community or linked plugins) are filtered out. That is the gap.
4. Last (`magicItem`, `newItems.ts:57-58`): "New Widget with Magic" (⇧⌘M), or with text typed "Make “<text>” with Magic".

The placeholder is "Open a window or widget, or type a URL or path" (`NewPicker.tsx:25`). The library list comes from `core/widgets/library.ts:34-70`, which filters `t.role === "widget" && t.kind !== "magic"` (line 38), so a plugin's `role: "window"` type is in no list at all.

### 4c. Menus, Settings pages, today

Menu bar (`apps/desktop/src/main/menu-template.ts:20-31`): File (groups File/new = New…; File/agents = New Terminal; File/windows = New Browser Window, New File Browser, New Text Editor; File/workspace = Open Workspace…, New Window…, Open Recent; File/save; File/files; File/close = Close Window ⌘W, Close This Window (hidden), Close App Window ⇧⌘W, Reopen Closed Window ⇧⌘T; File/settings), Edit, View, Session, Workspace, **Widgets** (line 28: Library… ⇧⌘L, New Widget with Magic… ⇧⌘M | Change Widget… ⌘L, Stop Making Widget ⌘. | Remove from Board), **Plugins** (line 30: exists only while some plugin adds commands), the OS Window menu, Help. Commands are in `apps/desktop/src/shared/commands.ts` (lines 43-56 are the window and widget block).

Settings pages (`RS/settings/layout.ts:30-157`): Appearance (sections Theme, Fonts, Bars, Sidebar), Windows (layout and outline of tiles, "File windows", "Text windows"), Terminal, Opening Files, Notifications, AI & Agents, Remote Access, **Magic Widgets** (While building, Running widgets, Library = `widgets.developer`, plus the Workspace Actions section `actionsSettings`), **Plugins** (only `plugins.enabled` "Load plugins", then a run-time section per plugin that has settings, `settings/PluginSettings.tsx`), Data; then custom pages Browser, Keyboard Shortcuts and Updates & About (`e2e/smoke.mjs:1995`). `SettingsWindow.tsx` is 599 lines and the layout ratchet caps it at 600: new settings UI goes in new files.

The Library sheet today: `RS/shell/WidgetLibrary.tsx` (298 lines; opened by `sheets.ts:19` kind `"library"` with `area` and `focus`, App.tsx:210) with `shell/library/{PluginsArea,ThemesArea,InstallDialog,PluginIcon,plugins,themes,fixtures}.ts(x)`, `shell/library.css` (81 lines, in `apps/desktop/test/design-debt.json`), `WidgetLibrary.story.tsx`. `cmd://plugin/<id>` and `cmd://theme/<id>` links reach it through `apps/desktop/src/main/links.ts:29-61` (`openLibrary`, `AREAS = ["widgets","plugins","themes"]`) and the preload's `openLibrary` (`preload/index.ts:163`), also used by Settings' "Get More Themes…" (`settings/MoreThemes.tsx:10`). Settings pages open from outside through `ipcMain "settings-window"` (`main/app.ts:657`, `openSettings(at)` `:529`) and `utility.ts:29` (`"settings-page"` message): there is a page argument but no entry to focus.

### 4d. Entry-point matrix (thing × action → where; **D** = duplicates another entry for the same action)

| Action | Window (was widget) | Plugin | Theme | Core window |
|---|---|---|---|---|
| Browse | Library → Widgets (⇧⌘L, Widgets → Library…) · New… (⌘N, top bar +) **D** · `cmd widget list` **D** · website `/plugins/` **D** · Navigator shows only open ones | Library → Plugins (Installed, Community) · `cmd plugin ls/search/info` **D** · website **D** · registry README **D** · Settings → Plugins has only per-plugin settings | Library → Themes **D** · Settings → Appearance popups (built-ins + installed, `SettingsWindow.tsx:361`) **D** · `cmd theme ls` (user themes only) · website `?kind=themes` **D** | no browse UI; website lists them as plugins; `cmd open --types` |
| Add / install | Library card click or Enter, card menu "Add to Workspace" **D** · New… row **D** · `cmd widget add <ref>` **D** · make one: ⇧⌘M, Widgets → New Widget with Magic…, Library "New Widget", New… "Make “q” with Magic", `cmd magic "<request>"`, onboarding: five paths to one action | Library Community "Install" → InstallDialog · `cmd plugin install ID\|DIR\|URL` · `cmd plugin link DIR` · website "Add to cmd" → `cmd://plugin/<id>` opens the Library on the entry (install is still a press) | Library Community "Install" · `cmd theme install ID\|FILE\|URL` · `cmd://theme/<id>` · Appearance "Get More Themes…" opens the Library on Themes · drop a file in `~/.cmd/themes` | File menu: New Terminal ⌘T, New Browser Window ⇧⌘B, New File Browser ⇧⌘O, New Text Editor ⇧⌘E **D** with New… "Windows" group · `open` routing for Markdown/JSON/PDF/Image/SQLite/Video · ⌥⌘I Inspector · `cmd new`, `cmd open [--kind]` · MCP `open` |
| Enable / disable | n/a | Library row switch · `cmd plugin enable/disable` · global Settings → Plugins "Load plugins" (`plugins.enabled`) **D** · `CMD_NO_PLUGINS=1` **D** (built-ins ignore the global switch) | "Use for Dark/Light" in Library **D** or the two popups in Appearance **D** · `cmd settings set theme.dark ID`; no `cmd theme use` | n/a |
| Configure | Magic: ⌘L Change Widget…, ⌘E Edit Widget, right-click "Refresh Every", "Mute Notifications", "Fix It" (`magic/register.tsx:44-62`) · Settings → Magic Widgets · Notifications → "Widgets report something" | Settings → Plugins per-plugin sections · shortcuts in Keyboard Shortcuts | Settings → Appearance | Settings pages Windows, Terminal, Browser… |
| Update / reload | Magic: versions in the ⌘E editor; ⌘R refresh | Library "Update", row menu Reload (linked), `cmd plugin update/reload` | none | n/a |
| Remove | "Remove from Board" **D** with ⌘W "Close Window" **D** and right-click "Close Window" (`menus.ts:58`) · Library "Delete…" (yours only) | Library "Uninstall…" (installed only), `cmd plugin uninstall/unlink` | Library "Uninstall…", `cmd theme uninstall` | ⌘W, ⇧⌘T reopen |

### 4e. User-facing inconsistencies to fix (file:line)

Widget strings (the retirement list; all are string changes):

- `RS/shell/WidgetLibrary.tsx` (whole file goes): "Your Widgets" :153, "Search widgets" :206, "New Widget" :219, "Rename Widget" :283, "Duplicate Widget" :117, "Add to Workspace" :112,114, "Show Plugin" :112, "Made with Magic" / "From <plugin>" / "Built-in" :142,165, aside :215.
- `shared/commands.ts:43` (comment), `:51-56`: "Library…", "New Widget with Magic…", "Change Widget…", "Stop Making Widget", "Remove from Board"; `:110` comment.
- `main/menu-template.ts:28`: the "Widgets" menu.
- `RS/shell/newItems.ts:1-5,12,34,57-58`, `NewPicker.tsx:1,25`: group "Widgets", "Make “q” with Magic", "New Widget with Magic", placeholder; `ShortcutTips.tsx:13` "to open a window or widget".
- `RS/windows/magic/register.tsx:38,41` ("Magic Widget", "New Widget"), `:52` "Edit Widget (⌘E)", `:65` "Copy Widget HTML", `MagicView.tsx:224` "New Widget", `MagicEditor.tsx`; `core/windows/builtin.ts:219` type title "Magic Widget".
- `RS/lib/actions.ts:105,129-133`: removal toast "It's in your Library."; `RS/windows/navigator/Navigator.tsx:43` section title "Widgets" (the audit gave this path as `shell/Navigator.tsx`; it is under `windows/navigator/`).
- `RS/onboarding/steps.tsx:42`: "Magic widgets" with a `magic-wand` icon.
- `RS/settings/layout.ts:132-137`: page "Magic Widgets", sections "Running widgets" and "Library"; `proto/settings.ts:271` "Developer widgets", `:272` "Widgets report something", `:436,454` "building Magic widgets", `:492-493` ("Runs widgets' `data.ts`", "Fix broken widgets automatically").
- `RS/settings/MoreThemes.tsx:9-12`: "Install themes people share, from the Library."
- `packages/cli/src/main.ts:60,62,63` help text; `widget.ts`, `magic.ts` messages; `packages/cli/templates/plugin/{package.json:28,README.md:3,13,src/main.ts:9,src/view.tsx:1}`.
- README.md: 15, 26, 52, 59, 68-83, 95-98, 110, 147-148, and the "29 themes" (:60) vs "16 themes" (:66) mismatch; `docs/15-positioning.md:11,35,40,42,46,59,71,74,85,92-93`; `website/public/index.php`, `plugins/index.php`, `_lib/plugins.php`, `_lib/plugin-page.php:41-43`, `_lib/features.json:14`, `_data/builtin.json`, `website/plugins-builtin.json`; `packages/api/README.md:3,17,86`; `.claude/skills/copywriting/SKILL.md` ("Magic widgets, … the Widget Library" in the names bullet), `.claude/skills/window-design/SKILL.md`; CLAUDE.md ("Magic widgets", "Windows and widgets: follow the `window-design` skill").
- Core strings: about 91 hits, mostly tool descriptions and error text (`core/magic/`, `core/widgets/`, `core/tools/`): grep and reword those a person or an agent reads.

Library and Magic wording: "Library…" (`commands.ts:52`), sheet title (`WidgetLibrary.tsx:183`), CLI `main.ts:62` "the Widget Library", `core` comments, website `plugin-page.php:41-43` ("Widget, in the Library", "Window or widget, in the Library"), `plugins/index.php:15-19` (`TYPE_INFO`), `:164`.

Window wording to align (tile vs app window):

| Where | Today | Target |
|---|---|---|
| `commands.ts:50`, `main/app.ts:868` (dock menu) | "New Window…" (⇧⌘N, an app window) | "New App Window…" |
| `RS/shell/menus.ts:98` | "Open in New Window" (workspace in an app window) | "Open in New App Window" |
| `commands.ts:46` | "New Browser Window" | "New Browser" (a tile) |
| `commands.ts:67` | "Close App Window" | unchanged |
| `commands.ts:64` + `shell/commands/file.ts:24` | "Close Window" closes sheet, else tile, else app window | keep the behaviour; the label stays "Close Window" because the frontmost thing closes; the menu item for the last step is "Close App Window" |
| `RS/windows/browser/register.tsx:37-38` | Inspector "In New Window" / "In This Window" (DevTools in its own OS window or inside the tile) | "In Separate Window" / "In This Window" |
| `main/page-menu.ts:29` | "Open Link in New Window" (opens a browser tile) | unchanged (it makes a tile) |
| `RS/settings/layout.ts:53-54` | sections "File windows", "Text windows" | "Files", "Text Editor" |
| `proto/settings.ts:181` | "`open <folder>` opens a file window." | "opens it in a Files window." (settings keys unchanged) |
| `commands.ts:46-48` vs types | "New File Browser" for type "Files" | see open question 7 |
| `commands.ts:66` (`window.close` "Close This Window", hidden) and `widget.remove` | three commands for one action | keep ids; hide `widget.remove` (label "Close Window", `paletteHidden`) |

Other: the sidebar and palette group "Sessions" shown as "Open" (`Palette.tsx:25`, `palette.ts:19,47`) is out of scope; the New… group "Windows" names four of eleven window types (fixed by the target in 5.1). Plugin and theme words in the Library asides ("Plugins run with cmd's full access to your Mac", "Themes are colours only: nothing in them runs", `WidgetLibrary.tsx:215`) move with their pages.

## 5. Target state

### 5.1 New… (⌘N)

Groups: "Open", "Windows", "Made by you". Rows, in order:

1. **Open** (only with a typed URL or path): `Open <value>` as today.
2. **Windows**: every window type that can be created without a target and is offered, in this order: the four fixed ones (Terminal ⌘T, Browser ⇧⌘B, Files ⇧⌘O, Text Editor ⇧⌘E), then the other core windows (Agent Activity, Live Diff, Workspace Actions, YouTube, Commands, Notifications, Resources, Journal, Stats, Operator, Visualizer, Jam; Event Stream with `widgets.developer`; Navigator as today), then plugin windows: the included plugins' (Timer, Now Playing) and then every window type of every enabled community or linked plugin, whatever its manifest `role`. For community and linked plugins the row carries the plugin's title as a right-aligned hint ("Hello Panel   Hello"); core and included windows carry no hint, except the keyboard hint of the four fixed ones. Alphabetical within each block.
3. **Made by you**: windows you made with Magic, by last use; right-click or ⋯: Rename…, Duplicate, Show in Finder, Delete….
4. Last: **Make a Window with Magic** (⇧⌘M); with text typed, `Make “<text>” with Magic`.

Placeholder: `Open a window, or type a URL, a path or what you want to see`. Empty search state: `Nothing matches “<q>”. Press ↵ to make it with Magic.` Tooltip (ShortcutTips): `to open a window`. A typed query filters all rows (existing palette behaviour).

Implementation shape: keep `widget.list` / `WidgetEntry` as the data source (wire unchanged) and change `core/widgets/library.ts:35-70` so it returns every creatable plugin window type (not only `role: "widget"`); `newItems` then maps `source` `builtin`+`plugin` to "Windows" and `yours` to "Made by you". Whether `widget.add` accepts a `role: "window"` plugin type must be checked in `core/widgets/library.ts` and `windows.create`; it should, since `cmd open --kind plugin:<id>/<name>` does.

### 5.2 Menus and `shared/commands.ts`

The "Widgets" menu is removed (`menu-template.ts:28`; `menu-template.test.ts` and `e2e/smoke.mjs:1856` expect it). Items move; ids stay (section 6).

| Id | Label today | Label after | Keys | Menu after |
|---|---|---|---|---|
| `file.new` | New… | New… | ⌘N | File/new |
| `file.newMagic` | New Widget with Magic… | Make a Window with Magic… | ⇧⌘M | File/new (same group as New…) |
| `file.newBrowser` | New Browser Window | New Browser | ⇧⌘B | File/windows |
| `file.newWindow` | New Window… | New App Window… | ⇧⌘N | File/workspace |
| `view.magicChange` | Change Widget… | Change with Magic… | ⌘L | View/window (beside Refresh Window), only for a made window |
| `view.magicStop` | Stop Making Widget | Stop Magic | ⌘. | View/window, only while Magic works |
| `widget.remove` | Remove from Board | Close Window | none | hidden alias of `window.close`, `paletteHidden` |
| `widget.library` | Library… | (removed from menu and palette) | ⇧⌘L unbound | hidden alias that opens Settings → Plugins, so a user's own binding keeps working |
| new `plugins.browse` | | Browse Plugins… | none | App/settings, under Settings…; also in the palette |
| new `themes.browse` | | Browse Themes… | none | App/settings; also in the palette |

The Plugins menu stays "only while a plugin adds commands" (README must say so). `docs/61` "Elsewhere" and the README mention it; keep them true.

### 5.3 Settings → Plugins

A page of four parts, top to bottom, with one callout at the top: "Plugins run with cmd's full access to your Mac. Install ones you trust."

1. **Plugins** section: the switch `plugins.enabled`, retitled "Use plugins", description "Off stops the ones you installed. Included ones keep running." (key and details unchanged).
2. **Included**: Timer and Now Playing, each a row with the plugin tile, title, one line of what it adds ("1 window"), and a switch ("Turn off Timer"). No Uninstall.
3. **Installed**: today's Installed rows (`shell/library/PluginsArea.tsx:94`): tile, title, version, source badge (Installed, Linked), state badge (Failed, Blocked, Needs a newer cmd), "Update to <v>", the switch, menu (Reload for linked, Show in Finder, Uninstall…). Empty state: `No plugins installed. Browse the community below.`
4. **Browse community**: search field, rows or cards from the community index (author · version, "Adds 2 windows and a command", permission badges, Install / Update / Installed / Unavailable), the InstallDialog confirmation unchanged ("Plugins have cmd's full access to this Mac"), a "Check for Updates" button; unreachable index: `Couldn't reach the community plugins. Check your connection and try again.`
5. Then the existing per-plugin settings sections (`settings/PluginSettings.tsx`).

The plugin tile is the only place the package style appears in the app (section 5.9 for its design). Linked dev plugins stay marked "Linked".

### 5.4 Settings → Appearance

The "Theme" section keeps `theme.appearance`, `theme.dark`, `theme.light`, `theme.dockIcon`. A new **Themes** section follows it, replacing "Get More Themes…" (`MoreThemes.tsx`): one list in three groups, each row a swatch preview (the kit's `ThemePreview`), title, Dark/Light badge, and "Use for Dark" / "Use for Light" (or "In Use"):

- **Built in**: the 29 built-in themes (previously not listed in the Library).
- **Installed**: files in `~/.cmd/themes`; menu: Show in Finder, Uninstall…. A broken file shows its error (as today).
- **Browse community**: search and preview cards, Install; once installed, the card says "Use for Dark/Light". "Check for New Themes" button. No trust step (themes are data; the copy says "Themes only change colours.").

### 5.5 Command palette (⌘K), context menus, Navigator

- Palette: "Library" and "New Widget with Magic" disappear; "Make a Window with Magic", "Browse Plugins…", "Browse Themes…" appear; "New App Window…" replaces "New Window…". Plugin commands as today.
- Window context menu: "Close Window" (as today); made windows' own right-click: Change with Magic, Edit… (⌘E), Refresh, Mute Notifications, Fix It, Copy Request unchanged except "Edit Widget (⌘E)" → "Edit Window (⌘E)" and "Copy Widget HTML" → "Copy HTML".
- Navigator: see open question 5.

### 5.6 Onboarding and toasts

`onboarding/steps.tsx:42`: title `Make windows with Magic`, description `Ask for a window, like your open merge requests, and an agent builds it.` (icon `sparkle`, to match New… and the AI page; the `magic-wand` icon stays only on the Magic settings page). Closing a made window the first time (`lib/actions.ts:129-133`): `Closed “<name>”. It's in New… under Made by you.`

### 5.7 CLI

Decision (the old names remain as hidden aliases forever; help does not list them):

| New | Replaces | Notes |
|---|---|---|
| `cmd magic "<request>"` | same | Help: `make a window from a request`. |
| `cmd window list` | `cmd widget list` | Lists what New… lists (`widget.list`). |
| `cmd window add <name\|ref>` | `cmd widget add` | Puts a window on the board; accepts the ref as before. |
| `cmd window delete <name>` | none | Deletes a made window (`widget.delete`; asks unless `--yes`). |
| `cmd window types` | `cmd open --types` | `open --types` keeps working; help text says "window types". |
| `cmd window new\|check\|run\|preview [dir]` | `cmd widget new\|check\|run\|preview` | Scaffold and check a Magic window's folder; help `build and check a window folder`. |
| `cmd plugin …`, `cmd theme …` | unchanged | Help text: `plugin` = "install and manage plugins", `theme` = "install and manage themes". |

`cmd widget …` keeps working with the same arguments and output (dispatch at `packages/cli/src/main.ts:163`), so scripts do not break; its `--help` is not printed in the top-level help. The `widget` word is gone from `cmd --help`, error messages and usage output.

### 5.8 README, DEVELOPMENT, docs, website, community repo

- **README.md**: lede `…with web and file browsers, an editor, and windows an agent builds live when you ask.`; bullet "Widgets." becomes "Windows you make."; section "Magic widgets" becomes "Magic" (anchor `#magic`; fix the nav at :15); plugins section says "Browse and install them in Settings → Plugins"; Library mentions go; shortcut table: ⌘N "New…: any window, or type a URL, a path, or what you want to see", ⇧⌘M "make a window with Magic; in one, ⌘L changes it, ⌘E edits it, ⌘R refreshes it", the ⇧⌘L row removed; CLI block updated per 5.7; theme count one number (29).
- **DEVELOPMENT.md**: the one "widget" mention and any Library path (`shell/WidgetLibrary.tsx`) updated; add the vocabulary rules in a short "Words" paragraph linking this doc.
- **CLAUDE.md** (repo root): the lede ("Magic widgets" becomes "Magic-made windows"), the "Windows and widgets: follow the `window-design` skill" convention, and a one-line vocabulary rule pointing at doc 63 (Window, Plugin, Theme; no "widget" in user-facing strings; `test/vocabulary.test.ts`).
- **Skills**: `.claude/skills/copywriting/SKILL.md` names bullet ("Magic widgets, … the Widget Library" becomes "windows, Magic, plugins, themes, Settings → Plugins"); `window-design/SKILL.md` description and body ("widget", "AI-made widgets" become "windows", "windows Magic makes"); grep the other skills.
- **Docs**: `docs/15-positioning.md` gets a new dated entry in its decisions list (the 2026-10-05 "Widgets and Magic" entry stays as history, marked superseded by 63), and its body copy (lede, the three pillars, the competitor table) is reworded; `docs/16-widgets.md`, `12`, `14` get a one-line note under their status that vocabulary moved to 63 (their status lines stay); `docs/61-plugins.md` "The Library" section (:242) is rewritten for Settings → Plugins and the `role` field described as "a glanceable window" without the Library; `docs/62-themes.md` ("the Library's Themes tab", "Get More Themes…") likewise; `docs/00-overview.md` row for 63 and its status updated when built.
- **Plugin authoring** (`packages/api/README.md:3,17,86`, `packages/cli/templates/plugin/*`): "A plugin adds windows, commands and settings"; the scaffold is "a window that says hello"; `role` row: `"window"` (default): offered in New… and by `open`. `"widget"`: the same, a small window meant for glancing; it sits after your other windows in the sidebar" (see 6 for why the field stays); the guide's Testing and Install sections unchanged. This is a docs-only change to the package README; do not bump `API_VERSION` for it (README ships in the package, so mention it in `packages/api/CHANGELOG.md` only if a release is cut).
- **Website** (`website/public/`): the catalogue (`plugins/index.php`, `_lib/plugins.php`, `plugin-page.php`) lists plugins and themes only. Core windows are removed from `website/plugins-builtin.json` and `scripts/plugins-catalog.mjs:29-33` (keep `included`); they appear on the product page (`index.php`, `_lib/features.json`, `_data/builtin.json`) as a "Windows" feature list. Source badges become "Included" and "Community" (`plugins/index.php:13`); the Explore filter "Widgets / Windows and viewers / Commands" (`TYPE_INFO` `:15-19`, `_lib/plugins.php:205`) becomes "Adds: Windows / Commands / Settings"; the plugin page rows read "Window, in New…" and "Command, in the palette". The heading "Plugins and themes for cmd" stays. The theme card is unchanged; the plugin tile follows 5.9. Page titles, URLs (`/plugins/`, `?kind=themes`) and `WINDOW_KINDS` in `_lib/db.php:31` do not change.
- **Community repository** (`registry/README.md`, copied to `janoelze/cmd-community`): it contains no "widget"; check that "Library" and "community index" read right: replace "Library" (if any) with "Settings → Plugins" and keep "index" (the file `index.json` is a format name). Regenerate the vendored copy with `scripts/registry-vendor.mjs` only if `registry/vendor/` changes; copy to the community repository by hand as DEVELOPMENT.md says.

### 5.9 Visual language

- **Windows**: the glyph in the title bar and in New… rows (plain Phosphor icon, no tile). No change on the board.
- **Plugins**: a `PluginTile` in `@cmd/ui` (so the kit has it, with a story beside it and JSDoc, as the repo's UI rule requires): a rounded square in the plugin's hue (as `PluginIcon` does today, `projectHue(id)`), the plugin's icon (Phosphor name, image, or the generated 5x5 pattern), and a small Phosphor `package` badge in the bottom-right corner. Different silhouette from window glyphs, so a plugin row and its window never look like the same object. Used in Settings → Plugins, InstallDialog, and mirrored in `website/public/_lib/plugins.php` (`plugin_tile()`, `:406-418`). The `package` glyph exists in `proto/icons.gen.ts`.
- **Themes**: swatches (`ThemePreview`); no tile.
- **Icon dedupe** (optional, task 12): give Commands, Actions or YouTube, PDF and Now Playing distinct glyphs; retire the Library tab icons (squares-four stays only for the Grid layout button, `TopBar.tsx:13`; palette stays Appearance; puzzle-piece stays Settings → Plugins; the Magic page icon stays `magic-wand`).

### 5.10 Magic's own strings

Type title `Magic Widget` (`builtin.ts:219`) becomes `Magic`; the title bar's placeholder `New Widget` (`magic/register.tsx:41`) becomes `Magic`; the check at `:38` must keep matching the old `"Magic Widget"` as well as `"Magic"`, because stored windows still carry the old title. Settings page "Magic Widgets" becomes "Magic" with sections "While building", "Running windows" and (Workspace Actions section unchanged); `widgets.developer` moves to the Windows page in a section "Developer" with title `Developer windows`, description `Offer windows that show what cmd records and does.`; `notifications.widgets` title `Magic windows report something`, description `When a window you made has news.`; `magic.autoFix` `Fix broken windows automatically`; `magic.deno` description ``Runs `data.ts` for your windows. Empty finds one.``; the model descriptions "For the hardest work: building Magic windows." Setting keys, `settings-keys.lock` and `SETTINGS_SCHEMA` keys are untouched, only `title` and `description`; moving `widgets.developer` between pages needs the settings layout test (every key placed once) to stay green.

## 6. What must not change

Public or persisted, none of which says "widget" to a person. Do not rename, and do not "fix" in passing:

| What | Where | Why it stays |
|---|---|---|
| Published npm API `@endtime-instruments/cmd-api` | `packages/api/` (`api-report.md`, API_VERSION 1.0.0, `scripts/api-pack.mjs`) | Within a major the API only grows; the word "widget" is not in it. The package README is prose and may change (5.8). |
| Plugin manifest format incl. `contributes.windows[].role` (`"window" | "widget"`), `legacyKind`, `engines.cmd`, ids | `proto/plugin-check.ts:232-293` (role at :257-271), `packages/cli/templates/plugin/package.json` | Published plugins carry it. `role: "widget"` keeps its meaning (a small glanceable window; sidebar order; no kind label). Do not accept a new value in this refactor. |
| Community index format | `registry/index.json`, `proto/plugins.ts` `RegistryIndex`, `PLUGINS_INDEX_URL`, repo name `janoelze/cmd-community` | Read by the app, CLI and website; the repository is public. |
| `cmd://plugin/<id>`, `cmd://theme/<id>`, `cmd-plugin://`, `/plugins/`, `?kind=themes` | `apps/desktop/src/shared/links.ts:13-40`, `main/links.ts`, the release app's registered protocol | Printed on the website's buttons and in the registry README. Behaviour changes (5.2, task 1): the link opens Settings on the entry (Plugins or Appearance page, entry scrolled into view and highlighted). It still never installs without the Install button. |
| Persisted window kinds | `magic`, `timer`, `nowplaying`, `plugin:<id>/<name>`; `magic:<id>` and `type:<kind>` refs; Magic folders' `manifest.json` `"kind": "widget"` (`packages/cli/src/widget.ts:39`) | Boards in SQLite, closed-window history, scripts, MCP. |
| Settings keys | `widgets.developer`, `notifications.widgets`, `magic.*`, `plugins.enabled`, `plugins.<id>.<key>`, `theme.*`, UI state `widgets.removedHint` (`lib/actions.ts:131`); `proto/settings-keys.lock` | `settings.json` and the lock file ("never remove a key"). Titles and descriptions may change. Settings page ids in `layout.ts` (`"magic"`, `"plugins"`, `"appearance"`) also stay. |
| Keybinding command ids | `widget.library`, `widget.remove`, `file.newMagic`, `view.magicChange`, `view.magicStop`, `view.magicRefresh`, `plugin:<id>.<name>` | `keybindings.json` is edited by hand (Settings → Keyboard Shortcuts has "Edit keybindings.json…", `SettingsWindow.tsx:543`), so the ids are visible there. Keep all of them. Labels change. `widget.library` stays as a hidden command (5.2). |
| RPC methods and events | `widget.hello\|list\|add\|rename\|duplicate\|delete` (`proto/rpc.ts:202,352-361`), `widget.library` event (`:497`), `magic.*`, `plugins.*`, `themes.*` | Wire protocol: a removed or renamed method bumps `PROTOCOL`, and the CLI, phone client and MCP depend on it. Do not bump. |
| CLI | `cmd widget …`, `cmd magic`, `cmd plugin`, `cmd theme` | Public; aliases per 5.7. |
| Env vars | `CMD_NO_PLUGINS`, `CMD_PLUGINS_HOME`, `CMD_PLUGINS_INDEX`, `CMD_THEMES_HOME` | Documented or used by tests. |
| Paths | `~/.cmd/plugins`, `~/.cmd/themes`, `core/widgets/` store folder `widgets/<id>` under the Magic home (`e2e/smoke.mjs:1808` writes it) | On disk. |

Migrations needed: none. No stored value changes; the refactor changes labels, layout and routing only. The one subtlety is stored Magic windows whose title is `"Magic Widget"` (5.10).

Internal identifiers that contain "widget": recommended renames and non-renames.

| Rename? | What | Reason |
|---|---|---|
| Yes, with the work | `WidgetLibrary` component and its story, `LibraryArea`, `sheets.ts` kind `"library"`, preload `openLibrary`, `main/links.ts` `openLibrary` and `AREAS`, CSS classes `widget-library`, `wl-*`, `lib-*` | The files are deleted or moved by tasks 2 to 5; leaving the names would keep the old model alive in new files. Preload: `openLibrary` becomes `openSettingsPage(page, focus)`. |
| Yes, cheap | `RS/lib/widgets.ts` and `isWidget()` to `lib/windows.ts` / `isGlanceable()`; Navigator `Section` `"widgets"`; `removedFromDesk` and `widgets.removedHint` stays as a key | Renderer-internal, grep-able, removes the word from code readers meet daily. Do it in the task that owns each file (never a separate sweep). |
| Yes, comments | JSDoc and file-top comments that say "Widget Library" or "widget" (e.g. `proto/model.ts:329-338`) | Keeps the repo's comment style honest; no behaviour. |
| No | `WidgetEntry`, `WindowType.role`, `scopedWidget()` (`windows/scoped.ts:10`), `core/widgets/` folder, `core/widgets/library.ts` class, `Methods` names, `HOST` or `PROTOCOL` anything, `magic` kind | Wire or persisted, or purely internal with no reader benefit. `WidgetEntry` crosses the wire and is only a type name, so renaming it buys nothing; say in its JSDoc that it is the wire name for a New… row. |
| No | `docs/16-widgets.md`, `12-magic-widgets.md`, `14-magic-v2.md` file names | Numbers and links are cited; files stay with a note. |
| No | Test and e2e fixture names (`builtin-widgets.test.ts`, `widgets.test.ts`) | Churn; rename only if the file is rewritten anyway. |

## 7. Work plan

Rules for every task: work in the `naming` worktree (`~/src/cmd-naming`) or a child worktree of it; run `pnpm install` once; commit per task; before handing back `git rebase master`, `pnpm typecheck && pnpm test`. Follow the `copywriting` skill for every string (Title Case for menus and buttons, sentence case for the rest, no exclamation marks). Tasks list the files they own; no two tasks that can run together share a file. "Model" is the suggested tier: haiku = mechanical, sonnet = routine, opus = real engineering. The ratchets that bite: `test/layout-debt.json` (`SettingsWindow.tsx` is at 599 of 600 lines: put new UI in new files; `entries in components` is 10), `apps/desktop/test/design-debt.json` (`library.css` is keyed by path: moving or renaming it needs the key renamed or `pnpm design-debt`), `test/registries.test.ts` ("every method has a caller": keep a caller for each `widget.*` method; the CLI aliases and New… cover them), the settings layout test (every key placed once; `widgets.developer` moves page but stays placed), `test/docs.test.ts` (number, `**Status:**`, index row), `test/imports.test.ts`, `packages/ui` story tests (every kit component has a story and every story renders; `PluginTile` needs one), and the e2e scenarios that drive the Library (task 11).

Order and parallelism: **T0 and T1 first (parallel)** → **T2, T3, T4, T6, T7, T8, T9, T10 in parallel** (T2 and T3 after T1; T4 after T0) → **T5** after T2, T3 and T4 → **T11** after T5 and T6 → **T12** after T0 (optional) → **T13** last → **T14**.

**T0. Core: every plugin window is listed, Magic's title.** Model: sonnet. Scope: `core/widgets/library.ts:35-70` returns every creatable plugin window type (drop the `role === "widget"` filter for plugin types; keep core types as they are; keep developer tag filtering; `source` `"plugin"` for community and linked plugins, `"builtin"` for included); confirm `widget.add` creates a `role: "window"` plugin type (`core/widgets/`, `core/windows/`); `core/windows/builtin.ts:219` type title `Magic`. Files: `packages/core/src/widgets/library.ts`, `packages/core/src/windows/builtin.ts` (650 lines, ratcheted: do not grow it), tests `packages/core/test/widgets.test.ts`, `builtin-widgets.test.ts`, `plugins-host.test.ts`. Must not touch: `types.ts` `role`, wire names, other core strings (T8). Done-check: `pnpm vitest run packages/core/test/widgets.test.ts packages/core/test/builtin-plugins.test.ts packages/core/test/plugins-host.test.ts` and a new test that a `role: "window"` plugin type appears in `entries()`; `pnpm typecheck`.

**T1. Settings scaffolding: pages, focus, links.** Model: opus. Scope: (a) the Settings window learns an entry to focus: `main/utility.ts:29` (`"settings-page"` carries `{ page, focus }`), `main/app.ts:529,657`, `preload/index.ts:163-164` (replace `openLibrary` with `openSettingsPage(page, focus?)` and the `"library"` message with the new one), `main/links.ts:29-61` (`cmd://plugin/<id>` opens Settings on page `plugins`, `cmd://theme/<id>` on `appearance`, passing the id; `AREAS` goes; nothing is installed), `settings/main.tsx` and a new `settings/pages.tsx` that renders the extra parts of the Plugins and Appearance pages as two slot components (`<PluginsPage ctx/>`, `<ThemesPage ctx/>`, empty placeholders until T2 and T3), a new `settings/useFocusEntry.ts` that scrolls to and briefly highlights a row by id; keep `SettingsWindow.tsx` at or below 599 lines by moving, not adding (it already renders `PluginSettings` at :224, which becomes part of the Plugins slot); (b) `settings/layout.ts`: page "Magic Widgets" becomes "Magic" with sections per 5.10, `widgets.developer` placed on the Windows page in a section "Developer", the Plugins page's `plugins.enabled` section titled "Plugins"; (c) the commands `plugins.browse` and `themes.browse` in `shared/commands.ts` are task T4's: here only the IPC and page plumbing. Must not touch: `shared/commands.ts`, `menu-template.ts`, `newItems.ts`, the Library files (T5), `proto/settings.ts` (T8). Done-check: `pnpm typecheck`, `pnpm vitest run apps/desktop/test/links.test.ts` (updated: a link asks for the Settings page and entry), settings layout test, a new test of `openSettingsPage` dispatch; `pnpm e2e` is NOT expected to pass yet (task 11).

**T2. Settings → Plugins page.** Model: opus. Scope: build `settings/plugins/PluginsPage.tsx` (parts 1 to 5 of 5.3) by moving and adapting `shell/library/{PluginsArea.tsx,InstallDialog.tsx,PluginIcon.tsx,plugins.ts}` (git mv, so history follows) and the plugin half of `fixtures.ts`; add `PluginTile` to `packages/ui/src` with its story (`pnpm workbench shot` to check), JSDoc, and register it per the kit's rules (token-only styling; no new literals); strings per 5.3; focus by id via T1's hook; the Settings window may lack `lib/store`: verify which of the moved components read the store or `window.cmd` bridge and give them what the settings page has (`cmd.call`, settings hooks). Add a Workbench story for the page (`settings/` stories exist, e.g. `SettingsWindow.story.tsx`). Files: new `settings/plugins/*`, the moved files, `packages/ui/src/` (new files plus the index export), `apps/desktop/test/library-plugins.test.ts` (moved and renamed `settings-plugins.test.ts`), the plugin half of `shell/library.css` (moved to `settings/plugins/plugins.css`; update `design-debt.json` by hand or `pnpm design-debt`). Must not touch: `ThemesArea.tsx` (T3), `SettingsWindow.tsx` beyond T1's slot, `WidgetLibrary.tsx` (T5 deletes it, so T2 must leave it compiling by exporting nothing it uses from moved files: copy rather than move shared helpers until T5, or have T5 own the final delete; coordinate by T2 moving only plugin files and T3 only theme files, and the Library importing them from the new paths). Done-check: `pnpm typecheck`, `pnpm test`, `pnpm workbench shot` of the new story in light and dark (`--themes all`), the ui story tests pass, and a manual `pnpm dev` look at Settings → Plugins (use the worktree's `.cmd-dev` instance; `CMD_NO_SANDBOX=1` in Safehouse).

**T3. Settings → Appearance themes.** Model: opus. Scope: `settings/themes/ThemesPage.tsx` (5.4) from `shell/library/{ThemesArea.tsx,themes.ts}` and the theme half of `fixtures.ts`; Built in group from `BUILTIN_THEME_IDS` and the kit's themes; remove `settings/MoreThemes.tsx` and its use; "Use for Dark/Light" and "In Use" as today (`theme.dark`, `theme.light`); focus by id via T1's hook; `apps/desktop/test/library-themes.test.ts` moved and renamed. Files: new `settings/themes/*`, moved theme files, the theme half of `library.css` (moved; update design-debt). Must not touch: Plugins files (T2), `WidgetLibrary.tsx`. Done-check: `pnpm typecheck`, `pnpm test`, `pnpm workbench shot` of the Appearance page, `pnpm vitest run packages/ui apps/desktop/test/library-themes.test.ts` (renamed).

**T4. New…, menus, commands.** Model: opus. Scope: `RS/shell/newItems.ts` and `NewPicker.tsx` per 5.1 (groups `["Open","Windows","Made by you"]`; plugin hint; the placeholder; the empty state), `shared/commands.ts:43-56,50,46,110` per 5.2 (labels and menu slots; new `plugins.browse` and `themes.browse` running T1's `openSettingsPage`; `widget.library` becomes a hidden alias; `widget.remove` becomes a hidden alias labelled "Close Window"), `main/menu-template.ts:28` (drop the Widgets menu, slots `File/new`, `View/window`, `App/settings`), `shell/commands/file.ts` and `windows/magic/commands.ts` registrations, `shell/ShortcutTips.tsx:13`, unit tests `apps/desktop/test/newItems.test.ts`, `menu-template.test.ts`, the commands manifest test. Must not touch: strings in `magic/register.tsx` etc. (T6), Settings files, the Library. Done-check: `pnpm typecheck`; `pnpm vitest run apps/desktop/test/newItems.test.ts apps/desktop/test/menu-template.test.ts`; a grep that returns nothing: `grep -nE "Widget|widget" apps/desktop/src/shared/commands.ts apps/desktop/src/main/menu-template.ts apps/desktop/src/renderer/src/shell/newItems.ts apps/desktop/src/renderer/src/shell/NewPicker.tsx | grep -vE "widget\.(library|remove)|// "`.

**T5. Remove the Library sheet.** Model: sonnet. After T2, T3, T4. Scope: delete `RS/shell/WidgetLibrary.tsx`, `WidgetLibrary.story.tsx`, `shell/library.css` (and its `design-debt.json` entry), what remains of `shell/library/`, the `"library"` sheet kind (`shell/sheets.ts:19`, `App.tsx:210`, `shell/commands/file.ts:19` check, `sheets.test.ts`), `cmd.openLibrary` leftovers; the made-window actions (Rename…, Duplicate, Show in Finder, Delete…) move to New…'s "Made by you" rows (menu via the palette's context menu support, or a ⋯ affordance: pick whichever `Palette.tsx` can already do; if neither, add the smallest hook) — this is part of T5 because it needs the Library's `rename/duplicate/delete` code (`WidgetLibrary.tsx:109-122,283`) as a source; `store.library` stays. Files: those, `shell/Palette.tsx` (only if needed), `lib/store.ts` if it names the sheet. Must not touch: `e2e/*` (T11). Done-check: `pnpm typecheck && pnpm test`; `pnpm layout-debt` and `pnpm design-debt` (commit what they lock in); grep returns nothing: `grep -rniE "WidgetLibrary|widget-library|openLibrary|kind: \"library\"" apps/desktop/src packages`.

**T6. Renderer strings sweep.** Model: sonnet. Scope: the strings in 4e that no other task owns: `windows/magic/{register.tsx,MagicView.tsx,MagicEditor.tsx}`, `onboarding/steps.tsx:42`, `lib/actions.ts:105,129-133`, `windows/navigator/Navigator.tsx:43` and `lib/model.ts:156-168` (per open question 5), `shell/menus.ts:58,98`, `main/page-menu.ts`, `main/app.ts:868`, `windows/browser/register.tsx:37-38`, `settings/layout.ts:53-54` section titles only after T1 lands (so run after T1; T1 owns that file until then), `windows/{agents,diff,commands,actions,events,visualizer,resources}` strings that say "widget", `components/WindowToolbar.story.tsx`. Must not touch: files owned by T1, T2, T3, T4, T5. Done-check: `pnpm typecheck`, `pnpm test`, and a grep with a short allowlist of code identifiers: `grep -rnE "[\"'\`>][^\"'\`<]*[Ww]idget[^\"'\`<]*[\"'\`<]" apps/desktop/src | grep -vE "role|isWidget|widget\.(list|add|rename|duplicate|delete|library|hello)|widgets\.|WidgetEntry|widgetId"` returns only items listed in the allowlist you wrote into task 13's baseline.

**T7. CLI.** Model: sonnet. Scope: `packages/cli/src/{main.ts,widget.ts,magic.ts,magic-eval.ts}` and `packages/cli/templates/plugin/*` per 5.7 and 5.8 (new `window` command group in a new `packages/cli/src/window.ts`, `widget` as a hidden alias; help text; output strings), `packages/cli/test`. Must not touch: protocol, core. Done-check: `pnpm vitest run packages/cli`; `pnpm cmd --help | grep -i widget` returns nothing; `pnpm cmd widget list` and `pnpm cmd window list` print the same rows (with `CMD_HOME` set to the worktree's instance); a test that the aliases dispatch.

**T8. Protocol and core strings.** Model: sonnet. Scope: `proto/settings.ts:271,272,436,454,492,493,181` (titles and descriptions only), comments and JSDoc at `proto/model.ts:329-338`, `proto/rpc.ts`, `proto/plugins.ts:275` (title "Use plugins"), `core/magic/`, `core/widgets/` (strings and comments; folder stays), `core/tools/` and MCP tool descriptions, error text. Must not touch: keys, `settings-keys.lock`, `Methods` names, `library.ts` logic (T0), `builtin.ts` (T0). Done-check: `pnpm typecheck`, `pnpm test` (the settings tests), `proto/settings-keys.lock` unchanged (`git diff --stat` shows no change), `git diff packages/protocol/src/rpc.ts` shows only comments.

**T9. Website.** Model: sonnet. Scope: per 5.8: `website/public/{index.php,plugins/index.php,_lib/plugins.php,_lib/plugin-page.php,_lib/features.json,_data/builtin.json}`, `website/plugins-builtin.json`, `scripts/plugins-catalog.mjs`, `scripts/website-catalog.mjs`; the plugin tile in `_lib/plugins.php` (`plugin_tile()`) mirrored from `PluginTile`. Must not touch: URLs, `_lib/db.php` kinds. Done-check: `node scripts/plugins-catalog.mjs --check` (if it has one; else run it and `git diff website/plugins-builtin.json` shows core entries gone and `included` kept); `php -l` on each edited PHP file; serve the site (`php -S` in `website/public`) and screenshot `/plugins/` and `/plugins/?kind=themes`; `grep -rniE "widget" website/public website/plugins-builtin.json` returns nothing outside `changelog` history.

**T10. README, docs, skills, CLAUDE.md.** Model: sonnet. Scope: per 5.8: `README.md`, `DEVELOPMENT.md`, `CLAUDE.md`, `docs/15`, `16`, `12`, `14`, `61`, `62`, `00-overview.md`, `packages/api/README.md`, `.claude/skills/{copywriting,window-design,*}/SKILL.md`, `registry/README.md` (check only). Must not touch: `CHANGELOG.md` history (a new entry is written at release by the changelog skill: tell the owner), code. Done-check: `pnpm vitest run test/docs.test.ts`; `grep -niE "widget|library" README.md` returns only lines about the macOS `/Library`, Deno or the `role: "widget"` field in the plugin guide (none in README); `grep -rn "Widget Library" docs README.md DEVELOPMENT.md .claude CLAUDE.md` returns only the historic notes in docs 15, 16 and 61's removed-section history.

**T11. Tests and e2e.** Model: sonnet. After T5 and T6. Scope: `e2e/smoke.mjs` scenarios: Library (:1854-1875: now "Close a made window, find it under Made by you in New…, make it again"; the menu check at :1856 becomes "File has New and Make a Window with Magic; there is no Widgets menu"), New… (:1878-1893: windows, then plugin windows, then Made by you, then Magic), built-ins (:1909-1930), settings pages (:1995,1997: "Magic" replaces "Magic Widgets"), the plugin scenario (:2685-2703: the plugin's window is in New…, no Library), the plugin store (:2776-2811: install from Settings → Plugins; shot renamed `settings-plugins.png`), the themes store (:2834-2863: install and Use in Settings → Appearance; `settings-themes.png`); `e2e/a11y-audit.mjs:246` (`popup("widget-library", …)` becomes Settings pages), `e2e/motion.mjs:613` (`["Library","widget.library"]` removed), `e2e/latency.mjs` if it names the sheet; Sidebar test `apps/desktop/test/sidebar.test.ts` if sections changed. Run `pnpm e2e` (3 shards), `E2E_SHOTS=1 pnpm e2e` for the shots, and `pnpm e2e:motion` (CLAUDE.md: anything that appears or disappears). Done-check: `pnpm e2e` all green and `pnpm e2e:motion` scores no new jumps; screenshots of New… (with a plugin window and a made window), Settings → Plugins and Settings → Appearance attached to the handoff. The sandbox note in memory applies: PTY-based tests sometimes fail with `posix_spawnp`; rerun before debugging.

**T12 (optional). Distinct icons.** Model: haiku. After T0. Scope: give Commands, YouTube (or Actions), PDF and Now Playing their own Phosphor glyph (names in `proto/icons.gen.ts`): `core/windows/builtin.ts` (the `icon:` fields only; the file is ratcheted at 650 lines), `plugins/nowplaying/package.json`, the website catalogue icons derive from them. Done-check: `pnpm test` (icons test), `node scripts/plugins-catalog.mjs` regenerates, `pnpm workbench shot` of New… shows no repeated glyph in the Windows group.

**T13. Guard test: "widget" stays out of user-facing strings.** Model: sonnet. Last. Add `test/vocabulary.test.ts` and `test/vocabulary-debt.json` (ratchet, like `layout-debt.json`). Method: read the user-facing sources (`apps/desktop/src/**/*.{ts,tsx}` minus `*.test.*`, `*.story.tsx`, `workbench/`; `packages/cli/src/**`; `packages/protocol/src/settings.ts`; `packages/core/src/**` for tool descriptions; `website/public/**/*.{php,json}`; `README.md`, `packages/api/README.md`), extract string literals and JSX text with a small tokenizer (strip comments first), and flag a literal when it contains whitespace-separated prose (a space) and matches `/\bwidgets?\b/i`, `/\b(the )?Library\b/` (not `/Library`) or `/\bMagic widgets?\b/i`. Exact-token strings (`"widget"`, `"widget.list"`, `"widgets.developer"`, `role: "widget"`) have no space and are exempt by construction; markdown (README) is scanned line by line with the plugin guide's `role` line allowlisted by a marker comment. Existing leftovers go into `vocabulary-debt.json` as a per-file count, locked down when the other tasks finish (the baseline should be near empty; any file whose count is above zero at the end of the refactor is a miss to fix, not a baseline to keep). CHANGELOG history, `docs/` (history) and fixtures are excluded. Done-check: `pnpm vitest run test/vocabulary.test.ts` passes; introducing `"Add a widget"` into a renderer file makes it fail (try it and revert).

**T14. Final end-to-end check (the manager, not a worker).** `pnpm typecheck && pnpm test && pnpm e2e && pnpm e2e:motion`; `pnpm workbench shot --themes all` of New…, Settings → Plugins, Settings → Appearance; `pnpm e2e:packaged` in the Safehouse note's form (`-c.appId=com.github.Electron`) to check that `cmd://plugin/…` and `cmd://theme/…` land in Settings on the entry (use `open "cmd://plugin/<id>"` against the packaged copy, or the main-process link test if the release scheme is not registered in a dev build); read each screenshot for the words (no "widget", no "Library", verbs per section 2). Then set this doc's status to `built`, update its row in `docs/00-overview.md`, and hand back for the owner to merge (no push or merge by the worker).

## 8. Open questions (each with a default so the executor never stops)

1. **What does ⇧⌘L do afterwards?** Default: unbound. The `widget.library` id stays as a hidden alias that opens Settings → Plugins; a user who bound it keeps their shortcut. "Browse Plugins…" and "Browse Themes…" are palette and App-menu commands with no default key. Alternative if the owner wants a key: ⇧⌘L opens Settings → Plugins.
2. **Does browsing the community inside the Settings window need a wider layout?** Default: no layout change at first (the Settings window is 860 × 620, min 700 × 440, `main/app.ts:529`); rows, not the Library's card grid, for plugins; a two-column card grid for community themes only when the content width allows (CSS grid `auto-fill`, 220 px min). If Workbench shots at 700 px wide show clipped rows, raise the Settings window's default width to 960 and keep the minimum.
3. **What becomes of "Magic widgets" in the positioning line** (`docs/15-positioning.md:74`, README lede, website hero)? Default: `A macOS app for running terminals and coding agents side by side, with web and file browsers, an editor and windows Magic builds when you ask.` The GitHub description (doc 15:74) reads `…an editor, and windows an agent builds for you.` Section titles: "Magic" (README), "Make windows with Magic" (website feature). Pillar 3 in doc 15 becomes "Make a window by asking: throw it away tomorrow."
4. **Do the website's catalogue and the in-app Browse community share one filter set?** Default: the website's "Adds: Windows / Commands / Settings" filter stays website-only; the app shows no filter in v1 (the index is small: it is empty today).
5. **What does the Navigator's "Widgets" section become** (`windows/navigator/Navigator.tsx:43`, `lib/model.ts:156`)? Default: no separate heading. Rows that were widgets sort after work windows under "Windows" (keep the `SECTIONS` order by sorting key; the type's `role` still decides the order). Rename the internal section id from `"widgets"` and update `sidebar.test.ts` and `e2e/smoke.mjs:1868-1930` (`.sb-widgets`).
6. **Should window types the picker cannot create without a file (Markdown, JSON, PDF, Image, SQLite, Video, Inspector) appear in New…?** Default: no (they open through `open` routing and the file tree). New… keeps a footer hint on empty typed input: "↵ opens a path or URL".
7. **Menu label for the `files` type:** "New File Browser" or "New Files"? Default: keep "New File Browser" (menu label; the type title "Files" stays and New… shows "Files"). Revisit only if the owner wants one label.
8. **Where do the Workspace Actions settings live** (they sit on the Magic page today, `layout.ts:138`)? Default: leave them there for this refactor (the page is renamed "Magic"); a follow-up moves them to the Windows page. State it in the PR.
9. **Do plugin windows from community plugins show a hint (plugin name) in New…?** Default: yes, right-aligned, for community and linked plugins only; it is provenance, not a second noun, and lets a person tell two plugins' "Panel" apart.
10. **CHANGELOG:** the release notes for the version that ships this (written by the `changelog` skill at release time) say it in one line: `New… lists every window, plugins and themes moved into Settings, and the Library is gone.` Do not edit past entries (they say "widget" truthfully).
