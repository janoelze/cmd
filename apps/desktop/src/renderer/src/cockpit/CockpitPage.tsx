// The Cockpit connected (docs/64): the status column from the core (live.ts), a click there
// bringing that workspace's app window forward with the window selected (main shows it; the
// Cockpit stays where it is), files dropped on the conversation or pasted into the composer
// becoming attachments (paths; a pasted picture without one is saved first, main/cockpit.ts),
// and the cursor in the composer whenever the window is shown. The conversation comes with
// the core's conversation service (phase 2): until then it is empty and the composer off.

import { useCallback, useEffect, useMemo, useState, type ClipboardEvent } from "react";
import { cmd } from "../lib/bridge.ts";
import { registerDropTarget } from "../lib/drops.ts";
import { Cockpit } from "./Cockpit.tsx";
import { useLive } from "./live.ts";
import { attachmentOf, statusOf, type Attachment } from "./model.ts";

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
function useAttachments(): { attachments: Attachment[]; dropping: boolean; remove: (a: Attachment) => void; paste: (e: ClipboardEvent<HTMLDivElement>) => void } {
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
  return { attachments, dropping, remove: (a) => setAttachments((have) => have.filter((x) => x.path !== a.path)), paste };
}

export function CockpitPage() {
  const live = useLive();
  const now = useNow();
  const workspaces = useMemo(() => statusOf(live, now), [live, now]);
  const [focusKey, setFocusKey] = useState(1);
  const [showStatus, setShowStatus] = useState(false);
  const files = useAttachments();
  useEffect(() => cmd.onCockpitFocus(() => setFocusKey((k) => k + 1)), []);
  // Esc hides it, as it would a panel.
  useEffect(() => {
    const keys = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && cmd.hideCockpit();
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  return (
    <Cockpit
      items={live.connected ? [] : null}
      workspaces={workspaces}
      monitors={[]}
      now={now}
      attachments={files.attachments}
      dropping={files.dropping}
      focusKey={focusKey}
      showStatus={showStatus}
      thumb={thumb}
      onRemoveAttachment={files.remove}
      onOpenAttachment={(a) => cmd.openPath(a.path, { from: "user" })}
      onPaste={files.paste}
      onShow={(t) => cmd.cockpitShowWorkspace(t.workspaceId, t.windowId)}
      onShowStatus={setShowStatus}
    />
  );
}
