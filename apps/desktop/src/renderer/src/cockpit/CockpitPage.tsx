// The Cockpit connected (docs/64): the status column from the core (live.ts), a click there
// bringing that workspace's app window forward with the window selected (main shows it; the
// Cockpit stays where it is), files dropped on the conversation or pasted into the composer
// becoming attachments (paths; a pasted picture without one is saved first, main/cockpit.ts),
// and the cursor in the composer whenever the window is shown. The conversation is the core's
// (conversation.ts): sending with the attachments, Stop, approvals, and the header's menu (New
// Conversation, Past Conversations, Direction, Remembered Approvals). Without an AI model the
// composer says how to set one up (Settings → AI & Agents).

import { useCallback, useEffect, useMemo, useState, type ClipboardEvent } from "react";
import { useAiStatus } from "../ai/status.ts";
import { cmd } from "../lib/bridge.ts";
import { showContextMenu } from "../lib/context.ts";
import { registerDropTarget } from "../lib/drops.ts";
import { ago } from "../lib/model.ts";
import { Cockpit } from "./Cockpit.tsx";
import { cockpitCall, followConversation, useConversation, useDirection, useGrants, useMonitors } from "./conversation.ts";
import { DirectionSheet } from "./DirectionSheet.tsx";
import { useLive } from "./live.ts";
import { attachmentOf, windowLabel, monitorsHeld, monitorsOf, statusOf, withGrants, type Attachment } from "./model.ts";

/** A local picture's address for its chip (main's cmd-file: scheme). */
const thumb = (a: Attachment) => `cmd-file://local/?path=${encodeURIComponent(a.path)}`;

