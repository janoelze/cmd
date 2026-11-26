// A Claude worker's details (docs/66), from its row in the Navigator or Agent Activity
// (Show Worker…): what it was asked, what it is, where it works, how it ended, and the
// end of its own transcript (transcript.tail), polled while it runs. A click on the row
// still goes to its host's terminal, where you talk to it; this is where you read it.
//
// WorkerSheet reads the store and the core; WorkerView draws one snapshot, so
// WorkerSheet.story.tsx can show every state. A sheet dressed as a window, like the
// Task Manager.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import type { Agent, AgentId, TranscriptEntry } from "@cmd/protocol";
import { Button, Callout, ChatLog, ChatMessage, ChatNote, ChatStep, Chip, CodeBlock, Dialog, Inline, KeyValue, LinkButton, SectionHeading, Stack, StatusDot, Text, View } from "@cmd/ui";
import { cmd } from "../lib/bridge.ts";
import { ago, fieldsOf, isActive, shortPath, whereOf, type Led } from "../lib/model.ts";
import { select } from "../lib/selection.ts";
import { getState, useStoreValue } from "../lib/store.ts";

export const ICON = "robot";
/** While it runs, its transcript is read again this often. */
const POLL_MS = 3000;
/** The last steps shown; the transcript has the rest. */
const STEPS = 30;

const markdown = (text: string) => DOMPurify.sanitize(marked.parse(text, { gfm: true, async: false }) as string);

/** What the sheet shows of a worker (WorkerView). */
export interface WorkerInfo {
  name: string;
  /** Its subagent type: "Explore", "general-purpose". */
  type?: string;
  model?: string;
  light?: Led;
  /** Its row's status line ("Reading tracker.ts", "Done 2m ago", "Failed: …"). */
  status: string;
  tone?: "needs" | "danger";
  /** Where it works, when that isn't its workspace's own checkout (its branch). */
  place?: { text: string; hue: number; tip: string } | null;
  folder?: string;
  /** The agent that launched it. */
  host?: string;
  started: string;
  prompt?: string;
  /** A finished worker's answer (Markdown). */
  result?: string | null;
  /** A failed one's error, whole. */
  error?: string | null;
  stopped?: boolean;
  running: boolean;
  /** Its transcript's last steps; null while they load. */
  entries: TranscriptEntry[] | null;
  /** Gone from cmd (its host moved on): what's shown is what it was. */
  gone?: boolean;
}

/** The worker's facts as the sheet shows them, from the store. */
export function workerInfo(a: Agent, agents: Map<AgentId, Agent>, entries: TranscriptEntry[] | null, now = Date.now()): WorkerInfo {
  const f = fieldsOf({ key: a.id, pane: null, win: null, agent: a, children: [], urgent: null }, undefined, now);
  const host = a.parentId ? agents.get(a.parentId) : undefined;
  const hostName = host ? fieldsOf({ key: host.id, pane: host.paneId ? (getState().panes.get(host.paneId) ?? null) : null, win: null, agent: host, children: [], urgent: null }, undefined, now).name : undefined;
  const workspace = getState().workspaces.get(a.workspaceId);
  return {
    name: f.name,
    type: a.spawn.agentType,
    model: a.model ?? a.spawn.model,
    light: f.light,
    status: f.status?.text ?? "",
    tone: a.state === "needs_input" ? "needs" : a.state === "failed" ? "danger" : undefined,
    place: whereOf(a.git, a.cwd, workspace),
    folder: a.git?.top ?? a.cwd,
    host: hostName,
    started: ago(a.createdAt, now),
    prompt: a.spawn.prompt,
    result: a.state === "done" ? a.lastMessage : null,
    error: a.state === "failed" ? (a.lastMessage ?? a.detail) : null,
    stopped: a.state === "exited",
    running: isActive(a),
    entries,
  };
}

