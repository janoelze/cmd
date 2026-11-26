// Native context menus: build items with handlers, let main show them. The same entries
// can also be shown in the app, as @cmd/ui's Menu (menuItems).

import type { MenuItemProps } from "@cmd/ui";
import { prettyAccelerator, type ContextItem } from "../../../shared/commands.ts";
import { cmd } from "./bridge.ts";

export type MenuEntry =
  /** `accelerator`: the shortcut it is shown with (an entry that is an app command, shell/commands/registry.ts commandItem). */
  | { label: string; run: () => void; enabled?: boolean; checked?: boolean; accelerator?: string }
  | { label: string; submenu: MenuEntry[]; enabled?: boolean }
  | "-";

export async function showContextMenu(entries: MenuEntry[]): Promise<void> {
  const handlers = new Map<string, () => void>();
  const items = (list: MenuEntry[], prefix: string): ContextItem[] =>
    list.map((e, i) => {
      if (e === "-") return { separator: true as const };
      const id = prefix + i;
      if ("submenu" in e) return { id, label: e.label, enabled: e.enabled ?? true, submenu: items(e.submenu, `${id}.`) };
      handlers.set(id, e.run);
      return { id, label: e.label, enabled: e.enabled ?? true, checked: e.checked, ...(e.accelerator ? { accelerator: e.accelerator } : {}) };
    });
  const chosen = await cmd.contextMenu(items(entries, ""));
  if (chosen !== null) handlers.get(chosen)?.();
}

/** Entries for @cmd/ui's Menu (an in-app menu): a separator for "-"; submenus aren't supported and are left out. */
export function menuItems(entries: MenuEntry[], o: { danger?: (label: string) => boolean } = {}): (MenuItemProps | null)[] {
  const out: (MenuItemProps | null)[] = [];
  for (const e of entries) {
    if (e === "-") out.push(null);
    else if (!("submenu" in e))
      out.push({ label: e.label, shortcut: prettyAccelerator(e.accelerator), checked: e.checked, disabled: e.enabled === false, danger: o.danger?.(e.label), onSelect: e.run });
  }
  // No separator at either end or twice in a row (an entry left out between two).
  return out.filter((x, i, a) => x !== null || (i > 0 && i < a.length - 1 && a[i - 1] !== null));
}