/** Ticks once a minute: the column's times move on. */
function useNow(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** Attachments: dropped on the conversation (the drop router), pasted into the composer. */
function useAttachments(): { attachments: Attachment[]; dropping: boolean; remove: (a: Attachment) => void; paste: (e: ClipboardEvent<HTMLDivElement>) => void; clear: () => void } {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [dropping, setDropping] = useState(false);
  const add = useCallback((paths: string[]) => setAttachments((have) => [...have, ...paths.filter((p) => !have.some((a) => a.path === p)).map(attachmentOf)]), []);
  useEffect(
    () =>
      registerDropTarget("cockpit", {
        over: (d) => (d.files ? (setDropping(true), "copy") : null),
        drop: (items) => (setDropping(false), add(items.files)),
        leave: () => setDropping(false),
      }),
    [add],
  );
  const paste = (e: ClipboardEvent<HTMLDivElement>) => {
    const files = [...e.clipboardData.files];
    if (!files.length) return; // text goes to the field
    e.preventDefault();
    void Promise.all(
      files.map(async (f) => {
        const path = cmd.pathForFile(f);
        if (path) return path;
        // A picture from the clipboard has no file: saved under the state dir, sent as that path.
        return cmd.saveCockpitAttachment(new Uint8Array(await f.arrayBuffer()), f.name || "pasted.png").catch(() => null);
      }),
    ).then((paths) => add(paths.filter((p): p is string => !!p)));
  };
  return { attachments, dropping, remove: (a) => setAttachments((have) => have.filter((x) => x.path !== a.path)), paste, clear: () => setAttachments([]) };
}


/** "12k tokens": what the conversation used (on a plan there is no price to show). */
function used(u: { input: number; output: number } | undefined): string | null {
  const n = (u?.input ?? 0) + (u?.output ?? 0);
  if (!n) return null;
  return `${n < 1000 ? n : n < 100_000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : `${Math.round(n / 1000)}k`} tokens`;
}

/** Past conversations, newest first: picking one goes back to it (the current one is put away). */
async function showPast(): Promise<void> {
  const past = await cockpitCall.history().catch(() => []);
  const now = Date.now();
  await showContextMenu(
    past.length
      ? past.slice(0, 30).map((p) => ({ label: `${p.title.length > 60 ? p.title.slice(0, 59) + "…" : p.title}  ·  ${ago(p.at, now)}`, run: () => void cockpitCall.open(p.id).catch(() => {}) }))
      : [{ label: "No past conversations yet", run: () => {}, enabled: false }],
  );
}

/** What the person allowed for good, in every workspace: picking one forgets it, so it asks again. */
async function showGrants(names: (id: string) => string | null): Promise<void> {
  const grants = await cmd.call("approvals.list", {}).catch(() => []);
  await showContextMenu(
    grants.length
      ? [{ label: "Choose one to ask again", run: () => {}, enabled: false }, "-", ...grants.map((g) => ({ label: `Allowed in ${names(g.workspaceId) ?? "a closed workspace"}: ${g.label}`, run: () => void cmd.call("approvals.forget", { workspaceId: g.workspaceId, key: g.key }).catch(() => {}) }))]
      : [{ label: "Nothing allowed for good yet", run: () => {}, enabled: false }],
  );
}

export function CockpitPage() {
  const live = useLive();
  const now = useNow();
  const conv = useConversation();
  const direction = useDirection();
  const monitors = useMonitors();
  const ai = useAiStatus();
  const grants = useGrants();
  const workspaces = useMemo(() => withGrants(statusOf(live, now), grants, now), [live, now, grants]);
  const [focusKey, setFocusKey] = useState(1);
  const [showStatus, setShowStatus] = useState(false);
  const [directing, setDirecting] = useState(false);
  // The banner about agent integration: hidden for the rest of the session once dismissed.
  const [integrationHidden, setIntegrationHidden] = useState(false);
  const files = useAttachments();
  useEffect(() => followConversation(), []);
  useEffect(() => cmd.onCockpitFocus(() => setFocusKey((k) => k + 1)), []);
  // Esc hides it, as it would a panel (the composer takes it first to stop a turn, a sheet to close).
  useEffect(() => {
    const keys = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && !directing && cmd.hideCockpit();
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [directing]);
  const menu = () =>
    void showContextMenu([
      { label: "New Conversation", enabled: !!conv?.items.length, run: () => void cockpitCall.reset().catch(() => {}) },
      { label: "Past Conversations…", run: () => void showPast() },
      "-",
      { label: "Direction…", run: () => setDirecting(true) },
      { label: "Remembered Approvals…", run: () => void showGrants((id) => live.workspaces.get(id)?.name ?? null) },
    ]);
  const setDirection = (p: Parameters<typeof cockpitCall.setDirection>[0]) => void cockpitCall.setDirection(p).catch(() => {});
  return (
    <>
      <Cockpit
        name={conv?.name}
        cost={used(conv?.usage)}
        items={live.connected ? (conv?.items ?? null) : null}
        busy={conv?.busy}
        workspaces={workspaces}
        monitors={monitorsOf(monitors)}
        monitorsHeld={monitorsHeld(monitors, now)}
        onCancelMonitor={(id) => void cockpitCall.unwatch(id).catch(() => {})}
        now={now}
        canSend={!!conv}
        needsAi={!!ai && !ai.ready}
        integrationOff={live.integration === false && !integrationHidden}
        // The person's click, through the settings path Settings → Agents → Setup uses; turning it on installs cmd's tools for the agents (agents/setup.ts).
        onTurnOnIntegration={() => void cmd.call("settings.set", { key: "agents.integration", value: true }).catch(() => cmd.openSettings("ai"))}
        onDismissIntegration={() => setIntegrationHidden(true)}
        attachments={files.attachments}
        dropping={files.dropping}
        focusKey={focusKey}
        showStatus={showStatus}
        thumb={thumb}
        windowName={(id) => windowLabel(live, id)}
        workspaceName={(id) => live.workspaces.get(id)?.name ?? null}
        onSend={(text, attachments) => {
          files.clear();
          void cockpitCall.send(text, attachments.map((a) => a.path)).catch(() => {});
        }}
        onStop={() => void cockpitCall.stop().catch(() => {})}
        onAnswer={(item, allow, reason, keep) => item.workspaceId && void cockpitCall.answer(item.workspaceId, item.id, allow, reason, keep).catch(() => {})}
        onSetUpAi={() => cmd.openSettings("ai")}
        onMenu={menu}
        onRemoveAttachment={files.remove}
        onOpenAttachment={(a) => cmd.openPath(a.path, { from: "user" })}
        onPaste={files.paste}
        onShow={(t) => cmd.cockpitShowWorkspace(t.workspaceId, t.windowId)}
        onShowStatus={setShowStatus}
      />
      <DirectionSheet
        open={directing}
        entries={direction}
        onClose={() => setDirecting(false)}
        onAdd={(text) => setDirection({ text })}
        onEdit={(id, text) => setDirection({ id, text })}
        onEnd={(id) => setDirection({ id, end: true })}
        onDelete={(id) => setDirection({ id, delete: true })}
      />
    </>
  );
}