export function WorkerSheet({ agentId, open = true, onClose }: { agentId: AgentId; open?: boolean; onClose: () => void }) {
  const agent = useStoreValue((s) => s.agents.get(agentId));
  // Once gone (its host moved on), it shows what it was.
  const last = useRef(agent);
  if (agent) last.current = agent;
  const a = agent ?? last.current;
  const entries = useTail(a && open ? a : undefined);
  // Read here: a finished worker counts as seen (the core retires it once its host moves on).
  const finished = !!agent && !isActive(agent) && (agent.seenAt ?? 0) < agent.stateSince;
  useEffect(() => {
    if (open && finished) void cmd.call("agent.markSeen", { agentId }).catch(() => {});
  }, [open, finished, agentId]);
  if (!a) return null;
  const info = { ...workerInfo(a, getState().agents, entries), gone: !agent };
  return (
    <Dialog open={open} onClose={onClose} window={{ icon: ICON, name: info.name }} width={640} height={600} position="center" padded={false} actions={<WorkerActions agent={a} onClose={onClose} />}>
      <WorkerView info={info} />
    </Dialog>
  );
}

/** Reveal Transcript, and Show Host: its terminal, where you answer it. */
function WorkerActions({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const host = hostPane(agent);
  const file = agent.native.transcriptPath;
  return (
    <>
      {file && <Button onClick={() => cmd.openPath(file, { from: "user" })}>Reveal Transcript</Button>}
      {host && (
        <Button variant="primary" onClick={() => (onClose(), select(host))}>
          Show Host
        </Button>
      )}
    </>
  );
}

/** The terminal a worker runs in: its nearest launcher's with one. */
function hostPane(a: Agent): string | null {
  const agents = getState().agents;
  let at: Agent | undefined = a;
  while (at && !at.paneId && at.parentId) at = agents.get(at.parentId);
  return at?.paneId ?? null;
}

/** Its transcript's end: read when it opens and when its state moves, and every few seconds while it runs. */
function useTail(a: Agent | undefined): TranscriptEntry[] | null {
  const [entries, setEntries] = useState<TranscriptEntry[] | null>(null);
  const id = a?.id;
  const running = !!a && isActive(a);
  const moved = `${a?.state}:${a?.stateSince}:${a?.detail}`;
  useEffect(() => {
    if (!id) return;
    if (!cmd.has("transcript.tail")) return setEntries([]);
    let live = true;
    const read = () =>
      void cmd
        .call("transcript.tail", { agentId: id, limit: STEPS })
        .then((r) => live && setEntries(r.entries))
        .catch(() => live && setEntries((e) => e ?? []));
    read();
    const t = running ? setInterval(read, POLL_MS) : null;
    return () => {
      live = false;
      if (t) clearInterval(t);
    };
  }, [id, running, moved]);
  return entries;
}

/** The sheet's content, drawn from a snapshot (WorkerSheet.story.tsx shows every state). */
export function WorkerView({ info }: { info: WorkerInfo }) {
  const [promptOpen, setPromptOpen] = useState(false);
  const facts: [string, ReactNode][] = [
    ["State", <StateLine info={info} />],
    ...(info.type ? [["Type", info.type] as [string, ReactNode]] : []),
    ...(info.model ? [["Model", info.model] as [string, ReactNode]] : []),
    ...(info.place
      ? [["Works in", <span data-tip={info.place.tip}><Chip hue={info.place.hue}>{info.place.text}</Chip></span>] as [string, ReactNode]]
      : info.folder
        ? [["Works in", <Text select>{shortPath(info.folder)}</Text>] as [string, ReactNode]]
        : []),
    ...(info.host ? [["Started by", info.host] as [string, ReactNode]] : []),
    ["Started", info.started],
  ];
  // The prompt is shown above; the transcript's copy of it isn't repeated.
  // Nor is its answer, shown as the result.
  const all = info.entries ?? [];
  const steps = all.filter((e, i) => !(i === 0 && e.role === "user" && info.prompt && e.text.trim() === info.prompt.trim()) && !(i === all.length - 1 && e.role === "assistant" && info.result && e.text.trim() === info.result.trim()));
  return (
    <View inset>
      <Stack gap={4}>
        <KeyValue items={facts} />
        {info.prompt && (
          <Stack gap={1.5}>
            <SectionHeading aside={<LinkButton tone="dim" onClick={() => setPromptOpen(!promptOpen)}>{promptOpen ? "Hide" : "Show All"}</LinkButton>}>Prompt</SectionHeading>
            {promptOpen ? <CodeBlock maxHeight={240}>{info.prompt}</CodeBlock> : <Text tone="dim" truncate>{info.prompt}</Text>}
          </Stack>
        )}
        {info.error ? (
          <Callout tone="danger" title="Failed">
            <CodeBlock tone="danger">{info.error}</CodeBlock>
          </Callout>
        ) : info.result ? (
          <Stack gap={1.5}>
            <SectionHeading>Result</SectionHeading>
            <ChatMessage from="agent" copy={info.result}>
              <div dangerouslySetInnerHTML={{ __html: markdown(info.result) }} />
            </ChatMessage>
          </Stack>
        ) : null}
        <Stack gap={1.5}>
          <SectionHeading>{info.running ? "Latest Activity" : "Last Activity"}</SectionHeading>
          {info.entries === null ? (
            <Text tone="dim">Reading its transcript…</Text>
          ) : !steps.length ? (
            <Text tone="dim">{info.running ? "Nothing yet. Its steps show here as it works." : "No steps recorded."}</Text>
          ) : (
            <ChatLog>
              {/* Tool steps in a run sit together, as the Operator draws them. */}
              {runs(steps).map((run) => (
                <Stack key={run[0]!.i} gap={0}>
                  {run.map(({ e, i }) => (
                    <Step key={i} entry={e} last={i === steps.length - 1} running={info.running} />
                  ))}
                </Stack>
              ))}
              {info.stopped && <ChatNote>Stopped.</ChatNote>}
            </ChatLog>
          )}
        </Stack>
        {info.gone && <ChatNote>This worker has finished and left the list.</ChatNote>}
      </Stack>
    </View>
  );
}

function StateLine({ info }: { info: WorkerInfo }) {
  return (
    <Inline gap={1.5}>
      <StatusDot state={info.light ?? "off"} size="sm" />
      <Text tone={info.tone === "danger" ? "danger" : undefined} truncate>
        {info.status}
      </Text>
    </Inline>
  );
}

/** Steps in groups: each message alone, consecutive tool steps together. */
function runs(steps: TranscriptEntry[]): { e: TranscriptEntry; i: number }[][] {
  const out: { e: TranscriptEntry; i: number }[][] = [];
  steps.forEach((e, i) => {
    const prev = out.at(-1);
    if (e.role === "tool" && prev?.[0]!.e.role === "tool") prev.push({ e, i });
    else out.push([{ e, i }]);
  });
  return out;
}

/** One step: a tool it used (quiet, "Read: src/a.ts"), what it said, or a message it got. */
function Step({ entry, last, running }: { entry: TranscriptEntry; last: boolean; running: boolean }) {
  if (entry.role === "tool") {
    const at = entry.text.indexOf(": ");
    const tool = at > 0 ? entry.text.slice(0, at) : entry.text;
    const what = at > 0 ? entry.text.slice(at + 2) : "";
    return <ChatStep icon="wrench" quiet title={what ? `${tool} ${what}` : tool} state={last && running ? "running" : "done"} />;
  }
  if (entry.role === "user") return <ChatMessage from="person">{entry.text}</ChatMessage>;
  return (
    <ChatMessage from="agent" copy={entry.text}>
      <div dangerouslySetInnerHTML={{ __html: markdown(entry.text) }} />
    </ChatMessage>
  );
}
