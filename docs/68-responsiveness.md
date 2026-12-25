# Responsive under load

**Status:** partly built: the repeated log search, false host losses and stall names are fixed; so are the log's slow reads; the direct terminal path and flow control are proposals.

Terminals froze and the core became unreachable while agents worked. This says why, what other terminals do, and what to change, in order.

## What happened

The author's core log, 17 to 25 December 2026: 161,548 blocks of the core's thread over 100 ms, 48,000 of them over 1 s.

- **A 2 s rhythm.** 88 % of blocks began exactly 2.0 s after the one before. For an agent without hook events, `AgentTracker.tick()` searched every hook event since the agent started, each time (`ActivityView.claim`): 95 ms for 7 days, 310 ms for 25, per agent, on a 4.6 GB log. Likely the main cause, not proven: the agents of that week are gone. *Fixed: a search that found nothing isn't repeated until the pane gets an event.*
- **A living PTY host given up.** Its requests time out after 10 s and three in a row meant "lost". A round of screen saves is one request per terminal, and timers run before sockets are read, so one long block of the core expired them all with the answers waiting. The core then cut every client and restored every terminal, six times in two days, and stopped trying after five for good. *Fixed: a late timer waits again, the socket is read before a request expires, a round counts once, a host that is still talking isn't lost, and the limit is five in ten minutes.*
- **Blocks nobody named.** 99 % said "(idle: timers, I/O callbacks)". *Fixed: timers and output are named (`marked`), short runs of one activity add up, and each `[lag]` line has the thread's CPU time (`cpuMs`). Near the block's length: our code. Near zero: waiting on a disk or lock, or a starved or sleeping Mac.* The blocks of 10 to 30 s are unexplained until this has run for a while.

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

Right already: terminals in their own process that outlives the core; snapshots for a client that fell behind (`ConnectionWriter`, tmux's and Mosh's idea); transcripts read, searches and checkpoints in workers; paced background jobs; a pool of WebGL terminals. xterm.js stops drawing off-screen terminals by itself (it still parses their output).

Wrong: **the interactive path runs through the busiest thread.** A key goes renderer → core → PTY host and its echo comes back the same way. In between, the core records events, redacts, compresses, runs SQL over gigabytes and answers every window. Any slow step there is a frozen terminal. Pacing and indexes make that rarer; only leaving the path makes it impossible.

Second: every chunk of output is encoded and parsed twice as JSON on the way, and parsed by two terminals (the host's and each window's), at whatever rate programs print.

## Proposal, in order

1. **Flow control and batching in the PTY host.** Merge a terminal's output for a few ms before sending. Pause the PTY (node-pty `pause()`) when a terminal's unparsed or unsent output passes a high mark, resume below a low one. Attended terminals first. It bounds the work a flood makes for every process after it.
2. **A direct terminal path.** The renderer connects to the PTY host for output, keys, resizes and snapshots; the core keeps the control side (which panes exist, who may see them) and gets its own copy of the output, which may lag. The host then serves several clients instead of one owner: `HOST_PROTOCOL` goes up, and remote devices stay behind the core's policy. Test: block the core for 5 s, and typing still echoes within a frame.
3. **The log's slow reads, not its writer.** A writer thread was measured and dropped (25 December 2026, a 4.6 GB log): writes took 0.6 % of the core's thread at the log's busiest minute and 2 % at four times that, 10 ms at worst. Reads took five times as much, most of it one lookup per tool result. *Built: that lookup in memory (`data/views/tool-calls.ts`), an index by pane (`data/indexes.ts`), stats sized by one seek per type, `data.explain` and `agents.coverage` in a worker (`data/log-reads.ts`).*
4. **Output nobody sees at a lower rate.** Terminals not on screen need no live bytes in the renderer: stop sending them, take a snapshot when shown. Saves the renderer the parsing for every hidden agent. Costs a snapshot on a workspace switch (docs/43, open question 6).
5. **Priority.** Builds and tests agents start compete with cmd for the performance cores. macOS can start a program under a lower class ([`taskpolicy -c utility`](https://keith.github.io/xcode-man-pages/taskpolicy.8.html)). As a setting, off by default, since it can slow the agents' work; whether children inherit it has to be measured first.

1 and 2 fix what the person feels. The GPU was not measured: before changing anything there, record the GPU process under load with `e2e/latency.mjs`.
