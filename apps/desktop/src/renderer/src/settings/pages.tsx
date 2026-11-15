// The parts of Settings pages that aren't rows of the schema, as slots SettingsWindow renders:
// Settings → Plugins below its own switch (the plugins: included, installed, the community's, then
// each plugin's settings) and Settings → Appearance's Theme section (its rows, the theme gallery
// and the community's themes, in place of the theme.dark and theme.light popups). Each
// slot gets the rows' context and the entry a link asked for (useFocusEntry). docs/63-product-vocabulary.md.

import type { ReactNode } from "react";
import { useFocusEntry, type FocusAsk } from "./useFocusEntry.ts";
import { PluginsPage as Plugins, PluginsTrust } from "./plugins/PluginsPage.tsx";
import { ThemesSection } from "./themes/ThemesPage.tsx";
import type { ItemKey } from "./layout.ts";
import type { RowContext } from "./SettingsWindow.tsx";

export interface SlotProps {
  ctx: RowContext;
  /** An entry to bring into view (cmd://plugin/<id>, openSettingsPage("plugins", id)). */
  focus?: FocusAsk | null;
}

/** Settings → Plugins, after the plugins.enabled section; PluginsTrust goes above it. */
export function PluginsPage({ ctx, focus }: SlotProps) {
  useFocusEntry(focus);
  return <Plugins ctx={ctx} focus={focus?.id} />;
}
export { PluginsTrust };

/** Settings → Appearance's Theme section: `row` draws a schema row (theme.appearance, theme.dockIcon); the gallery sets theme.dark and theme.light. */
export function ThemesPage({ ctx, focus, row }: SlotProps & { row: (k: ItemKey) => ReactNode }) {
  useFocusEntry(focus);
  const s = ctx.snap.settings;
  const chosen = { dark: String(s["theme.dark"]), light: String(s["theme.light"]) };
  return <ThemesSection rows={[row("theme.appearance"), row("theme.dockIcon")]} appearance={s["theme.appearance"]} chosen={chosen} onUse={(appearance, id) => ctx.save(`theme.${appearance}`, id)} focus={focus?.id} />;
}
