// The Cockpit's window (docs/64) with stand-in conversations and workspaces: a busy morning
// (a standup, the person's direction, decisions made on it and one extrapolated, a monitor
// firing, steps in workspaces, an approval), files going with messages, the first run, no AI
// set up, agent integration off, the Direction sheet, monitors waiting on the wake-up budget, and the window narrow, where the workspaces take the
// conversation's place behind a button. Items are the core's (protocol CockpitItem).

import { Window, WindowBody, WindowFrame } from "@cmd/ui";
import { useState, type ReactNode } from "react";
import { Cockpit, type CockpitProps } from "./Cockpit.tsx";
import type { CockpitItem, CockpitMonitors, DirectionEntry } from "@cmd/protocol";
import { monitorsHeld, monitorsOf, type Attachment, type CockpitMonitor, type StatusWorkspace } from "./model.ts";
import { DirectionSheet } from "./DirectionSheet.tsx";

const NOW = Date.now();
const MIN = 60_000;
const ago = (min: number) => NOW - min * MIN;

/** The window at a size (main/cockpit.ts opens it 920 × 620, at least 360 × 320). */
function Frame({ width = 920, height = 620, children }: { width?: number; height?: number; children: ReactNode }) {
  return (
    <Window selected style={{ width, height, position: "relative", flex: "none" }}>
      <WindowBody style={{ display: "flex", flexDirection: "column", height: "100%" }}>{children}</WindowBody>
      <WindowFrame />
    </Window>
  );
}

/** A stand-in picture: an error screen. */
const SHOT = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#2b3a55"/><rect x="5" y="8" width="30" height="4" fill="#e06c75"/><rect x="5" y="16" width="22" height="3" fill="#abb2bf"/><rect x="5" y="23" width="26" height="3" fill="#abb2bf"/></svg>')}`;
const thumb = () => SHOT;

const WORKSPACES: StatusWorkspace[] = [
  {
    id: "w1",
    name: "cmd-tours",
    icon: "film-strip",
    branch: "tours",
    attention: "needs",
    at: ago(2),
    quiet: null,
    lines: [
      { key: "a1", name: "Parser", state: "needs you", detail: "Skip e2e shard 2 or fix it?", icon: "robot", light: "needs", tone: "needs", target: { workspaceId: "w1", windowId: "p1" } },
      { key: "a2", name: "Docs", state: "done 4 min", icon: "robot", light: "done", target: { workspaceId: "w1", windowId: "p2" }, mark: "directed by the Cockpit · 11 min" },
      { key: "r1", name: "pnpm dev", state: "running · 1 h", icon: "terminal-window", target: { workspaceId: "w1", windowId: "p3" } },
    ],
  },
  {
    id: "w2",
    name: "cmd-cockpit",
    icon: "gauge",
    branch: "cockpit",
    attention: "unseen",
    at: ago(6),
    quiet: null,
    lines: [
      { key: "a3", name: "Window", state: "working · 12 min", detail: "Running the tests", icon: "robot", light: "working", target: { workspaceId: "w2", windowId: "p4" } },
      { key: "a4", name: "Status column", state: "working · 3 min", icon: "robot", light: "working", target: { workspaceId: "w2", windowId: "p5" } },
    ],
  },
  { id: "w3", name: "cmd", icon: "terminal-window", branch: null, attention: null, at: ago(64), quiet: "2 terminals", lines: [] },
  { id: "w4", name: "Home", icon: "house", branch: null, attention: null, at: ago(60 * 26), quiet: "1 terminal · 1 window", lines: [] },
];

const MONITORS: CockpitMonitor[] = [
  { id: "m1", text: "Parser done → review", next: null },
  { id: "m2", text: "Tests in cmd-cockpit, every 15 min", next: NOW + 9 * MIN },
  { id: "m3", text: "CI on cockpit", next: NOW },
];

