// The Cockpit's page (docs/64): its title bar, the conversation on the left (a standup, the
// person's direction, decisions made on it, monitors firing, steps in workspaces, approvals)
// with the composer and its attachments under it, and the status column on the right:
// monitors, then every workspace by activity with its agents and running commands, quiet
// ones folded to a line. Narrow, the status column takes the conversation's place behind a
// toolbar button. Drawn from props (`Cockpit`), so stories show it with fixtures; CockpitPage
// connects it to the core.

import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type ReactNode } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import {
  AiField,
  ChatApproval,
  ChatAttachment,
  ChatAttachments,
  ChatComposer,
  ChatDecision,
  ChatLog,
  ChatMessage,
  ChatNote,
  ChatStep,
  CodeBlock,
  Hide,
  IconButton,
  List,
  ListRow,
  ListRowActions,
  ListRowContent,
  ListRowEnd,
  ListRowIcon,
  ListSection,
  Split,
  Stack,
  Text,
  ToolbarButton,
  ToolbarSpacer,
  ToolbarText,
  View,
  WindowToolbar,
  useStickToEnd,
  type IconName,
} from "@cmd/ui";
import { since, until, type Attachment, type CockpitItem, type CockpitMonitor, type StatusTarget, type StatusWorkspace } from "./model.ts";

/** Each tool's icon (as the Operator's). */
const ICONS: Record<string, IconName> = {
  look: "eye",
  read: "text-align-left",
  run: "play",
  agent: "user-plus",
  wait: "hourglass",
  type: "keyboard",
  edit: "pencil-simple",
  open: "plus-square",
  close: "x-square",
  focus: "crosshair",
  search: "magnifying-glass",
  events: "clock-counter-clockwise",
  watch: "alarm",
  direct: "compass",
};

const KIND_ICON: Record<Attachment["kind"], IconName> = { image: "image", pdf: "file-pdf", file: "file" };

const markdown = (text: string) => DOMPurify.sanitize(marked.parse(text, { gfm: true, async: false }) as string);

/** "cmd-tours › Parser": a step's workspace and what in it. */
const where = (workspace: string | null | undefined, target: string | null | undefined) => [workspace, target].filter(Boolean).join(" › ") || undefined;

export interface CockpitProps {
  /** The conversation's name, in the title bar after "Cockpit". */
  name?: string | null;
  /** What it cost today ("$0.42"). */
  cost?: string | null;
  /** null while it loads. */
  items: CockpitItem[] | null;
  /** A turn is running: a step or an answer is on its way. */
  busy?: boolean;
  workspaces: StatusWorkspace[];
  monitors: CockpitMonitor[];
  /** The time the column counts from. */
  now: number;
  /** The composer takes messages (phase 2): until then it's shown, disabled. */
  canSend?: boolean;
  /** The composer's draft and attachments, when its owner keeps them (stories); otherwise its own. */
  draft?: string;
  attachments: Attachment[];
  /** Files are held over the conversation, which would take them. */
  dropping?: boolean;
  /** Changes when the composer should take the cursor (the window was just shown). */
  focusKey?: number;
  /** The narrow window shows the status column instead of the conversation (its toolbar button). */
  showStatus?: boolean;
  /** A picture's address for an attachment's chip (images only). */
  thumb?: (a: Attachment) => string | null;
  onSend?: (text: string, attachments: Attachment[]) => void;
  onRemoveAttachment?: (a: Attachment) => void;
  onOpenAttachment?: (a: Attachment) => void;
  onPaste?: (e: ClipboardEvent<HTMLDivElement>) => void;
  onShow: (t: StatusTarget) => void;
  onCancelMonitor?: (id: string) => void;
  onAnswer?: (itemId: string, allow: boolean, reason?: string, remember?: boolean) => void;
  /** The conversation's menu: New Conversation, Past Conversations, Direction, Remembered Approvals. */
  onMenu?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onShowStatus?: (on: boolean) => void;
}

export function Cockpit(p: CockpitProps) {
  return (
    <View
      scroll={false}
      toolbar={
        <WindowToolbar titleBar label="Cockpit">
          <ToolbarText>
            <Text strong>Cockpit</Text>
            {p.name ? ` · ${p.name}` : ""}
          </ToolbarText>
          <ToolbarSpacer />
          {p.cost && <ToolbarText>{p.cost} today</ToolbarText>}
          <Hide above="regular">
            <ToolbarButton icon="list-dashes" label={p.showStatus ? "Show Conversation" : "Show Workspaces"} pressed={p.showStatus} onClick={() => p.onShowStatus?.(!p.showStatus)} />
          </Hide>
          {p.onMenu && <ToolbarButton icon="dots-three-circle" label="Conversation" menu onClick={p.onMenu} />}
        </WindowToolbar>
      }
    >
      <Split side="end" pane={<StatusColumn {...p} />} size={{ min: 220, ideal: 300, max: 440 }}>
        {p.showStatus ? <NarrowStatus {...p} /> : <ConversationPane {...p} />}
      </Split>
    </View>
  );
}

