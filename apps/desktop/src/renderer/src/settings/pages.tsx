// The parts of Settings pages that aren't rows of the schema, as slots SettingsWindow renders:
// Settings → Plugins below its own switch (the plugins: included, installed, the community's, then
// each plugin's settings) and Settings → Appearance after its Theme section (the themes). Each
// slot gets the rows' context and the entry a link asked for (useFocusEntry). docs/63-product-vocabulary.md.

import { useFocusEntry, type FocusAsk } from "./useFocusEntry.ts";
import { PluginSettings } from "./PluginSettings.tsx";
import { MoreThemesRow } from "./MoreThemes.tsx";
import { FormSection } from "@cmd/ui";
import type { RowContext } from "./SettingsWindow.tsx";

export interface SlotProps {
  ctx: RowContext;
  /** An entry to bring into view (cmd://plugin/<id>, openSettingsPage("plugins", id)). */
  focus?: FocusAsk | null;
}

/** Settings → Plugins, after the plugins.enabled section. */
export function PluginsPage({ ctx, focus }: SlotProps) {
  useFocusEntry(focus);
  return <PluginSettings ctx={ctx} />;
}

/** Settings → Appearance, after the Theme section. */
export function ThemesPage({ focus }: SlotProps) {
  useFocusEntry(focus);
  return (
    <FormSection title="Themes">
      <MoreThemesRow />
    </FormSection>
  );
}
