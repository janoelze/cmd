// The tools only the Cockpit has (docs/64, The manager): `watch` sets monitors that wake it
// (monitors.ts), `direct` keeps what the person says
// about where the work should go (direction), and `decide` records a decision it made on their
// behalf, citing the direction it applied, and sends the agent its message (asking first, as
// any message to an agent does). All act through the Cockpit's own bench (ToolContext.cockpit):
// any other caller is refused.

import { agentLine } from "./board.ts";
import { agentIn, otherWindow, ref, schema, str, workspaceInput, type ToolContext, type Tool } from "./kit.ts";
import { terminalName } from "./agents.ts";

const only = (b: ToolContext) => {
  if (!b.cockpit) throw new Error("only the Cockpit keeps direction and records decisions");
  return b.cockpit;
};

const directTool: Tool = {
  acts: false,
  calls: ["window.list", "pane.list", "agent.list"],
  for: "cockpit",
  spec: {
    name: "direct",
    explores: false,
    description:
      "Keep the person's direction: goals, priorities, constraints, how they like work done (strategic), or a call on one issue (tactical, with an end). `add` it in their words with its scope; `change` an entry (by id) when they correct or narrow it, with `overrules` naming a decision (dec…) the correction undoes; `end` one that no longer holds (a tactical call whose issue is done). Direction goes into every turn.",
    schema: schema(
      {
        do: { type: "string", enum: ["add", "change", "end"] },
        id: { type: "string", description: "change, end: the entry (dir1, dir2…)." },
        text: { type: "string", description: "The direction in the person's words." },
        scope: { type: "string", enum: ["global", "workspace", "agent"], description: "What it is about: everything, a workspace, or one agent (give its terminal's ref)." },
        workspace: workspaceInput,
        ref: { ...ref, description: "scope agent: the agent's terminal." },
        kind: { type: "string", enum: ["strategic", "tactical"] },
        until: { type: "string", description: "tactical: when it ends: done (you end it when the issue is), agent-exits, or a date and time (ISO 8601)." },
        overrules: { type: "string", description: "change: the decision (dec1…) the person's correction overrules." },
        shepherd: { type: "boolean", description: "The person wants these agents kept going (\"keep Parser going\"): you may then message the agent it is about, or the workspace's agents, without asking, until they exit (a day at most)." },
      },
      ["do"],
    ),
  },
  run: (i, b) => only(b).direct(i, b),
};

const decideTool: Tool = {
  acts: true,
  calls: ["window.list", "pane.list", "agent.list", "agent.send"],
  for: "cockpit",
  spec: {
    name: "decide",
    explores: false,
    description:
      "Act on the person's behalf and show it: record what you decided for an agent (or a workspace), citing the direction entry you applied (`direction`: dir…) and whether you `extrapolated` from it, and send the agent `message` (a brief: what to do, why, how to know it's done). The person sees a decision row. When no direction covers it, don't decide: ask the person.",
    schema: schema(
      {
        text: { type: "string", description: "What you decided, in one line for the person (\"Told Parser to skip the flaky shard\")." },
        ref: { ...ref, description: "The agent's terminal." },
        message: { type: "string", description: "What to send the agent." },
        direction: { type: "string", description: "The direction entry applied (dir1…)." },
        extrapolated: { type: "boolean", description: "The direction only nearly covered it, and the step is small and easy to undo." },
        workspace: workspaceInput,
      },
      ["text"],
    ),
  },
  target: (i, b) => (i.ref ? b.refs.id(i.ref) : null),
  async confirm(i, b) {
    only(b);
    const message = str(i.message)?.trim();
    if (!message) return null;
    if (!i.ref) throw new Error("a message needs the agent's terminal (ref)");
    const w = await otherWindow(b, i.ref, "message");
    const agent = await agentIn(b, w);
    if (!agent) throw new Error(`${String(i.ref)} has no agent: decide messages agents (type is for shells)`);
    const name = await terminalName(b, w, agent);
    return { permission: "type", title: `Send a message to ${name}`, exact: message, agent: { id: agent.id, name, workspaceId: agent.workspaceId, message } };
  },
  async run(i, b) {
    const cockpit = only(b);
    const text = str(i.text)?.trim();
    if (!text) throw new Error("say what you decided (text)");
    const message = str(i.message)?.trim() || null;
    const agent = i.ref ? await agentIn(b, await otherWindow(b, i.ref, "message")) : null;
    if (message) {
      if (!agent) throw new Error(`${String(i.ref)} has no agent`);
      await b.call("agent.send", { agentId: agent.id, text: message, submit: true });
    }
    const out = cockpit.decide({ text, agent, workspace: b.unscoped ? null : b.workspace(), direction: str(i.direction)?.trim() || null, extrapolated: i.extrapolated === true, message });
    return `${out}${message && agent ? ` Sent to ${b.refs.of(agent.paneId!)} (${agentLine(agent)}); it reports back when it is done or needs input.` : ""}`;
  },
};

const watchTool: Tool = {
  acts: false,
  calls: ["window.list", "pane.list", "agent.list"],
  for: "cockpit",
  spec: {
    name: "watch",
    explores: false,
    description:
      "Set a monitor instead of waiting or checking again: it wakes you with its `note` (what to do then) when it fires. One trigger: `after` or `every` minutes (every: at least 5; with `workspace`, only when something happened there), `agent` (its ref or name) reaching `states`, `ends` (a terminal's ref: its command ends), `prints` text in terminal `ref`, new events (`types`, `matching` words, `failed` commands; in `workspace`), or `reports` (what you started reports back). Ends after `times` (default 1; every: until `until`) or at `until` (minutes, default a day). `cancel` by `id`; `list`.",
    schema: schema({
      do: { type: "string", enum: ["create", "cancel", "list"], description: "Default create." },
      note: { type: "string", description: "What to do when it fires, in your words." },
      after: { type: "number", description: "Minutes from now." },
      every: { type: "number", description: "Minutes between fires (at least 5)." },
      agent: { type: "string", description: "The agent: its terminal's ref, or its name." },
      states: { type: "array", items: { type: "string", enum: ["done", "needs_input", "failed", "idle", "working", "exited"] }, description: "Default done, needs_input, failed." },
      ends: { ...ref, description: "A terminal: when its command ends." },
      prints: { type: "string", description: "Text the terminal `ref` prints." },
      ref: { ...ref, description: "prints: the terminal; reports: only what it reports." },
      types: { type: "array", items: { type: "string" }, description: "Event types: command, git.commit, agent.turn, notification…" },
      matching: { type: "string", description: "Words the event must have." },
      failed: { type: "boolean", description: "Only commands that failed." },
      reports: { type: "boolean" },
      until: { type: "number", description: "Minutes from now it ends (default a day)." },
      times: { type: "number" },
      id: { type: "string", description: "cancel: the monitor (m1…)." },
      workspace: workspaceInput,
    }),
  },
  target: (i, b) => (typeof i.ends === "string" ? b.refs.id(i.ends) : null),
  run: (i, b) => only(b).watch(i, b),
};

export const COCKPIT_TOOLS: Tool[] = [directTool, decideTool, watchTool];
