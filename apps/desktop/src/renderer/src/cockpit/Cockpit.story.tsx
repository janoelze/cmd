// The Cockpit's window (docs/64) with stand-in conversations and workspaces: a busy morning
// (a standup, the person's direction, decisions made on it and one extrapolated, a monitor
// firing, steps in workspaces, an approval), files going with messages, the first run, and
// the window narrow, where the workspaces take the conversation's place behind a button.

import { Window, WindowBody, WindowFrame } from "@cmd/ui";
import { useState, type ReactNode } from "react";
import { Cockpit, type CockpitProps } from "./Cockpit.tsx";
import type { Attachment, CockpitItem, CockpitMonitor, StatusWorkspace } from "./model.ts";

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
      { key: "a2", name: "Docs", state: "done 4 min", icon: "robot", light: "done", target: { workspaceId: "w1", windowId: "p2" } },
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
const MORNING: CockpitItem[] = [
  {
    kind: "text",
    id: id(),
    at: ago(40),
    text: "**Standup, 14:05**\n\n- **cmd-tours**: Parser is stuck on the flaky e2e shard 2 (third retry). Docs is done and waits for review.\n- **cmd-cockpit**: Window and Status column are working; nothing in their way.\n\n**Decision for you:** Parser, skip shard 2 or fix it? I'd skip it and note it in the PR.",
  },
  { kind: "user", id: id(), at: ago(38), text: "skip flaky tests for now, fixing CI is next week. Docs can merge if tests pass." },
  { kind: "direction", id: id(), at: ago(38), text: "flaky e2e tests get skipped and logged until CI is fixed" },
  { kind: "direction", id: id(), at: ago(38), text: "Docs can merge when tests pass" },
  { kind: "decision", id: id(), at: ago(37), text: "Told Parser: skip shard 2, note it in the PR", workspace: "cmd-tours", target: "Parser", applied: "skip flaky tests for now" },
  { kind: "tool", id: id(), at: ago(37), tool: "watch", why: "Watching Docs' tests", workspace: "cmd-tours", target: "Docs", state: "done", ms: 40 },
  { kind: "monitor-fire", id: id(), at: ago(12), text: "Parser is done", then: "checking" },
  { kind: "tool", id: id(), at: ago(12), tool: "read", why: "Reading what Parser changed", workspace: "cmd-tours", target: "Parser", state: "done", ms: 300 },
  { kind: "decision", id: id(), at: ago(11), text: "Told Docs to skip flaky.test.ts too", workspace: "cmd-tours", target: "Docs", applied: "skip flaky tests for now", extrapolated: true },
  { kind: "event", id: id(), at: ago(5), text: "Tests failed in cmd-cockpit: 2 of 312", workspace: "cmd-cockpit" },
  { kind: "tool", id: id(), at: ago(4), tool: "run", why: "Running the tests again", workspace: "cmd-cockpit", target: "pnpm test", state: "running" },
  { kind: "approval", id: id(), at: ago(1), workspace: "cmd-tours", title: "Push Docs' branch", exact: "git push origin docs-tours", always: "pushes from cmd-tours" },
];

const base: CockpitProps = { name: "Tours release", cost: "$0.42", items: MORNING, workspaces: WORKSPACES, monitors: MONITORS, now: NOW, canSend: true, attachments: [], thumb, onShow: () => {}, onCancelMonitor: () => {}, onMenu: () => {} };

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

/** A busy morning: a standup, direction noted, a decision on it and one extrapolated, a monitor firing, steps in workspaces, an approval; three monitors and four workspaces beside it. */
export const BusyMorning = () => (
  <Frame>
    <Cockpit {...base} busy />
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

/** The first run (phase 1): no conversation yet, the composer off, every workspace beside it; no monitors, so no Monitors section. */
export const FirstRun = () => (
  <Frame>
    <Cockpit {...base} name={null} cost={null} items={[]} monitors={[]} canSend={false} onMenu={undefined} workspaces={[WORKSPACES[2]!, { ...WORKSPACES[3]!, at: ago(3) }]} />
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
