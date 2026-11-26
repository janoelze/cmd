# Subagents: Claude Code's workers in the tree

**Status:** built (2026-11-26), branch `subagents-ui`: phases 0 to 3 (a worker's failure is its own; identity and tree; a reducer per worker; the lifecycle) in the core (`packages/core/src/agents/workers.ts`), phase 4 (rows, attention, Show Worker, `cmd ls`) in the app and CLI.

Claude Code runs subagents ("workers" here) inside its own process: the Agent tool starts one, in the foreground or, now by default, in the background. cmd showed them as virtual children named after their type ("general-purpose"), with no detail, a flat tree, and a lifecycle that dropped them before anyone saw a result. This doc says what Claude sends, what cmd makes of it, and the order the work is done in. Tree and turns in general: [18](18-agent-activity.md); hooks: [05](05-agent-integration.md); the host API: [08](08-host-agents.md).

## 1. What Claude sends

Read from a release event log (about 140 000 worker tool events, 1 464 starts) on Claude Code 2.1.29x.

- **SubagentStart**: `session_id`, `transcript_path` (the host session's), `cwd`, `prompt_id`, `agent_id`, `agent_type`. No description, no parent.
- **Inside a worker**, every hook carries `agent_id` and `agent_type`: PreToolUse and PostToolUse, PermissionRequest, StopFailure, SubagentStop.
- **The Agent call** (the host's PreToolUse, no `agent_id`): `tool_use_id`, `tool_input` `{description, prompt, subagent_type?, model?, run_in_background?, isolation?}`. Its SubagentStart follows at once: the two come in pairs. Its PostToolUse comes back at once with `{}` for a background worker.
- **Nested launches**: a worker's own Agent call is a PreToolUse with `agent_id` = the launcher. The grandchild's hooks don't name its parent.
- **The meta file**, written the same instant as SubagentStart (it may not be there yet):
  `<transcript_path minus .jsonl>/subagents/agent-<agent_id>.meta.json`
  `{agentType, isBuiltIn, description, toolUseId, spawnDepth, requestShape: "background"|…, requestNonInteractive, model, pickedEffortModel, finished?, parentAgentId? (depth ≥ 2), isFork?}`.
  The worker's transcript is beside it (`agent-<id>.jsonl`); SubagentStop also names it (`agent_transcript_path`).
- **Resume**: the same `agent_id` gets SubagentStart again on every resume (up to 24 times seen). `SendMessage {to: <agent_id>, summary, message}` messages a worker.
- **The end**: SubagentStop is not always sent (an API failure, a kill). What always comes is a host UserPromptSubmit whose prompt is a `<task-notification>` with `<task-id>` (the agent id), `<tool-use-id>`, `<output-file>`, `<status>` (completed, failed, killed), `<summary>Agent "DESC" finished|failed: …</summary>` and `<result>`; and, without a status, `Agent "DESC" was resumed by the user`. Shell background tasks send them too (ids like `b…`): only an id cmd knows as a worker is one.
- **Host Stop** carries `background_tasks: [{id, type: "subagent"|"shell"|"monitor", status, description, agent_type}]`.
- **Claude's own helpers** (next-prompt suggestions, recaps) fire SubagentStop, some PreToolUse and StopFailure with an `agent_id` but an empty `agent_type` and no start. They are turn notes, never workers.

## 2. The model

- **A worker is an `Agent`** with `paneId: null`, `kind: "claude"`, `spawn.source: "claude-subagent"`, `native.claudeAgentId` = its `agent_id` and `native.transcriptPath` = its own `agent-<id>.jsonl`.
- **Identity**: `name` = the Agent call's description, `nameBy: "spawn"` (cmd's AI naming and worktree names leave it alone; the person's rename wins). `spawn` keeps `prompt`, `agentType`, `model`, `background`, `toolUseId` (all optional fields: no `PROTOCOL` bump). `Agent.model` = the meta file's `pickedEffortModel`.
- **Tree**: its parent is the worker that launched it (the launching PreToolUse's `agent_id`, else `meta.parentAgentId`), else the host; `rootId` is always the host. Removing a worker removes its workers; the host's exit removes the whole tree.
- **State**: each worker has its own reducer over the events that carry its `agent_id`, so its row says what it does now, and its turns are its own.
  - working: `detail` = the current tool's label, null between tools.
  - needs_input: its own PermissionRequest, `detail` = the question; its host goes needs_input too (only the host notifies). The call's end, its next event, or its end puts it back to working.
  - done: `lastMessage` = its result (SubagentStop's last message, or the notification's `<result>`).
  - failed: `detail` = the error's first line, `lastMessage` all of it.
  - exited, `detail` "Stopped": killed (the notification's status).
- **Lifecycle**: a worker ends with its SubagentStop or its task notification, whichever comes first; the notification is the word that counts. A finished worker stays until it was seen and its host was prompted again, or 30 minutes passed, and survives a core restart while its host runs.

## 3. Phases

### Phase 0: a worker's failure is the worker's (built)

`reduce.ts` took a worker's StopFailure (a 529 mid-run) as the host's: the host turned failed and its turn closed while it went on working. Now an event with `ev.subagent` of kind `fail` leaves the host's turn and state alone and reports `change.subagent = {op: "fail", id, text}`; the tracker marks that worker failed, its error as detail. A worker's question (PermissionRequest) still puts the host in needs_input, since it shows in the host's terminal; if the worker that asked fails, the host goes back to working. Helpers' failures (no type) change nothing.

### Phase 1: identity and tree (built)

`workers.ts` (`Workers`, the tracker lends it its agents through `WorkerOps`):

- Every live Agent call is remembered (`tool_use_id` → description, prompt, type, model, background, launcher); `normalize.ts` puts it on the event as `ActivityTool.launch`.
- At SubagentStart for an unknown id, the latest unclaimed Agent call of that host (within 30 s) launched it: the name and parent are right at once. The meta file is read off the core's thread, tried at 0, 150, 400, 800 and 1 500 ms; its `toolUseId` corrects a wrong pairing, its `parentAgentId` re-links the worker (and its own) under the right parent, its `description` and model win.
- A SubagentStart for a known id is a resume: the same child works again.
- An event from a worker cmd never saw start (the core restarted mid-run) makes it, from its meta file. Replayed events make nothing; `ev.subagentType` tells a worker from a helper, also for a SubagentStop that arrives without a start.
- `restore.ts` keeps a nested worker while its root's process runs.

### Phase 2: a reducer per worker (built)

`#applyReduction` in `tracker.ts` hands each event whose `ev.subagent` is a known worker to `Workers.reduce`, which feeds the worker's own `ActivityReducer` (the tracker's `#reducerFor`, so a restarted core resumes it from its last saved turn and replays only later events) a copy without the subagent fields: SubagentStart becomes a prompt (the Agent call's), SubagentStop a stop, its StopFailure a fail. A start while its turn is open adds nothing; a start after it ended (a resume) opens the next turn. A stop or failure after it ended (a notification came first) is ignored. Turns are saved under the worker's id, so the Activity views and `agent.turns` work for workers. The host's reducer keeps skipping the worker's calls. Replayed events reach only workers that exist (restored ones), past their saved turn.

### Phase 3: lifecycle (built)

- `normalize.ts` reads a host prompt that starts with `<task-notification>` (`taskNotification`) into `ActivityEvent.notify` `{id, status, toolUseId, summary, result}` when its task id looks like a worker's (`a` and 16 hex digits) or its summary starts `Agent "`; shell and monitor tasks stay plain prompts. It stays kind `prompt`, auto: Claude answers it in a turn of its own. `Workers.notify` ends the worker it names (completed → done, failed → failed, killed → exited "Stopped", resumed → working with a new turn), closing its turn when open.
- A host Stop's running `background_tasks` of type subagent (`ActivityEvent.workers`) makes the workers cmd doesn't know (named from the description) and names unnamed ones. That a worker is missing from the list doesn't end it: the notification does.
- `Workers.sweep` (every tick, and at each prompt the person types): a finished worker goes once seen since it finished and its host was prompted since, or after `subagentDoneTtlMs` (30 min); at every depth; its running workers move up to its parent first.
- `restore.ts` keeps a worker whose root's pane came back while it runs, or finished within the TTL (`workerOutlives`).

### Phase 4: UI (built)

- **Rows** (Navigator, Agent Activity; `lib/model.ts` `fieldsOf`/`workerStatus`): a worker's name, its type as a dim kind ("Explore"; not the default "general-purpose"), what it does or asks, "Done 2m ago", "Failed: <error>" (red, quiet), "Stopped"; a finished one's answer as the row's tooltip; its branch badge at any depth where it isn't its parent's.
- **Tree** (Navigator, Agent Activity; the kit's `ListRow` `rails`, `treeRails`/`childRails` in `packages/ui/src/list.tsx`): workers hang off rails drawn from the rows like a simple git graph, one lane per level instead of an indent: each agent's light is its node, a rail runs from it to its last child, each child joins with a rounded elbow; a rail on the way to a working worker takes the working tint (`--rail-live`), the rest stay quiet (`--rail`). The host's node folds its workers (a caret under the pointer, no twisty column); folded, the row's end counts the workers still running, at every depth. Search results are flat, without rails.
- **Attention**: a worker's end is its host's news, not the person's: a finished or failed worker is never "unseen" and never notifies. A host done or idle while a worker of it (any depth) runs isn't done either: `bucketOf(agent, agents)` and `workersRunning` in protocol `attention.ts` (Dock badge, sorting, the workspace switcher), the notification center's Done waits for the turn that reads the results, and the row says "Done · 2 of 3 workers running" with a working light. Selecting the host, or opening a worker's sheet, marks its finished workers seen.
- **Show Worker…** (row menu, an info button on hover; `shell/WorkerSheet.tsx`): type, model, where it works, who started it, its prompt, its result or error, and the end of its own transcript (`transcript.tail`, `search/tail.ts`), read again while it runs. The row's click still goes to the host's terminal, where you talk to it.
- **No stopping from cmd**: a worker runs inside its host, so cmd offers no Remove for one and `agent.kill` (`cmd kill`) refuses it.
- **`cmd ls`** lists workers by name and type, nested, with their detail; the tools' `look` lists them under their host's terminal.
- **e2e**: `e2e/fake-workers.mjs` plays a host with three workers through the instance's own hook script, in steps; the smoke test's `workers` scenario drives it (also handy by hand in a dev terminal).