let n = 0;
const id = () => `i${n++}`;
type Tool = Extract<CockpitItem, { kind: "tool" }>;
const tool = (o: Partial<Tool> & Pick<Tool, "tool" | "why">): Tool => ({ kind: "tool", id: id(), at: ago(10), acts: false, workspaceId: "w1", workspace: "cmd-tours", target: null, state: "done", input: {}, ...o });
const entry = (id: string, text: string, o: Partial<DirectionEntry> = {}): DirectionEntry => ({ id, text, scope: "global", workspaceId: null, agentId: null, about: null, kind: "tactical", until: "done", at: ago(38), updatedAt: ago(38), endedAt: null, ...o });
const FLAKY = entry("dir1", "flaky e2e tests get skipped and logged until CI is fixed");
const DOCS = entry("dir2", "Docs can merge when tests pass", { scope: "workspace", workspaceId: "w1", about: "cmd-tours" });
const DIRECTION: DirectionEntry[] = [FLAKY, DOCS, entry("dir3", "the tours release is what matters this week", { kind: "strategic", until: null })];
const decision = (text: string, agent: string, o: Partial<Extract<CockpitItem, { kind: "decision" }>> = {}): CockpitItem => ({ kind: "decision", id: id(), at: ago(37), ref: `dec${n}`, text, agent, agentId: null, workspaceId: "w1", workspace: "cmd-tours", direction: { id: FLAKY.id, text: "skip flaky tests for now" }, extrapolated: false, ...o });
/** Window names the steps point at. */
const NAMES: Record<string, string> = { p1: "Parser", p2: "Docs", t1: "pnpm test" };

const MORNING: CockpitItem[] = [
  {
    kind: "text",
    id: id(),
    at: ago(40),
    text: "**Standup, 14:05**\n\n- **cmd-tours**: Parser is stuck on the flaky e2e shard 2 (third retry). Docs is done and waits for review.\n- **cmd-cockpit**: Window and Status column are working; nothing in their way.\n\n**Decision for you:** Parser, skip shard 2 or fix it? I'd skip it and note it in the PR.",
  },
  { kind: "user", id: id(), at: ago(38), text: "skip flaky tests for now, fixing CI is next week. Docs can merge if tests pass." },
  { kind: "direction", id: id(), at: ago(38), change: "added", entry: FLAKY },
  { kind: "direction", id: id(), at: ago(38), change: "added", entry: DOCS },
  decision("Told Parser: skip shard 2, note it in the PR", "Parser"),
  tool({ tool: "watch", why: "Watching Docs' tests", target: "p2", ms: 40 }),
  { kind: "monitor-fire", id: id(), at: ago(12), monitorId: "m1", text: "Parser is done → checking" },
  tool({ tool: "read", why: "Reading what Parser changed", target: "p1", ms: 300 }),
  decision("Told Docs to skip flaky.test.ts too", "Docs", { at: ago(11), extrapolated: true }),
  { kind: "event", id: id(), at: ago(5), text: "Tests failed in cmd-cockpit: 2 of 312", workspaceId: "w2" },
  tool({ tool: "run", why: "Running the tests again", acts: true, workspaceId: "w2", workspace: "cmd-cockpit", target: "t1", state: "running" }),
  tool({ tool: "run", why: "Pushing Docs' branch", acts: true, target: "p2", state: "waiting", ask: "Push Docs' branch", exact: "git push origin docs-tours", offer: "pushes from cmd-tours" }),
];

const base: CockpitProps = { name: "Tours release", cost: "48.2k tokens", windowName: (id) => NAMES[id] ?? null, workspaceName: (id) => WORKSPACES.find((w) => w.id === id)?.name ?? null, items: MORNING, workspaces: WORKSPACES, monitors: MONITORS, now: NOW, canSend: true, attachments: [], thumb, onShow: () => {}, onCancelMonitor: () => {}, onMenu: () => {} };

/** Attachments as the composer holds them: × takes one off. */
function WithFiles(p: Omit<CockpitProps, "attachments" | "onRemoveAttachment"> & { initial: Attachment[] }) {
  const [files, setFiles] = useState(p.initial);
  return <Cockpit {...p} attachments={files} onRemoveAttachment={(a) => setFiles((f) => f.filter((x) => x !== a))} />;
}

/** The narrow window's button works: the workspaces in the conversation's place, and back. */
function Toggling(p: CockpitProps) {
  const [on, setOn] = useState(!!p.showStatus);
  return <Cockpit {...p} showStatus={on} onShowStatus={setOn} />;
}

/** A busy morning: a standup, direction noted, a decision on it and one extrapolated, a monitor firing, steps in workspaces, an approval; three monitors and four workspaces beside it, Docs marked as directed by the Cockpit while you were away. */
export const BusyMorning = () => (
  <Frame>
    <Cockpit {...base} busy />
  </Frame>
);

