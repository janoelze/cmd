// Your themes (docs/62-themes.md): the theme files the core lists (themes.list, kept current from
// themes.changed), registered with @cmd/ui/themes so the theme popups list them and a setting can
// choose one, and taken back when their file goes. A broken, blocked or built-in-shadowing file is
// never registered. Both the app window and the Settings window run this (each page has its own
// theme registry); a setting naming a theme that went falls back to the built-in (resolveTheme).

import type { UserTheme } from "@cmd/protocol";
import { BUILTIN_THEME_IDS } from "@cmd/protocol";
import { registerTheme } from "@cmd/ui/themes";
import type { Theme } from "@cmd/ui/themes/types";
import { cmd } from "./bridge.ts";

/** What is registered now, by id: what it was registered from and how to take it back. */
const registered = new Map<string, { key: string; undo: () => void }>();

/** Whether a listed theme may be applied. */
export const usable = (t: UserTheme): t is UserTheme & { theme: NonNullable<UserTheme["theme"]> } => !!t.theme && !t.error && !t.blocked && !BUILTIN_THEME_IDS.includes(t.id);

/** Bring the registered themes in line with the list. */
export function syncUserThemes(list: UserTheme[]): void {
  const want = new Map(list.filter(usable).map((t) => [t.id, t]));
  for (const [id, r] of registered) {
    const t = want.get(id);
    if (t && JSON.stringify(t.theme) === r.key) continue;
    r.undo();
    registered.delete(id);
  }
  for (const [id, t] of want) {
    if (registered.has(id)) continue;
    // ThemeData (protocol) is @cmd/ui's Theme (test/theme-shape.test.ts keeps them the same).
    registered.set(id, { key: JSON.stringify(t.theme), undo: registerTheme(t.theme satisfies Theme) });
  }
}

let following = false;
/** Keep your themes registered on this page: read on every connection, then from themes.changed. Once per page. */
export function followUserThemes(): void {
  if (following) return;
  following = true;
  cmd.onEvent((e) => e.type === "themes.changed" && syncUserThemes(e.themes));
  const load = () => {
    if (!cmd.has("themes.list")) return;
    void cmd.call("themes.list", {}).then((l) => syncUserThemes(l.themes), () => {});
  };
  cmd.onStatus((s) => s === "connected" && load());
}
