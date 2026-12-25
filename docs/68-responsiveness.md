# Responsive under load

**Status:** built: flow control and batching in the PTY host, a direct terminal path, and fixes for the repeated log search, false host losses, stall names and the log's slow reads; hidden terminals' output and agents' priority were measured and dropped; the log's maintenance can still block the core.

Terminals froze and the core became unreachable while agents worked. This says why, what other terminals do, what cmd does now, what was dropped and what is open.

## What happened

The author's core log, 17 to 25 December 2026: 161,548 blocks of the core's thread over 100 ms, 48,000 of them over 1 s.

- **A 2 s rhythm.** 88 % of blocks began exactly 2.0 s after the one before. For an agent without hook events, `AgentTracker.tick()` searched every hook event since the agent started, each time (`ActivityView.claim`): 95 ms for 7 days, 310 ms for 25, per agent, on a 4.6 GB log. Likely the main cause, not proven: the agents of that week are gone. *Fixed: a search that found nothing isn't repeated until the pane gets an event.*
- **A living PTY host given up.** Its requests time out after 10 s and three in a row meant "lost". A round of screen saves is one request per terminal, and timers run before sockets are read, so one long block of the core expired them all with the answers waiting. The core then cut every client and restored every terminal, six times in two days, and stopped trying after five for good. *Fixed: a late timer waits again, the socket is read before a request expires, a round counts once, a host that is still talking isn't lost, and the limit is five in ten minutes.*
- **Blocks nobody named.** 99 % said "(idle: timers, I/O callbacks)". *Fixed: timers and output are named (`marked`), short runs of one activity add up, and each `[lag]` line has the thread's CPU time (`cpuMs`). Near the block's length: our code. Near zero: waiting on a disk or lock, or a starved or sleeping Mac.* The blocks of 10 to 30 s are unexplained until this has run for a while.
- **Terminals that stopped following.** While xterm had paused an out-of-view terminal's renderer, a resize left the scrollbar at the old height; the next sync scrolled the terminal up and xterm took that for the person scrolling, so an agent's window looked frozen after a view switch while it printed. On master too; likely part of the reported stalls, not confirmed on the author's setup. *Fixed in `windows/terminal/scroll.ts`, which uses private members of xterm: run `terminal-size.test.ts` and the `terminal-follows` e2e scenario after upgrading xterm. Also fixed: a fit timer that was never cleared could leave a terminal at its old width (`FitPace` in `fits.ts`).*

## What others do

| | Design | Source |
|---|---|---|
| Ghostty | A thread for IO and one for rendering per terminal; nothing else runs on them | [Hashimoto](https://mitchellh.com/writing/ghostty-and-useful-zig-patterns) |
| tmux | A client too far behind has its pane paused, then takes the screen instead of the backlog | [Control mode](https://github.com/tmux/tmux/wiki/Control-Mode) |
| Mosh | Sends the newest screen state, at a rate the link can take, not every byte | [paper](https://mosh.org/mosh-paper.pdf) |
| xterm.js | Asks its host for flow control: count unparsed bytes, pause the PTY above a mark, resume below | [guide](https://xtermjs.org/docs/guides/flowcontrol/) |
| VS Code | PTYs in their own process, with flow control by acknowledgement (proposed in 2019) | [issue 74620](https://github.com/microsoft/vscode/issues/74620) |
| better-sqlite3 | Queries are fine on the main thread when indexed; slow ones go to a worker | [threads](https://github.com/WiseLibs/better-sqlite3/blob/HEAD/docs/threads.md) |

## Where cmd stands

Already right before: terminals in their own process that outlives the core; snapshots for a client that fell behind (`ConnectionWriter`, tmux's and Mosh's idea); transcripts read, searches and checkpoints in workers; paced background jobs; a pool of WebGL terminals. xterm.js stops drawing off-screen terminals by itself (it still parses their output).

What was wrong: **the interactive path ran through the busiest thread.** A key went renderer → core → PTY host and its echo came back the same way, while the core recorded events, redacted, compressed, ran SQL over gigabytes and answered every window. Any slow step was a frozen terminal. And every chunk of output was passed on as it was read, at whatever rate programs printed.

Built:

- **Flow control and batching in the PTY host** (`terminals/batch.ts`, `flow.ts`). A terminal's output is merged for 4 ms. Short output after quiet, and echoes, still go at once; output that fills a read (about 1 KB) waits up to 4 ms for its rest, so a redraw is one draw. Its PTY is paused at 256 KB the host hasn't parsed, or 8 MB the core hasn't read.
- **A direct terminal path.** A window takes keys, output and snapshots from the PTY host (`preload/host.ts`, `windows/terminal/path.ts`); resizes, creation and closing stay the core's, which gets its own copy of the output. A window that falls behind starts over from a snapshot and holds nobody up; remote devices stay behind the core. Hosts from before `HOST_PROTOCOL` 4 keep running after an update, and until they are restarted their terminals go through the core, as they do when the host can't be reached. e2e `core-stopped` shows typing echo with the core under `SIGSTOP` (it failed before the change); `core-restarted` shows a restart leaving a terminal as it was.
- **The log's slow reads.** A tool call's start is kept in memory (`data/views/tool-calls.ts`), there is an index by pane (`data/indexes.ts`), stats are sized by one seek per type, `data.explain` and `agents.coverage` read in a worker (`data/log-reads.ts`), and a view rebuild cut short starts over.

## Dropped

All measured on 25 December 2026.

- **A writer thread for the log** (a 4.6 GB log): writes took 0.6 % of the core's thread at the log's busiest minute and 2 % at four times that, 10 ms at worst. Reads took five times as much, most of it one lookup per tool result.
- **Less output for hidden terminals:** with 40 terminals a hidden agent costs about 3.5 ms/s of the renderer's main thread, 20 of them 70 ms/s. Taking a snapshot when shown instead would lose scrollback past 5,000 lines, the scroll position and selections.
- **A lower CPU priority for agents:** [`taskpolicy -c utility`](https://keith.github.io/xcode-man-pages/taskpolicy.8.html) is inherited by children and works in the Safehouse sandbox (`nice` and `taskpolicy -b` are refused there). But on a full machine a probe at normal priority got no faster overall (p95 3.6 to 4.8 ms, against 3.1 to 3.4 without), and the agents' work took about 1.8 times as long.

Nothing points to the GPU as the bottleneck: its process uses about 1 % of a core when nothing changes or terminals are hidden, 3 to 7 % with 6 visible agents. GPU time itself wasn't measured (`powermetrics` needs root).

A grid of 20 visible agents costs about the same as before: an apparent difference came from terminals that had stopped following, which draw nothing.

## Open

- While the core's thread waits for a processor or the disk (which of them isn't known; one block of 1.4 s had 14 ms of CPU), everything that still goes through it waits.
- The phone client (`apps/web/src/screen.ts`) resizes xterm itself and may have the same following bug; not tested.
- The log's maintenance runs on the core's thread: retention steps of about 145 ms, up to 253, every 6 hours; forgetting blocks up to 15 s for a big project, 3 s for a big session; scrubbing afterwards has steps up to 139 ms.
- The last few KB of output can be lost if a shell exits while its PTY is paused.
- That the 2 s rhythm came from the hook search is likely, not proven, until this has run for a while.
