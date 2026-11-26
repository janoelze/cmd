# AI on the person's subscriptions

**Status:** partly built: the Claude plan is an AI provider (`claude-code`, "Built" below); Codex and Gemini, the per-feature table and the Cockpit's use of it are not.

> Decided (2026-11-26, Jan): cmd is a tool for personal use, and driving the person's own signed-in `claude` is acceptable to him; the rule that cmd never touches a credential stays, and the switch stays opt-in. Spike the same day, from a script (Claude Code 2.1.332, Haiku): `claude -p --output-format stream-json --verbose --tools "" --strict-mcp-config --mcp-config <cmd mcp> --allowedTools mcp__cmd__look --setting-sources project --system-prompt … --no-session-persistence`, run in a folder of its own, **ran on the plan** (`init.apiKeySource: "none"`), with only cmd's tools (`mcp__cmd__*`, server `connected`), called `look` and answered, in about 3 s. Without `--setting-sources` the person's own SessionStart hooks ran (three `hook_started` events); with `--setting-sources project` (or `local`) in an empty folder none did, sign-in still worked and the model saw no CLAUDE.md. A `rate_limit_event` comes in the stream (undocumented; its fields to be read in the next spike). The `cmd mcp` it started took the caller from the pane the script ran in: in the core it needs the caller token below.

Date: 2026-11-26. From Jan, while planning the Cockpit (docs/64): "the AI service is not making use of users' AI subscriptions, API tokens often cost more; look into a way to allow cmd to use the users' active subscriptions. Any workarounds are appreciated."

Read first: docs/17 (the AI service: providers, tiers, keys), docs/54 (`cmd mcp`, the tools for every caller), docs/64 (the Cockpit, the first feature that would use this).

## Built (the Claude plan, 2026-11-26)

