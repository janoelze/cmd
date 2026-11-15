// The parts of Settings pages that aren't rows of the schema, as slots SettingsWindow renders:
// Settings → Plugins below its own switch (the plugins: included, installed, the community's, then
// each plugin's settings) and Settings → Appearance after its Theme section (the themes). Each
// slot gets the rows' context and the entry a link asked for (useFocusEntry). docs/63-product-vocabulary.md.

import { useFocusEntry, type FocusAsk } from "./useFocusEntry.ts";
import { PluginsPage as Plugins, PluginsTrust } from "./plugins/PluginsPage.tsx";
import { ThemesSection } from "./themes/ThemesPage.tsx";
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

/** Settings → Appearance, after the Theme section. */
export function ThemesPage({ ctx, focus }: SlotProps) {
  useFocusEntry(focus);
  const chosen = { dark: String(ctx.snap.settings["theme.dark"]), light: String(ctx.snap.settings["theme.light"]) };
  return <ThemesSection chosen={chosen} onUse={(appearance, id) => ctx.save(`theme.${appearance}`, id)} focus={focus?.id} />;
}
