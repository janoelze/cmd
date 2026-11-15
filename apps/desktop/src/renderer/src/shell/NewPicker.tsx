// New… (⌘N, the top bar's +): one picker for every new window, the ones you made and
// Magic (renderer/src/shell/newItems.ts), in the command palette's frame.

import { toast } from "@cmd/ui";
import type { CommandId } from "../../../shared/commands.ts";
import { addWindow, newMagic } from "../lib/actions.ts";
import { useKeybindings } from "../lib/keybindings.ts";
import { usePluginList } from "../plugins/list.ts";
import { magicItem, NEW_GROUPS, newItems, openItems } from "./newItems.ts";
import { useStoreValue } from "../lib/store.ts";
import { Keys, Palette } from "./Palette.tsx";

export function NewPicker({ run, onClose, closing }: { run: (id: CommandId) => void; onClose: () => void; closing?: boolean }) {
  const library = useStoreValue((s) => s.library);
  const keys = useKeybindings();
  const { plugins } = usePluginList();
  const pluginTitle = (id: string) => plugins.find((p) => p.id === id)?.title;
  const add = (ref: string) => void addWindow(ref).catch((e: Error) => toast(e.message, { tone: "danger" }));
  return (
    <Palette
      label="New"
      items={newItems(library, keys.bindings, run, add, pluginTitle)}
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
        </>
      }
    />
  );
}
