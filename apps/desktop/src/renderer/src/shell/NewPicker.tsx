// New… (⌘N, the top bar's +): one picker for every new window, the ones you made and
// Magic (renderer/src/shell/newItems.ts), in the command palette's frame. A window you
// made has its actions on its row (⋯, right-click or ⌃↵): Rename…, Duplicate, Show in
// Finder, Delete…; renaming and deleting ask in a dialog over the picker.

import { Button, ConfirmDialog, Dialog, Presence, TextField, toast, type MenuItemProps } from "@cmd/ui";
import { useState } from "react";
import type { CommandId } from "../../../shared/commands.ts";
import { addWindow, newMagic } from "../lib/actions.ts";
import { cmd } from "../lib/bridge.ts";
import { useKeybindings } from "../lib/keybindings.ts";
import { usePluginList } from "../plugins/list.ts";
import { magicItem, NEW_GROUPS, newItems, openItems, type Entry } from "./newItems.ts";
import { useStoreValue } from "../lib/store.ts";
import { Keys, Palette } from "./Palette.tsx";

const fail = (e: unknown) => void toast((e as Error).message, { tone: "danger" });

export function NewPicker({ run, onClose, closing }: { run: (id: CommandId) => void; onClose: () => void; closing?: boolean }) {
  const library = useStoreValue((s) => s.library);
  const keys = useKeybindings();
  const { plugins } = usePluginList();
  const [renaming, setRenaming] = useState<Entry | null>(null);
  const [deleting, setDeleting] = useState<Entry | null>(null);
  const pluginTitle = (id: string) => plugins.find((p) => p.id === id)?.title;
  const add = (ref: string) => void addWindow(ref).catch(fail);
  const actions = (e: Entry): (MenuItemProps | null)[] => [
    { label: "Rename…", onSelect: () => setRenaming(e) },
    { label: "Duplicate", onSelect: () => void cmd.call("widget.duplicate", { ref: e.ref }).catch(fail) },
    { label: "Show in Finder", disabled: !e.dir, onSelect: () => e.dir && cmd.revealPath(e.dir) },
    null,
    { label: "Delete…", danger: true, onSelect: () => setDeleting(e) },
  ];
  const items = newItems(library, keys.bindings, run, add, pluginTitle).map((it) => (it.entry?.source === "yours" ? { ...it, actions: actions(it.entry) } : it));
  const remove = async (e: Entry) => {
    setDeleting(null);
    try {
      // The core keeps a made window that is on a board: take it off first.
      for (const id of e.windows) await cmd.call("window.close", { id });
      await cmd.call("widget.delete", { ref: e.ref });
    } catch (err) {
      fail(err);
    }
  };
  return (
    <>
      <Palette
        label="New"
        items={items}
        groups={NEW_GROUPS}
        dynamic={(q) => openItems(q, "Open", { icon: true })}
        fallback={(q) => magicItem(q, keys.bindings, (prompt) => void newMagic(prompt))}
        onClose={onClose}
        closing={closing}
        placeholder="Open a window, or type a URL, a path or what you want to see"
        emptyText={(q) => (q ? `Nothing matches “${q}”. Press ↵ to make it with Magic.` : "Nothing matches.")}
        footer={
          <>
            <span>
              <Keys k="↑↓" /> move
            </span>
            <span>
              <Keys k="↵" /> open
            </span>
            {items.some((it) => it.actions) && (
              <span>
                <Keys k="⌃↵" /> actions
              </span>
            )}
          </>
        }
      />
      <Presence when={renaming}>{(e, open) => <RenameDialog open={open} entry={e} onDone={() => setRenaming(null)} />}</Presence>
      <Presence when={deleting}>
        {(e, open) => (
          <ConfirmDialog open={open} title={`Delete “${e.title}”?`} confirm="Delete" danger onConfirm={() => void remove(e)} onCancel={() => setDeleting(null)}>
            Its data goes too.
          </ConfirmDialog>
        )}
      </Presence>
    </>
  );
}

function RenameDialog({ open, entry, onDone }: { open: boolean; entry: Entry; onDone: () => void }) {
  const [title, setTitle] = useState(entry.title);
  const save = () => {
    if (title.trim() && title.trim() !== entry.title) void cmd.call("widget.rename", { ref: entry.ref, title: title.trim() }).catch(fail);
    onDone();
  };
  return (
    <Dialog
      open={open}
      onClose={onDone}
      title="Rename Window"
      width={360}
      position="center"
      actions={
        <>
          <Button onClick={onDone}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={!title.trim()}>
            Rename
          </Button>
        </>
      }
    >
      <TextField value={title} onChange={setTitle} fill autoFocus onKeyDown={(k) => k.key === "Enter" && save()} />
    </Dialog>
  );
}