/** The core's monitors as cockpit.monitors gives them, on hold: this hour's wake-ups are used, two fires wait. */
const HELD: CockpitMonitors = {
  monitors: [
    { id: "m4", trigger: { kind: "agent", agentId: "a1", states: ["done", "needs_input", "failed"] }, label: "Claude “Parser” done or needs input or failed", note: "if tests pass, tell Docs to merge", workspaceId: "w1", at: ago(30), until: NOW + 23 * 60 * MIN, times: 1, fired: 0, lastFiredAt: null, next: null },
    { id: "m5", trigger: { kind: "timer", every: 15 * MIN, workspaceId: "w2" }, label: "Every 15 min in cmd-cockpit, when something happened", note: "standup if anything changed", workspaceId: "w2", at: ago(60), until: NOW + 20 * 60 * MIN, times: null, fired: 3, lastFiredAt: ago(6), next: NOW + 9 * MIN },
    { id: "m6", trigger: { kind: "event", query: { types: ["command"], workspaceId: "w1" }, failed: true }, label: "A failed command in cmd-tours", note: "send the failure to whoever ran it", workspaceId: "w1", at: ago(45), until: NOW + 23 * 60 * MIN, times: null, fired: 1, lastFiredAt: ago(12), next: null },
  ],
  wakeups: { used: 12, limit: 12 },
  tokens: { used: 640_000, limit: 2_000_000 },
  hold: { why: "wakeups", until: NOW + 18 * MIN },
  waiting: 2,
};

/** Monitors on hold: every wake-up of the hour is used, so what fires waits (the Monitors section says until when); × stops one. */
export const MonitorsOnHold = () => (
  <Frame>
    <Cockpit {...base} monitors={monitorsOf(HELD)} monitorsHeld={monitorsHeld(HELD, NOW)} />
  </Frame>
);

/** Agent integration is off: a banner above the conversation says what agents miss and turns it on in one click; × hides it for the session. */
export const IntegrationOff = () => (
  <Frame>
    <Cockpit {...base} integrationOff onTurnOnIntegration={() => {}} onDismissIntegration={() => {}} />
  </Frame>
);

/** Files going with messages: two in the composer, a sent message with a screenshot and a PDF. */
export const Attachments = () => (
  <Frame>
    <WithFiles
      {...base}
      items={[
        ...MORNING.slice(0, 1),
        { kind: "user", id: "u-files", at: ago(30), text: "This is what Parser shows; the spec says otherwise.", attachments: [{ path: "/Users/jan/Desktop/error.png", name: "error.png", kind: "image" }, { path: "/Users/jan/Documents/parser-spec.pdf", name: "parser-spec.pdf", kind: "pdf" }] },
        { kind: "text", id: "t-files", at: ago(29), text: "The spec wants OSC 133 D to carry the exit status; Parser drops it. I'll send it both files." },
      ]}
      initial={[
        { path: "/Users/jan/src/cmd-cockpit/.cmd-dev/cockpit/attachments/m3k2-pasted.png", name: "pasted.png", kind: "image" },
        { path: "/Users/jan/Documents/notes.md", name: "notes.md", kind: "file" },
      ]}
    />
  </Frame>
);

/** Files held over the conversation: the composer would take them. */
export const Dropping = () => (
  <Frame>
    <Cockpit {...base} items={MORNING.slice(0, 3)} dropping />
  </Frame>
);

/** The first run: nothing said yet, every workspace beside it; no monitors, so no Monitors section. */
export const FirstRun = () => (
  <Frame>
    <Cockpit {...base} name={null} cost={null} items={[]} monitors={[]} workspaces={[WORKSPACES[2]!, { ...WORKSPACES[3]!, at: ago(3) }]} />
  </Frame>
);

/** Loading: the core hasn't answered yet. */
export const Loading = () => (
  <Frame>
    <Cockpit {...base} items={null} monitors={[]} workspaces={[]} />
  </Frame>
);

/** Narrow (it was made small beside an editor): the conversation alone, the workspaces behind the toolbar's button. */
export const Narrow = () => (
  <Frame width={420} height={620}>
    <Toggling {...base} />
  </Frame>
);

/** Narrow, the workspaces shown in the conversation's place. */
export const NarrowStatus = () => (
  <Frame width={420} height={620}>
    <Toggling {...base} showStatus />
  </Frame>
);

/** No AI model yet: the composer says how to set one up, and sending opens Settings → AI & Agents. */
export const NoAi = () => (
  <Frame>
    <Cockpit {...base} name={null} cost={null} items={[]} monitors={[]} needsAi />
  </Frame>
);

/** The Direction sheet: what the Cockpit keeps from what you said, to reword, end or delete. */
export const Direction = () => (
  <Frame>
    <Cockpit {...base} />
    <DirectionSheet open entries={DIRECTION} onClose={() => {}} onAdd={() => {}} onEdit={() => {}} onEnd={() => {}} onDelete={() => {}} />
  </Frame>
);