/** Below the regular width the Split hides its pane: the status column shows here instead, while asked for. */
function NarrowStatus(p: CockpitProps) {
  return (
    <>
      <Hide above="regular">
        <StatusColumn {...p} />
      </Hide>
      <Hide below="regular">
        <ConversationPane {...p} />
      </Hide>
    </>
  );
}

function ConversationPane(p: CockpitProps) {
  const [own, setOwn] = useState("");
  const draft = p.draft ?? own;
  const [history, setHistory] = useState<string[]>([]);
  const body = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const { toEnd } = useStickToEnd(body, [p.items]);
  useEffect(() => {
    if (p.focusKey) field.current?.focus();
  }, [p.focusKey]);
  const send = (text: string) => {
    setOwn("");
    setHistory((h) => [text, ...h.filter((x) => x !== text)].slice(0, 50));
    toEnd();
    p.onSend?.(text, p.attachments);
  };
  const empty = !!p.items && !p.items.length;
  return (
    // data-pane: the drop router's target (CockpitPage registers it); display: contents leaves the layout to the Stack.
    <div data-pane="cockpit" style={{ display: "contents" }}>
      <Stack gap={0} grow>
      <View
        inset
        bodyRef={body}
        state={
          !p.items
            ? { kind: "loading" }
            : empty
              ? { kind: "empty", icon: "gauge", title: "Every workspace at a glance", text: p.canSend ? "Ask where things stand, or say where the work should go. The Cockpit keeps the agents moving that way." : "Talking to the Cockpit comes next. Until then, the column beside this shows what every workspace and agent is doing." }
              : null
        }
      >
        {p.items && <Conversation {...p} items={p.items} busy={!!p.busy} />}
      </View>
      <ChatComposer dropping={p.dropping} onPaste={p.onPaste}>
        {p.attachments.length > 0 && (
          <ChatAttachments>
            {p.attachments.map((a) => (
              <ChatAttachment key={a.path} name={a.name} icon={KIND_ICON[a.kind]} thumb={a.kind === "image" ? p.thumb?.(a) : null} onRemove={p.onRemoveAttachment && (() => p.onRemoveAttachment!(a))} />
            ))}
          </ChatAttachments>
        )}
        <AiField
          ref={field}
          value={draft}
          onChange={setOwn}
          onSubmit={send}
          state={p.busy ? "thinking" : "idle"}
          history={history}
          disabled={!p.canSend}
          placeholder={p.canSend ? "Ask, or give direction…" : "The Cockpit's conversation arrives next"}
          aria-label="Ask the Cockpit"
        />
      </ChatComposer>
      </Stack>
    </div>
  );
}

/** Rows that are steps (tools, news, decisions, monitors firing) stand together; messages apart. */
const isStep = (i: CockpitItem) => i.kind === "tool" || i.kind === "event" || i.kind === "direction" || i.kind === "decision" || i.kind === "monitor-fire";

