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
  Button,
  Callout,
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
  Icon,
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
import type { CockpitItem, WindowId, WorkspaceId } from "@cmd/protocol";
import { since, until, type Attachment, type CockpitMonitor, type StatusTarget, type StatusWorkspace } from "./model.ts";

type Tool = Extract<CockpitItem, { kind: "tool" }>;

/** Each tool's icon. */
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
  /** What it used: the conversation's tokens ("12k tokens"). */
  cost?: string | null;
  /** null while it loads. */
  items: CockpitItem[] | null;
  /** A turn is running: a step or an answer is on its way. */
  busy?: boolean;
  workspaces: StatusWorkspace[];
  monitors: CockpitMonitor[];
  /** Why monitors wait (the wake-up budget), when they do: a line in the Monitors section. */
  monitorsHeld?: string | null;
  /** The time the column counts from. */
  now: number;
  /** The composer takes messages (it's off while the core can't hold a conversation). */
  canSend?: boolean;
  /** No AI model to talk to yet: a callout to set one up over the composer. */
  needsAi?: boolean;
  /** Agent integration is off: a banner above the conversation offers to turn it on (agents can't use cmd's windows without it). */
  integrationOff?: boolean;
  onTurnOnIntegration?: () => void;
  /** Hide the banner for now. */
  onDismissIntegration?: () => void;
  /** A window's name as the board shows it (a step's target); null once it's closed. */
  windowName?: (id: WindowId) => string | null;
  /** A workspace's name, for news that names only its id. */
  workspaceName?: (id: WorkspaceId) => string | null;
  /** What goes with the next message (dropped or pasted files). */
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
  /** An approval answered: the step it was for (approvals.answer takes its workspace). */
  onAnswer?: (item: Tool, allow: boolean, reason?: string, keep?: "always" | "agent") => void;
  /** Stop the running turn (Stop in the composer, Esc there). */
  onStop?: () => void;
  onSetUpAi?: () => void;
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
          {p.cost && <ToolbarText>{p.cost}</ToolbarText>}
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
  const [draft, setDraft] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const body = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const { toEnd } = useStickToEnd(body, [p.items]);
  useEffect(() => {
    if (p.focusKey) field.current?.focus();
  }, [p.focusKey]);
  const send = (text: string) => {
    if (p.needsAi) return p.onSetUpAi?.();
    setDraft("");
    setHistory((h) => [text, ...h.filter((x) => x !== text)].slice(0, 50));
    toEnd();
    p.onSend?.(text, p.attachments);
  };
  const empty = !!p.items && !p.items.length;
  return (
    // data-pane: the drop router's target (CockpitPage registers it); display: contents leaves the layout to the Stack.
    <div data-pane="cockpit" style={{ display: "contents" }}>
      <Stack gap={0} grow>
        {p.integrationOff && (
          <Callout banner tone="accent" icon="plugs" onDismiss={p.onDismissIntegration} actions={p.onTurnOnIntegration && <Button size="sm" onClick={p.onTurnOnIntegration}>Turn On Agent Integration</Button>}>
            Agents you start can't use cmd's windows and tools.
          </Callout>
        )}
        <View
          inset
          bodyRef={body}
          state={
            !p.items
              ? { kind: "loading" }
              : empty
                ? { kind: "empty", icon: "gauge", title: "Every workspace at a glance", text: "Ask where things stand, or say where the work should go. The Cockpit keeps the agents moving that way and brings you what's yours to decide." }
                : null
          }
        >
          {p.items && <Conversation {...p} items={p.items} busy={!!p.busy} />}
        </View>
        <ChatComposer dropping={p.dropping} onPaste={p.onPaste}>
          {p.needsAi && (
            <Callout compact tone="accent" icon="sparkle" actions={<Button size="sm" onClick={p.onSetUpAi}>Set Up AI…</Button>}>
              The Cockpit needs an AI model. Connect Anthropic or OpenAI first.
            </Callout>
          )}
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
            onChange={setDraft}
            onSubmit={send}
            onStop={p.onStop}
            state={p.busy ? "thinking" : "idle"}
            history={history}
            disabled={!p.canSend}
            placeholder={p.busy ? "Working…" : "Ask, or give direction…"}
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
    case "error":
      return <ChatNote tone={item.text === "Stopped." ? undefined : "danger"}>{item.text}</ChatNote>;
    case "event": {
      const ws = item.workspaceId ? p.workspaceName?.(item.workspaceId) : null;
      return <ChatStep icon="bell" title={item.text} state="done" target={ws ?? undefined} onTarget={item.workspaceId ? () => p.onShow({ workspaceId: item.workspaceId! }) : undefined} time={clock(item.at)} />;
    }
    case "monitor-fire": {
      const ws = item.workspaceId ? p.workspaceName?.(item.workspaceId) : null;
      return <ChatStep icon="alarm" title={item.text} state="done" target={ws ?? undefined} onTarget={item.workspaceId ? () => p.onShow({ workspaceId: item.workspaceId! }) : undefined} time={clock(item.at)} />;
    }
    case "direction": {
      const said = item.change === "ended" ? "Direction ended" : item.change === "updated" ? "Direction changed" : "Noted as direction";
      return <ChatDecision icon="compass" title={`${said}: ${item.entry.text}${item.granted?.length ? ` · may direct ${item.granted.join(", ")} without asking` : ""}`} overruled={item.change === "ended"} target={item.entry.about ?? undefined} time={clock(item.at)} />;
    }
    case "decision":
      return (
        <ChatDecision
          title={item.text}
          basis={item.overruled ? item.direction?.text : (item.direction?.text ?? undefined)}
          extrapolated={item.extrapolated}
          overruled={!!item.overruled}
          target={where(item.workspace, item.agent)}
          onTarget={item.workspaceId ? () => p.onShow({ workspaceId: item.workspaceId! }) : undefined}
          time={clock(item.at)}
        />
      );
    case "tool":
      return item.state === "waiting" && item.ask ? <Approval item={item} {...p} /> : <Step item={item} {...p} />;
  }
}

