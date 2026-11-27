<p align="center">
  <img src="apps/desktop/build/icon.png" width="128" alt="cmd app icon">
</p>

<h1 align="center">cmd</h1>

<p align="center">
  A macOS app for running terminals and coding agents side by side.
</p>

<p align="center">
  <a href="https://github.com/janoelze/cmd/releases/latest">Download</a> ·
  <a href="https://endtime-instruments.org/cmd/">Website</a> ·
  <a href="#features">Features</a> ·
  <a href="#magic">Magic</a> ·
  <a href="#keyboard-shortcuts">Shortcuts</a> ·
  <a href="#cli">CLI</a> ·
  <a href="DEVELOPMENT.md">Development</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/hero-dark.png">
  <img alt="cmd in the grid layout: agents grouped by what needs you in the sidebar, three Claude sessions, htop, an editor and a browser window" src="docs/screenshots/hero-light.png">
</picture>

cmd runs terminals and coding agents side by side, with web and file browsers, an editor, and windows an agent builds live when you ask.

## Install

Requires macOS on Apple silicon. Install or update with:

```sh
curl -fsSL https://raw.githubusercontent.com/janoelze/cmd/master/scripts/install.sh | sh
```

Or download the `.dmg` from the [latest release](https://github.com/janoelze/cmd/releases/latest) and move cmd to Applications. cmd updates itself in the background and installs the update when you quit; your terminals keep running. Settings → Updates switches to notify-only or off.

**Agent state.** cmd recognises a running agent by its process alone. To also see what it's doing (working, waiting for input, done, what it changed), cmd puts its hook into Claude Code (every config folder it finds, profiles included), Codex and Gemini CLI by itself, keeping a copy of each file it changes; Settings → AI & Agents → Hooks shows where, and turns that off. Codex runs a new hook only after you approve it once with `/hooks`.

## Features

- **Layouts.** Focus on one window, tile them in a grid, scroll through a strip inspired by [PaperWM](https://github.com/paperwm/PaperWM), or place them on an infinite canvas with a minimap.
- **Workspaces.** A workspace is a folder you work in, with its own terminals, agents and windows. `cmd .` or ⌘O opens one; switch in place, or give each workspace its own app window (⇧⌘N, or Settings → Windows → Open each workspace in its own window). cmd reopens every window where it was, per display setup: laptop alone, or at the desk.
- **Agent detection.** Claude Code, Codex, Gemini, Aider and others are recognised in any terminal, even behind wrappers and sandboxes.
- **The Cockpit.** A window that floats over every app and Space (⇧⌘C, the gauge in the top bar, or a hotkey of your own in Settings → AI & Agents): every workspace and agent at a glance, and a conversation with a manager for your agents. Tell it where the work should go and it keeps the agents moving that way, answers what your direction covers, asks you the rest, and shows each decision with the direction it followed. Drop or paste files to send them along as paths. Needs an AI provider.
- **Waiting agents first.** Agents waiting for input are listed first, then working, then done. ⌃⌘J jumps to the next one.
- **Remote access (beta).** Pair a phone or another browser with a QR code and use your terminals and agents on the go, end-to-end encrypted. Through the hosted relay, or straight to your Mac over Tailscale or your own HTTPS address (Settings → Remote Access, `cmd remote setup`).
- **Terminals keep running.** A background process owns them, so quitting, reloading or updating the app doesn't end them.
- **Session search.** Full-text search over Claude Code, Codex, Qwen Code and Copilot CLI transcripts. Return resumes a session.
- **Your history, kept.** cmd keeps its own copy of every agent session, with the commands you ran and what they printed, commits, pages and files: searchable, a year by default, on this Mac only. Credentials are redacted before anything is stored. Settings → Data says what's kept, for how long, and what never to record; `cmd data forget` deletes a session or a project for good.
- **Stats.** How you and your agents used cmd: agent time and yours, turns and how they ended, the commands you run most and how often they fail, tokens, commits. The Stats window reads like Screen Time, and every number opens its chart. `cmd stats` shows the same in a terminal.
- **Session summaries.** Right-click an agent's title bar and choose Summarize Session: a Markdown window fills in with what the session did, ready to edit and paste into a message or ticket. Needs an AI provider (Settings → AI & Agents).
- **Windows you make.** Describe what you want to see and Magic builds a live window for it; New… (⌘N) keeps the ones you made, beside cmd's own (Agent Activity, a Live Diff of your uncommitted changes). [More below](#magic).
- **Web browser** next to your terminals, with phone, tablet and desktop sizes, and Chrome's DevTools: ⌥⌘I, the toolbar's Inspector button or right-click › Inspect Element open the inspector in a window beside the page, so the page keeps its size, or inside its window (right-click the title bar › Open Inspector).
- **Files and editor.** A file browser, a text editor, Markdown windows and JSON windows (a tree you fold, JSON Lines too). ⌘E switches a Markdown or JSON window to the editor and back, at the line you're on. The editor keeps a file's indentation and line endings, and a reload brings you back where you were. `open README.md` in a shell opens it in cmd.
- **SQLite.** Open a `.sqlite` or `.db` file to browse its tables: rows sorted and filtered, the structure, and a read-only query. It updates as the file changes.
- **Images.** PNG, JPEG, GIF, WebP, AVIF and SVG open in an image window: fit or zoomed, sharp at actual size, with the folder's other images on ← and →.
- **Drag and drop.** Drop files on a terminal to type their paths (agents take images as attachments), on the file browser to move them into a folder (⌥ copies), or anywhere else to open them. Drag rows from the file browser, or a window's title icon, out to Finder or any app.
- **Notifications.** Waiting agents, bells and finished commands mark the terminal until you look, and count on the Dock badge.
- **Plugins.** Add windows, commands and settings to cmd. Browse, install and turn them off in Settings → Plugins, or run cmd without them (`CMD_NO_PLUGINS=1`). [More below](#plugins).
- **Themes.** 29 built in, light and dark, following the system or not, and more from the community, all in Settings → Appearance: one press installs one, Use for Dark or Light chooses it. A theme is a JSON file of colours, nothing in it runs; put your own in `~/.cmd/themes` and it applies as you edit it ([docs/62](docs/62-themes.md)).
- **Quick Commands.** Save the commands and prompts you type every day in Settings → Quick Commands, and run them from Session → Quick Commands, the palette, a shortcut of their own or `cmd quick run`. They're typed into the terminal you're in (or sent to the agent in it), run in a new terminal, or opened as a page. `{{file}}`, `{{selection}}`, `{{branch}}` and friends fill in from what you're looking at, and `{{ask:name}}` asks when it runs. Values go into shell commands quoted.
- **Keyboard first.** ⌘K finds windows, commands and past sessions. Every action is in the menu bar, and every shortcut can be remapped.
- **CLI.** `cmd` spawns, messages, waits on and stops agents, so an agent can run other agents.
- **Agent integration (beta).** Agents in cmd's terminals know they run in cmd: their pane and workspace, the agents working beside them, and cmd's tools to open a browser next to them, start other agents and wait for them, read other terminals and arrange the board. Turn it on in Settings → Agents: cmd adds its MCP server to Claude Code, Codex and Gemini CLI, and takes it out when you turn it off. What asks first is up to you, per kind of action (open websites, type into terminals, act on web pages…) in Settings → Agents → Permissions; an approval opens at once and Return allows it, once, for the agent's session or always in that workspace.
- **A complete terminal.** Find in scrollback, jump between prompts, copy a command's output, inline images, copy from programs over ssh, and a check before risky pastes.

## Magic

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/magic-dark.png">
  <img alt="Windows made with Magic in a grid: GitHub Actions runs, the weather in Tokyo, a EUR to JPY chart, disk space, a tea timer, and an empty Magic window asking what it should show" src="docs/screenshots/magic-light.png">
</picture>

Press ⇧⌘M and type what you want to see: "my open merge requests", "the last CI runs", a JSON URL, a command. An agent looks around with read-only commands, writes a small window, checks that it works, and shows it in your theme. The window refreshes on its own without calling the model. Change it by asking (⌘L), edit its versions, settings and files (⌘E), or close it when you're done: it stays in New… under Made by you, ready to open in any workspace.

**Setup.** Magic uses your own Anthropic or OpenAI API key, asked for on first launch and kept in Settings → AI & Agents. cmd picks the newest models your key can use. Keys are stored outside `settings.json` and readable only by you. The data of windows you make runs on [Deno](https://deno.com); cmd uses yours or downloads its own.

**Safety.** The agent can only read. Its commands pass a read-only policy, and the windows it makes run in a sandbox with only the hosts and programs they declare. Your keys, keychains, browser profiles and `.env` files are off limits, and tokens never reach the model.

## Plugins

A plugin is a folder that adds windows, commands or settings to cmd, with code that runs in cmd's background process, in the app, or both. They come from Settings → Plugins: the ones that ship with cmd (Included) and the ones you installed, each with a switch (installed ones also Update, Reload and Uninstall), and Browse community with what each adds and what it says it does. A plugin's windows are in New… like any other; its commands are in the command palette and, while a plugin adds any, the Plugins menu; its shortcuts can be remapped like any other.

**Safety.** Plugins run with cmd's full access to your Mac, like an extension in VS Code. cmd says so before it installs one, shows what the plugin says it does, installs only the exact release the community index pins by sha256, never runs install scripts, and lets a maintainer block a plugin that turns out harmful. Turn one off in Settings → Plugins, or start cmd without any (Settings → Plugins → Use plugins, or `CMD_NO_PLUGINS=1`: the plugins that ship with cmd still run). Install only plugins you trust.

**Writing one.** `cmd plugin new my-plugin` makes a folder to build and `cmd plugin link .` loads it while you work: [packages/api/README.md](packages/api/README.md). Publishing goes through the community index ([janoelze/cmd-community](https://github.com/janoelze/cmd-community)). The design is [docs/61](docs/61-plugins.md).

## Keyboard shortcuts

Every shortcut is a menu-bar item. Remap them under Settings → Keyboard Shortcuts or in `~/.config/cmd/keybindings.json`.

| | |
|---|---|
| ⌘N | New…: any window, or type a URL, a path, or what you want to see |
| ⌘T | new terminal, in the folder of the selected window |
| ⇧⌘M | make a window with Magic; in one, ⌘L changes it, ⌘E edits it, ⌘R refreshes it |
| ⌘O / ⇧⌘N | open a workspace here / in a new app window |
| ⌘K | command palette: type to search files, commands, past sessions and history, each in its tab (⇥ moves on); `>` commands, `@` windows, `:` a line in the text editor |
| ⌥⌘1 / 2 / 3 / 4 | focus / grid / strip / canvas |
| ⌘↩ | focus on the selected window, and back |
| ⌥⌘+ / ⌥⌘− | strip: make the selected window wider / narrower (a sidebar: the sidebar) |
| ⌃⌘J | next session that needs you |
| ⇧⌘C | show or hide the Cockpit |
| ⌥⌘← / ⌥⌘→, ⌘1–9 | previous / next session, select a session |
| ⌘W / ⇧⌘W | close the terminal (asks if something runs) / close the window |
| ⇧⌘T | reopen the last closed window where it was (a terminal comes back in its folder, running nothing) |
| ⌘F, ⌘G / ⇧⌘G | find in the window (a terminal's scrollback, a page, a file), next / previous |
| ⌥⌘F | find and replace in the text editor |
| ⌘R | refresh the selected window: reload a page, update a made window's data |
| ⌥⌘I | browser: show or close the inspector (DevTools) |
| ⌃G, ⌘/, ⌥↑ / ⌥↓, ⌥Z | text editor: go to line, comment, move lines, word wrap (more in Edit › Lines and Code Folding) |
| ⌘↑ / ⌘↓ | jump to the previous / next prompt |
| ⇧⌘A | copy the last command's output |
| ⌥-drag | select text in programs that use the mouse |
| ⇧⌘1 / ⇧⌘2 | canvas: fit all / zoom to the selected window |
| ⇧⌘F | search past sessions (the palette on its Sessions tab; Files and History are a ⇥ away: names and lines, commands and what they printed, pages) |
| ⌃⌘S | show or hide the sidebar |
| ⌘, | settings |

**Canvas.** Drag a title bar to move a window and an edge to resize it. Pinch or ⌘-scroll to zoom, scroll to pan, double-click to zoom to a window or fit everything.

**Sidebar.** Windows are grouped into Needs you, Agents and Windows, followed by recent past sessions. Right-click a row for more: copy the resume command, reveal the transcript, new terminal here.

## CLI

```sh
cmd ls                               # terminals and agents as a tree
cmd new -- htop                      # open a terminal running a command
cmd spawn claude "fix the tests"     # start an agent; inside an agent it becomes a child
cmd send <agent> "also update docs"
cmd read <agent> --lines 40
cmd wait <agent…> --any --timeout 50
cmd kill <agent> --tree
cmd agents rename <agent> Tours       # name it; <agent> is an id or a name (`cmd send tours "…"`)
cmd notify "deploy finished"         # marks this terminal inside cmd
cmd cockpit                          # show or hide the Cockpit; `cmd cockpit "skip flaky tests for now"` tells it something
cmd cockpit log                      # its conversation; `stop`, `new`, `history`, `open ID`, `direction`
cmd events                           # NDJSON event stream
cmd settings                         # list; `set KEY VALUE`, `reset KEY`, `path`
cmd hooks                            # agent configs and whether cmd's hook is in them; `install`, `remove`
cmd tools                            # cmd's tools for agents; `cmd tool look '{}'` runs one as this terminal's agent
cmd mcp                              # the same tools as an MCP server over stdio (what agent configs start)
cmd agents turns <agent>             # what an agent did, turn by turn (also: events, coverage, homes)
cmd agents summary <agent>           # summarise its session with AI, as Markdown
cmd data query --type git. --since 7d # what cmd recorded (also: stats, explain, subscribe, ai, forget, export)
cmd stats --range month              # how cmd was used; `cmd stats commands.runs --by command` for one stat
cmd quick run "Push Branch"          # a Quick Command; `cmd quick` lists them, `add NAME BODY`, `rm NAME`
cmd magic "how full is my disk"      # make a window with Magic without the app
cmd window list                      # what New… lists; `cmd window add <name>` puts one on the board
cmd plugin ls                        # plugins and whether they run; `search`, `install ID`, `link DIR`, `new NAME`, `pack`
cmd theme ls                         # your themes; `install ID|FILE|URL`, `uninstall ID`, `validate FILE`
```

`cmd` is on the PATH in cmd's terminals. To use it elsewhere, link `~/Library/Application Support/cmd/bin/cmd` onto your PATH, or run it from a checkout ([DEVELOPMENT.md](DEVELOPMENT.md)).

## Configuration

Settings live in `~/.config/cmd/settings.json`. Change them in the Settings window (⌘,), with `cmd settings set`, or in the file; changes apply immediately.

## How it works

An Electron app in front of a separate core process that owns the terminals, agents, settings and the event log (everything cmd records, in `data/events.sqlite`; what's derived from it, like the search index, in `data/views.sqlite`). The app, the CLI and agent hooks talk to the core over a Unix socket. Design notes are in [`docs/`](docs/00-overview.md), building and contributing in [DEVELOPMENT.md](DEVELOPMENT.md).

## License

cmd is © 2026 Jan Oelze, licensed under the [GNU AGPL v3](LICENSE) (AGPL-3.0-only). To use it under other terms, for example in a closed-source product, ask about a commercial license.

Contributions are accepted only under a contributor license agreement that lets cmd keep offering both licenses.
