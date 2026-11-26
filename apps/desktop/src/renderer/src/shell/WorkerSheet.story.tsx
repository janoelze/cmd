// A Claude worker's details (WorkerSheet.tsx) with stand-in workers: one working
// in its own worktree, one done with its answer, one failed, one stopped, one
// whose transcript is still loading; the sheet as the app shows it; every size.

import { Dialog } from "@cmd/ui";
import { AllSizes, RefWindow, type SizeName } from "../reference/RefWindow.tsx";
import { ICON, WorkerView, type WorkerInfo } from "./WorkerSheet.tsx";

const PROMPT =
  "Find every caller of the agent tracker outside packages/core/src/agents, and say for each whether it reads a worker's state or only its host's.\n\nDon't change any code. Report file paths and line numbers.";

const BASE: WorkerInfo = {
  name: "Find the tracker's callers",
  type: "Explore",
  model: "claude-sonnet-5",
  light: "working",
  status: "Grep “tracker” in packages",
  place: { text: "subagents-ui", hue: 210, tip: "cmd · worktree on subagents-ui · ~/src/cmd-subagents-ui" },
  host: "Subagents in cmd",
  started: "4m ago",
  prompt: PROMPT,
  running: true,
  entries: [
    { role: "assistant", text: "I'll start with the renderer, then the CLI." },
    { role: "tool", text: "Read: apps/desktop/src/renderer/src/lib/model.ts" },
    { role: "tool", text: "Grep: tracker in packages" },
  ],
};

const DONE: WorkerInfo = {
  ...BASE,
  light: "done",
  status: "Done 2m ago",
  running: false,
  result: "Three callers read a worker's state:\n\n- `lib/model.ts` (`fieldsOf`)\n- `windows/agents/AgentActivity.tsx`\n- `cli/src/tree.ts`\n\nThe rest only read the host's.",
  entries: [...BASE.entries!, { role: "assistant", text: "Three callers read a worker's state; the rest only read the host's." }],
};

const FAILED: WorkerInfo = {
  ...BASE,
  name: "Run the e2e suite",
  type: "general-purpose",
  light: "off",
  status: "Failed: API Error: 529 Overloaded",
  tone: "danger",
  place: null,
  folder: "/Users/someone/src/cmd",
  running: false,
  error: 'API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}',
  entries: [{ role: "tool", text: "Bash: pnpm e2e" }],
};

const STOPPED: WorkerInfo = { ...BASE, light: "off", status: "Stopped", stopped: true, running: false };

function W({ size = "regular", info = BASE }: { size?: SizeName; info?: WorkerInfo }) {
  return (
    <RefWindow icon={ICON} name={info.name} size={size}>
      <WorkerView info={info} />
    </RefWindow>
  );
}

/** Working in its own worktree: its latest steps, the last one running. */
export const Working = () => <W />;
/** Done: its answer, rendered. */
export const Done = () => <W info={DONE} />;
/** Failed: its error, whole. */
export const Failed = () => <W info={FAILED} />;
/** Stopped (killed). */
export const Stopped = () => <W info={STOPPED} />;
/** Just opened: the transcript still loading. */
export const Loading = () => <W info={{ ...BASE, entries: null }} />;
/** Started a moment ago: no steps yet. */
export const NoSteps = () => <W info={{ ...BASE, entries: [], status: "Working…" }} />;
/** Finished and gone from the list while the sheet was open. */
export const Gone = () => <W info={{ ...DONE, gone: true }} />;
/** As the app shows it: a sheet over the board. */
export const Sheet = () => (
  <Dialog open onClose={() => {}} window={{ icon: ICON, name: DONE.name }} width={640} height={600} position="center" padded={false} scrim={false}>
    <WorkerView info={DONE} />
  </Dialog>
);
export const Sizes = () => <AllSizes render={(s) => <W size={s} info={DONE} />} />;