function Step({ item, ...p }: CockpitProps & { item: Tool }) {
  const target = item.target ? (p.windowName?.(item.target) ?? "Closed window") : null;
  const input = Object.keys(item.input).length ? JSON.stringify(item.input, null, 2) : null;
  return (
    <ChatStep
      icon={ICONS[item.tool] ?? "gear"}
      title={item.why}
      state={item.state}
      quiet={!item.acts && item.state !== "running"}
      target={where(item.workspace, target)}
      onTarget={item.workspaceId ? () => p.onShow({ workspaceId: item.workspaceId!, windowId: item.target ?? undefined }) : undefined}
      time={item.ms !== undefined ? `${(item.ms / 1000).toFixed(1)} s` : undefined}
    >
      {(input || item.output || item.ask) && (
        <>
          {item.remembered ? <Text size="sm">Ran without asking: you allow {item.remembered} here.</Text> : item.ask && <Text size="sm">Asked: {item.ask}</Text>}
          {item.exact && <CodeBlock>{item.exact}</CodeBlock>}
          {input && <CodeBlock>{input}</CodeBlock>}
          {item.output && <CodeBlock tone={item.state === "failed" ? "danger" : undefined}>{item.output}</CodeBlock>}
        </>
      )}
    </ChatStep>
  );
}

function Approval({ item, ...p }: CockpitProps & { item: Tool }) {
  const [busy, setBusy] = useState(false);
  return (
    <ChatApproval
      title={item.workspace ? `${item.ask} in ${item.workspace}` : item.ask}
      exact={item.exact}
      always={item.offer}
      grant={item.grant ? `Allow the Cockpit to direct ${item.grant} until it ends` : undefined}
      busy={busy}
      onAnswer={(allow, reason, remember) => {
        setBusy(true);
        p.onAnswer?.(item, allow, reason, remember ? "always" : undefined);
      }}
      onGrant={() => {
        setBusy(true);
        p.onAnswer?.(item, true, undefined, "agent");
      }}
    />
  );
}

const ATTENTION_LIGHT = { needs: "needs", unseen: "unseen" } as const;

/** The right column: monitors while there are any, then every workspace by activity. */
function StatusColumn(p: CockpitProps) {
  return (
    <View>
      <List>
        {(p.monitors.length > 0 || !!p.monitorsHeld) && (
          <ListSection title="Monitors" count={p.monitors.length}>
            {p.monitorsHeld && (
              <ListRow key="held">
                <ListRowIcon icon="pause" />
                <ListRowContent title="On hold" tone="needs" detail={p.monitorsHeld} />
              </ListRow>
            )}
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
        <ListRow key={l.key} flipKey={l.key} depth={1} onClick={() => p.onShow(l.target)} tip={[l.detail, l.mark].filter(Boolean).join(" · ") || undefined}>
          <ListRowIcon icon={l.icon} light={l.light} />
          {/* The Cockpit's mark: a gauge at the end, its words where the row has room (else in its tip). */}
          <ListRowContent title={l.name} place={l.detail ?? l.mark} />
          <ListRowEnd>
            {l.mark && <Icon name="gauge" />}
            <Text size="sm" tone={l.tone === "needs" ? "warning" : l.tone === "danger" ? "danger" : "dim"}>
              {l.state}
            </Text>
          </ListRowEnd>
        </ListRow>
      ))}
    </>
  );
}
