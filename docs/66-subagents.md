# Subagents: Claude Code's workers in the tree

**Status:** partly built (2026-11-26), branch `subagents`: phase 0 (a worker's failure is its own) and phase 1 (identity and tree, `packages/core/src/agents/workers.ts`) are built; phases 2 to 4 are the plan.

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
- **State** (phase 2 onwards): each worker gets its own reducer over the events that carry its `agent_id`, so its row says what it does now, and its turns are its own.
- **Lifecycle** (phase 3): a worker ends when it says so (SubagentStop), when its task notification arrives, or when its host's Stop no longer lists it in `background_tasks`. A finished worker stays until it is seen or a TTL passes, and survives a core restart while its host runs.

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

### Phase 2: a reducer per worker

The tracker gives each worker an `ActivityReducer` of its own and feeds it the host's events whose `ev.subagent` is the worker (`#applyReduction` in `tracker.ts`, where `ev.subagent` is matched to `workers.find` today; the host's reducer already skips them). Its `detail` is the current tool's label, its turn opens at SubagentStart with the Agent call's prompt and closes at SubagentStop or failure, its asks put it in needs_input (beside the host). Turn files go through the same `saveTurn` under the worker's id.

### Phase 3: lifecycle

- Parse `<task-notification>` prompts (normalize: task id, tool use id, status, summary, result) and end the worker they name: done or failed, `lastMessage` the result. "Was resumed" sets it working.
- Reconcile on the host's Stop: a worker not in `background_tasks` (and not just started) is over.
- Keep finished workers until seen (`seenAt`) or a TTL, not until the host's turn ends; failed ones too (today a failed worker stays until its host exits).
- Restore finished workers of a running host, and read their meta and transcript again.

### Phase 4: UI

- A worker's row: its name, state, detail, and its branch badge at any depth (`components/SidebarRows.tsx` shows the worktree only at depth 0).
- The host's row while workers run: "Done · 3 workers running", not "Done just now".
- A worker detail view: prompt, model, transcript, result.
- `cmd agents` lists workers with their names and parents.
