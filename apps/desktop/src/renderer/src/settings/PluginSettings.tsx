// Settings → Plugins, below cmd's own plugin settings: a section per plugin with settings
// (contributes.settings), each row generated from its definition like cmd's own and stored as
// plugins.<id>.<key> through the usual settings calls, so it applies live. Plugins' keys aren't
// in the static schema (layout.ts places that exactly): they come from the core's plugin list.

import { pluginSettingKey, type SettingDef, type SettingKey } from "@cmd/protocol";
import { FormSection } from "@cmd/ui";
import { usePluginList } from "../plugins/list.ts";
import { SettingRow, type RowContext } from "./SettingsWindow.tsx";

export function PluginSettings({ ctx }: { ctx: RowContext }) {
  const { plugins } = usePluginList();
  return (
    <>
      {plugins
        .filter((p) => p.contributes.settings.length)
        .map((p) => (
          <FormSection key={p.id} title={p.state === "active" ? p.title : `${p.title} (off)`}>
            {p.contributes.settings.map(({ key, title, ...def }) => (
              // Not a SettingKey: the row takes its definition along.
              <SettingRow key={key} k={pluginSettingKey(p.id, key) as SettingKey} ctx={ctx} own={{ def: def as SettingDef, title }} />
            ))}
          </FormSection>
        ))}
    </>
  );
}