function Conversation(p: CockpitProps & { items: CockpitItem[]; busy: boolean }) {
  const lastText = [...p.items].reverse().find((i) => i.kind === "text")?.id;
  const groups = useMemo(() => {
    const out: { key: string; steps: boolean; items: CockpitItem[] }[] = [];
    for (const i of p.items) {
      const last = out.at(-1);
      if (isStep(i) && last?.steps) last.items.push(i);
      else out.push({ key: i.id, steps: isStep(i), items: [i] });
    }
    return out;
  }, [p.items]);
  const draw = (i: CockpitItem) => <Item key={i.id} item={i} streaming={p.busy && i.id === lastText && i === p.items.at(-1)} {...p} />;
  return (
    <ChatLog>
      {groups.map((g) =>
        g.steps ? (
          <Stack key={g.key} gap={0}>
            {g.items.map(draw)}
          </Stack>
        ) : (
          draw(g.items[0]!)
        ),
      )}
    </ChatLog>
  );
}

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function Item({ item, streaming, ...p }: CockpitProps & { item: CockpitItem; streaming: boolean }) {
  switch (item.kind) {
    case "user":
      return (
        <ChatMessage
          from="person"
          copy={item.text}
          attachments={
            item.attachments?.length ? (
              <ChatAttachments>
                {item.attachments.map((a) => (
                  <ChatAttachment key={a.path} name={a.name} icon={KIND_ICON[a.kind]} thumb={a.kind === "image" ? p.thumb?.(a) : null} onOpen={p.onOpenAttachment && (() => p.onOpenAttachment!(a))} />
                ))}
              </ChatAttachments>
            ) : undefined
          }
        >
          {item.text}
        </ChatMessage>
      );
    case "text":
      return (
        <ChatMessage from="agent" streaming={streaming} copy={item.text}>
          <div dangerouslySetInnerHTML={{ __html: markdown(item.text) }} />
        </ChatMessage>
      );
    case "note":
      return <ChatNote tone={item.tone}>{item.text}</ChatNote>;
    case "event":
      return <ChatStep icon="bell" title={item.text} state="done" target={item.workspace ?? undefined} time={clock(item.at)} />;
    case "monitor-fire":
      return <ChatStep icon="alarm" title={item.then ? `${item.text} → ${item.then}` : item.text} state="done" time={clock(item.at)} />;
    case "direction":
      return <ChatDecision icon="compass" title={<>Noted as direction: {item.text}</>} time={clock(item.at)} />;
    case "decision":
      return <ChatDecision title={item.text} basis={item.applied ?? undefined} extrapolated={item.extrapolated} overruled={item.overruled} target={where(item.workspace, item.target)} time={clock(item.at)} />;
    case "tool":
      return (
        <ChatStep icon={ICONS[item.tool] ?? "gear"} title={item.why} state={item.state} target={where(item.workspace, item.target)} time={item.ms !== undefined ? `${(item.ms / 1000).toFixed(1)} s` : undefined}>
          {item.output ? <CodeBlock tone={item.state === "failed" ? "danger" : undefined}>{item.output}</CodeBlock> : undefined}
        </ChatStep>
      );
    case "approval":
      return (
        <ChatApproval
          title={item.workspace ? `${item.title} in ${item.workspace}` : item.title}
          exact={item.exact}
          always={item.always}
          onAnswer={(allow, reason, remember) => p.onAnswer?.(item.id, allow, reason, remember)}
        />
      );
  }
}

const ATTENTION_LIGHT = { needs: "needs", unseen: "unseen" } as const;

/** The right column: monitors while there are any, then every workspace by activity. */
function StatusColumn(p: CockpitProps) {
  return (
    <View>
      <List>
        {p.monitors.length > 0 && (
          <ListSection title="Monitors" count={p.monitors.length}>
            {p.monitors.map((m) => (
              <ListRow key={m.id} flipKey={m.id}>
                <ListRowIcon icon="alarm" />
                <ListRowContent title={m.text} />
                <ListRowEnd>
                  <Text size="sm" tone="dim">
                    {m.next === null ? "—" : until(m.next, p.now)}
                  </Text>
                </ListRowEnd>
                {p.onCancelMonitor && (
                  <ListRowActions>
                    <IconButton size="sm" icon="x" label="Stop Watching" onClick={() => p.onCancelMonitor!(m.id)} />
                  </ListRowActions>
                )}
              </ListRow>
            ))}
          </ListSection>
        )}
        <ListSection title="Workspaces" count={p.workspaces.length}>
          {p.workspaces.map((w) => (
            <WorkspaceRows key={w.id} w={w} {...p} />
          ))}
        </ListSection>
      </List>
    </View>
  );
}

function WorkspaceRows({ w, ...p }: CockpitProps & { w: StatusWorkspace }): ReactNode {
  return (
    <>
      <ListRow flipKey={w.id} onClick={() => p.onShow({ workspaceId: w.id })} tip={w.branch ? `${w.name} · ${w.branch}` : w.name}>
        <ListRowIcon icon={w.icon} light={w.attention ? ATTENTION_LIGHT[w.attention] : undefined} />
        <ListRowContent title={w.name} place={w.branch ?? w.quiet ?? undefined} />
        <ListRowEnd>
          <Text size="sm" tone="dim">
            {w.at ? since(w.at, p.now) : ""}
          </Text>
        </ListRowEnd>
      </ListRow>
      {w.lines.map((l) => (
        <ListRow key={l.key} flipKey={l.key} depth={1} onClick={() => p.onShow(l.target)} tip={l.detail}>
          <ListRowIcon icon={l.icon} light={l.light} />
          <ListRowContent title={l.name} place={l.detail} />
          <ListRowEnd>
            <Text size="sm" tone={l.tone === "needs" ? "warning" : l.tone === "danger" ? "danger" : "dim"}>
              {l.state}
            </Text>
          </ListRowEnd>
        </ListRow>
      ))}
    </>
  );
}