- **Provider** `claude-code` in protocol `ai.ts` (`AI_CLI_PROVIDERS`, `kind: "cli"` beside the key providers' `kind: "key"`); `AiStatus.plans` says found / signed in (account and plan from `claude auth status`) / switched on / limited (with the reset time) and how much of each limit window the last run used. Settings → AI → Claude Plan (`renderer/src/ai/Plan.tsx`): the CLI, the account, Check Again; then `ai.claudeCode.enabled` ("Use my Claude plan for cmd's AI", off by default), `ai.claudeCode.model` (Sonnet by default: Opus spends the shared limits about five times faster), `ai.plan.purposes` (default `cockpit, magic`, each name covers `name.*`, `*` all) and `ai.plan.fallback` (a key when the plan is limited or signed out; off by default).
- **core `ai/cli/`**: `claude.ts` (spawning, the environment, the stream), `stream.ts` (rate limits, limit texts, history as a prompt), `bridge.ts` (the run-scoped MCP bridge), `sessions.ts` (conversation → CLI session), `plans.ts` (the plan's state and routing for the AiService). Features call `ai.agent` / `ai.backend` / `ai.complete` / `ai.object` as before, with their `purpose`; `ai.ready(purpose)` replaces `status().ready` in the core.
- **Every run**: `claude -p … --model <alias> --system-prompt-file <cmd's prompt> --tools "" --strict-mcp-config --disallowedTools Agent --setting-sources project --permission-prompts none --disable-slash-commands`, in `<state>/ai/claude` (empty but for `.cmd-ai`, which keeps its sessions out of transcript search), without `CLAUDE_CONFIG_DIR`, any `ANTHROPIC_*`, `CLAUDE_*` (the Bedrock/Vertex/Foundry switches among them) or a pane's variables; `init.apiKeySource` other than `"none"` stops the run. One-shot calls use stream-json too (so the check sees `init`), `--no-session-persistence`, and `--json-schema` for objects (checked at the top level, asked again once).
- **Tools**: the run's ToolSpecs go into a `RunBridge` under a fresh token; `--mcp-config` (a 0600 file) starts the core's own `cmd mcp` with `CMD_CALLER_TOKEN` and `CMD_SOCKET`; `tools.list`/`tools.call` with `run` set list exactly that run's tools and call its `exec` (images go back as MCP image content); `--allowedTools mcp__cmd__<each>`. The token dies with the run.
- **History**: `AgentRun.session` (ignored by key providers) maps to a CLI session in `<state>/ai/sessions.json`: `--session-id <uuid>` the first time, `--resume` after with only the newest message; a lost session starts again with the conversation as a transcript. Runs of one session go one at a time.
- **Limits**: a refusing `rate_limit_event`, `api_retry` with `authentication_failed`/`billing_error`, and the "You've hit your … limit · resets …" texts stop the run and mark the plan; a limited plan fails fast until the reset (15 min without one). The `rate_limit_event` seen on 2026-11-26 (2.1.332): `{status: "allowed", resetsAt: 1795677600, rateLimitType: "five_hour", overageStatus: "rejected", overageDisabledReason: "out_of_credits", isUsingOverage: false, unifiedWindows: {five_hour: {utilization: 0.04, resetsAt, status}, seven_day: {utilization: 0.19, resetsAt, status}}}`.
- **Usage**: tokens from the result; `total_cost_usd` is kept as `Usage.estimateUSD` (logged), never as a cost.
- Tests: `packages/core/test/ai-plan.test.ts` with `fake-claude.mjs` (a tool call through the real `cmd mcp`, sessions, a key, a limit, abort, one-shots); `CMD_LIVE_CLAUDE=1` runs a two-tool task on the real `claude` (Haiku, about 4 s).

## The problem

The AI service (`packages/core/src/ai/`, `protocol/src/ai.ts`) knows two providers, Anthropic and OpenAI, each by **API key**, and runs every call through the Vercel AI SDK in the core. Most cmd users already pay for a Claude Pro/Max plan or ChatGPT Plus/Pro and have the agents logged in in their terminals. Paying again per token for cmd's own features (Magic, summaries, names, the journal, the Cockpit) is the reason people leave AI off, and docs/54 retired the Operator partly over that cost.

## What the terms say (checked 2026-11-26)

Two different things, which the terms treat differently:

- **(b) cmd uses the person's subscription credentials itself** (an OAuth token read from the keychain, a "Sign in with Claude" in cmd, the Agent SDK running on the plan's login): **not allowed.** Claude Code's legal page, *Usage policy › Authentication and credential use*: "Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users. Moreover, developers may not collect, store, or intermediate Claude.ai credentials or session tokens." The Agent SDK overview says the same for agents built on it ("Unless previously approved…"). Sources: https://code.claude.com/docs/en/legal-and-compliance.md, https://code.claude.com/docs/en/agent-sdk/overview.md.
- **(a) cmd runs the person's own, unmodified `claude`, which they signed in to themselves:** **not addressed directly.** The same page says the policy doesn't "prevent an end user from signing in to the unmodified Claude Code binary with their own Claude subscription", and Anthropic's support article says `claude -p` "still draws from your subscription limits" when signed in with a plan (https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan). Whether a local app driving that binary counts as "intermediating" isn't stated. It is a grey area.

So the line cmd must hold, if it does (a) at all: **cmd never touches a credential.** It doesn't read the keychain or `~/.claude/.credentials.json`, doesn't pass `--bare` (which forces API-key auth anyway), doesn't use an `apiKeyHelper`, doesn't proxy or resell anything, and runs the binary the person installed, as them, in their own agent home (`agents/homes.ts`). It is opt-in per provider, says plainly that it uses their plan's limits, and is off by default until Anthropic confirms or the person turns it on. **Before shipping it to everyone, ask Anthropic** (the legal page sends such questions to sales). cmd is open source and local, which helps the case, but doesn't decide it.

OpenAI is more permissive for Codex: ChatGPT sign-in is the normal way to use the Codex CLI, and `codex exec`, `codex mcp-server` and `codex app-server` are made for driving it from other programs (the VS Code extension runs on `app-server`). Gemini CLI's Google sign-in (free tier, Code Assist plans) is likewise how the CLI is meant to be used headless (`gemini -p`). Both still get the same rule: their binary, their login, never cmd's copy of a token.

## The ways round it

Best first:

1. **Agent CLIs as providers** (the proposal below): the AI service runs `claude -p`, `codex exec`/`app-server` or `gemini -p` as a backend, with cmd's tools over `cmd mcp`. Uses the plan; the grey area above for Claude.
2. **The plan's API credits.** Anthropic's support article (its 2026-10-07 update) says Max, Ultra and Team plans get monthly API credits, usable through an API key from a linked Console organisation. If that holds for the person, **today's API-key provider already runs on their plan's money**, with no code and no grey area: Settings → AI should say so, with a link. To verify before writing the copy.
3. **No model of cmd's own: use the agent already open** (docs/54). For per-workspace work this is already the answer. For the Cockpit, a variant: its brain is an ordinary interactive `claude` (or `codex`) session in a hidden terminal, briefed by cmd's SessionStart hook and holding cmd's tools, which is exactly how the person uses Claude Code anyway; the Cockpit's chat would type into it and read its transcript (cmd already parses transcripts, `search/sources.ts`). Clumsier than 1 (a TUI in between, approvals through the agent's own prompts) but the least doubt about terms. The fallback if Anthropic says no to 1.
4. **Cheaper keys** where 1–3 don't apply: OpenRouter or a local model (Ollama, LM Studio) as providers in docs/17's table, for the `fast` tier's background calls (names, summaries) that need no frontier model.

## Proposal: agent CLIs as AI providers

A provider in docs/17's sense whose "key" is a logged-in CLI: `claude-code`, `codex`, `gemini-cli` next to `anthropic` and `openai`. Settings → AI lists the CLIs cmd found (`which`, and the homes in `agents/homes.ts`), with their account where the CLI says it (`claude auth status`, `codex login status`), and a switch per CLI: "Use my Claude plan for cmd's AI". The person picks per tier (or per feature, below) which provider serves it.

### Agent runs (the Cockpit, Magic)

The CLI runs the loop; cmd's tools reach it over MCP; cmd shows the steps.

```sh
claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages \
  --session-id <conversation uuid>            # --resume <id> after a restart
  --model <tier's model> \
  --system-prompt-file <cmd's prompt>         # replaces Claude Code's own prompt
  --tools ""                                  # no Bash, Edit, Read…: cmd's tools only
  --strict-mcp-config --mcp-config <{"mcpServers":{"cmd":{"command":"<CMD_CLI>","args":["mcp"],"env":{…caller token…}}}}> \
  --allowedTools "mcp__cmd__*" --disallowedTools Agent \
  --setting-sources project                   # in cmd's own empty folder: none of the person's hooks or CLAUDE.md
  --permission-prompts none                   # cmd's tools ask in cmd themselves (approvals.ts)
```

- **cwd** is a folder cmd owns (`<state dir>/ai/claude`), never a project: `-p` runs a folder's `.claude/settings.json` hooks and `.mcp.json` servers even untrusted. With `--setting-sources project` in that empty folder, the person's hooks and CLAUDE.md stay out and sign-in still works (the spike above); `--bare` is never used, since it turns plan sign-in off.
- **The caller.** `cmd mcp` today proves a pane's agent by `CMD_PANE_TOKEN` (docs/54, `tools/runner.ts`). A CLI backend gets a caller token of its own (`CMD_CALLER_TOKEN`, minted per run) that `tools.call` maps to the feature's caller (the Cockpit, a Magic build), so approvals, `TOOL_ACCESS`, acting marks and records are the same as with the API.
- **Steps.** cmd learns every tool call where it runs (`tools.call`), so the chat's step cards don't depend on parsing the CLI's output; stream-json gives the text deltas, the turn boundaries and usage.
- **History** is the CLI's session (it compacts by itself); cmd keeps only the items it shows and the session id. A conversation can't move between providers mid-way; switching starts a new one with a summary.
- **Codex:** `codex app-server` (JSON-RPC over stdio, long-lived threads, what IDEs use; experimental) or `codex exec --json` with `resume`; `-c mcp_servers.cmd…` for the tools, `--sandbox read-only` and no shell tool. **Gemini:** `gemini -p --output-format stream-json`, MCP through its settings file in cmd's folder.

### Which subscription

The one the CLI is signed in to **in the home it runs with**; cmd decides the home, the CLI does the rest.

- **The default home only.** Claude keeps its sign-in in its config folder: `~/.claude` unless `CLAUDE_CONFIG_DIR` points elsewhere. cmd always runs it with `~/.claude` (it sets nothing, and removes a `CLAUDE_CONFIG_DIR` the core may have inherited), so it uses the account the person signed in to with a plain `claude login`. Settings → AI shows that account (`claude auth status`). Several profiles (a home per account, picked per folder, as Jan's shell does) are a quirk of one setup, not something to build for (decided 2026-11-26): no profile picker.
- **A key in the environment wins over the plan.** With `ANTHROPIC_API_KEY` set, Claude bills the key instead (Jan's wrapper blanks it for this reason: `ANTHROPIC_API_KEY= …`). cmd starts the CLI without it (and without `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL` and the Bedrock/Vertex switches), and checks every run's `init.apiKeySource`: anything but `"none"` stops the run with a message rather than quietly billing a key.
- **Codex and Gemini the same way**, each in its default home with its own sign-in, keys removed and checked:
  - **Codex**: `~/.codex` (`CODEX_HOME` removed), its ChatGPT sign-in (`codex login status`); without `OPENAI_API_KEY` and `CODEX_API_KEY`. A run that reports API-key auth instead of ChatGPT stops with a message.
  - **Gemini**: `~/.gemini` (`GEMINI_CLI_HOME` removed), its Google sign-in; without `GEMINI_API_KEY`, `GOOGLE_API_KEY` and the Vertex switches (`GOOGLE_GENAI_USE_VERTEXAI`, `GOOGLE_CLOUD_PROJECT`). Checked the same way once the spike shows where its stream says how it signed in.
  - No profile picker for either.

### One-shot calls (names, summaries, the journal, notifications)

`claude -p --output-format json --tools "" --model <fast model> --no-session-persistence` with the prompt on stdin, the JSON answer parsed against the schema (a retry on a bad parse). A process per call costs 1–2 s of start-up; acceptable for background work, batched where the feature allows (the journal writes a day at once).

### Limits are shared, so features ask

A plan's limits are the same ones the person's own agents use: cmd's journal hitting "You've hit your session limit" in the middle of their working day would be far worse than paying for tokens. So:

- **Per feature, not only per tier**: Settings → AI says for each feature (Cockpit, Magic, Summaries, Names, Journal, Notifications) which provider serves it. Defaults when a plan is switched on: the Cockpit and Magic on the plan (they're what the person is looking at); background features stay on a key, or off without one.
- **Limits surface**: `system/api_retry` with `rate_limit`/`billing_error` and the "session limit"/"weekly limit" messages become the provider's state ("Claude plan: limit reached, resets 18:00"), shown in the Cockpit's header and Settings; a feature with a key falls back to it, if the person allowed that.
- **Cost becomes tokens**: `total_cost_usd` from the CLI is an estimate with no bill behind it on a plan; the Cockpit's budget (docs/64) counts tokens and wake-ups instead of dollars on a plan.

### Where it goes

- protocol `ai.ts`: `AI_PROVIDERS` gains CLI providers with `kind: "key" | "cli"`; status says found / signed in / switched on / limited.
- core `ai/cli/`: `claude.ts`, `codex.ts`, `gemini.ts` (spawning, stream parsing, one-shot calls), behind the `Backend` and `runAgent` shapes `backends.ts` has, so features don't know which provider they got.
- `tools/runner.ts`: caller tokens for in-core features, not only panes.
- Settings → AI: the CLIs found, the account each is signed in to, the switch and its wording (copywriting skill), the per-feature table.

## Plan

1. **Spike (a day)**: the `claude -p` command above, driven from a script against a dev core: the Cockpit's prompt, cmd's tools over `cmd mcp` with a caller token, a three-step task, streaming, resume after a kill, what loads from `~/.claude` with and without `--setting-sources`/`--safe-mode`, a limit error by hand. The same for `codex app-server`. Decide 1 or 3.
2. **Ask Anthropic** about (a), with the spike's design (unmodified binary, the person's own login, no credential access, opt-in, no resale). In parallel, check the API-credits route (2) and add its copy to Settings → AI.
3. **The providers** in the AI service, agent runs first (the Cockpit's phase 2 can start on them), one-shot calls after; per-feature routing; limits as state.

## Open questions

- Anthropic's answer on (a); until then, Claude's CLI provider is behind a switch that says what it does.
- Whether the person's `~/.claude` (CLAUDE.md, hooks, skills) can be kept out without `--bare`, which would also turn off plan sign-in.
- Whether Codex's `app-server` is stable enough, or `exec --json` with `resume` is the safer first.
