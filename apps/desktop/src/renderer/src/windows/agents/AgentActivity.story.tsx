// The Agent Activity window with
// stand-in agents: one waiting, two working (one with workers: running, in
// their own worktree, failed), some finished; every
// workspace; none; every size.

import { AllSizes, RefWindow, type SizeName } from "../../reference/RefWindow.tsx";
import { AgentActivityView, type ActivityLine } from "./AgentActivity.tsx";

const noop = () => {};
const line = (key: string, name: string, light: ActivityLine["light"], status: string | undefined, place: string, time: string, depth = 0, needs = false): ActivityLine => ({ key, depth, icon: "sparkle", light, name, status, place, time, needs, onClick: noop });

const LINES = [
  line("a", "Claude · window design", "needs", "Wants to run pnpm e2e", "cmd-migrate-widgets", "2m", 0, true),
  line("b", "Claude · session names", "working", "Done · 2 of 3 workers running", "cmd-session-names", "now"),
  { ...line("c", "Find the tracker's callers", "working", "Grep “tracker” in packages", "", "now", 1), kind: "Explore", onInfo: noop },
  { ...line("c2", "Build the worker sheet", "working", "Working…", "subagents-ui", "1m", 1), onInfo: noop },
  { ...line("c3", "Run the e2e suite", "off", "Failed: API Error: 529 Overloaded", "", "3m", 1), failed: true, onInfo: noop },
  line("d", "Codex · sqlite viewer", "working", "Running the tests", "cmd-sqlite", "4m"),
  line("e", "Claude · release notes", "done", "Done: wrote the 0.23 notes", "cmd", "1h"),
  line("f", "Claude · triage crashes", undefined, undefined, "cmd", "3h"),
];

function W({ size = "regular", lines = LINES, scope = "workspace" }: { size?: SizeName; lines?: ActivityLine[]; scope?: "all" | "workspace" }) {
  return (
    <RefWindow icon="users" name="Agent Activity" size={size}>
      <AgentActivityView lines={lines} scope={scope} onNew={noop} />
    </RefWindow>
  );
}

export const Default = () => <W />;
export const AllWorkspaces = () => <W scope="all" lines={LINES.map((l) => ({ ...l, place: `Work · ${l.place}` }))} />;
export const Empty = () => <W lines={[]} />;
export const Sizes = () => <AllSizes render={(s) => <W size={s} />} />;
