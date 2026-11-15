// Settings → Plugins below its own switch (docs/63, 5.3): the plugins (included, installed, the
// community's: PluginsArea) and then each plugin's own settings (PluginSettings). PluginsTrust is
// the page's one callout, above the switch. The Settings window is its own page without the app's
// store: the plugins come from the core through the bridge (plugins.ts), menus and confirmations
// through main (`window.cmd`), so nothing here needs the board.

import { Callout, FormSection } from "@cmd/ui";
import { cmd } from "../../lib/bridge.ts";
import { showContextMenu } from "../../lib/context.ts";
import { PluginSettings } from "../PluginSettings.tsx";
import type { RowContext } from "../SettingsWindow.tsx";
import { PluginsArea } from "./PluginsArea.tsx";
import { livePluginsApi, usePlugins, type PluginsApi } from "./plugins.ts";

/** What everyone should know before installing one, at the top of the page (a section, so the page's spacing holds). */
export function PluginsTrust() {
  return (
    <FormSection plain>
      <Callout tone="warning">Plugins run with cmd's full access to your Mac. Install ones you trust.</Callout>
    </FormSection>
  );
}

export interface PluginsPageProps {
  ctx: RowContext;
  /** The plugin a link asked for (cmd://plugin/<id>); the slot brings its row into view. */
  focus?: string;
  /** Stories and tests: stand-ins for the core's plugins.* methods. */
  api?: PluginsApi;
  /** Stories: the install confirmation open for an index entry, Install pressed when `press`. */
  initialInstall?: { id: string; press?: boolean };
}

export function PluginsPage({ ctx, focus, api = livePluginsApi, initialInstall }: PluginsPageProps) {
  const state = usePlugins(api);
  return (
    <>
      <PluginsArea
        state={state}
        api={state.version}
        confirm={(o) => cmd.confirm(o)}
        menu={(items) => void showContextMenu(items)}
        openUrl={(url) => cmd.openPath(url, { from: "user" })}
        reveal={(p) => cmd.revealPath(p)}
        focus={focus}
        initialInstall={initialInstall}
      />
      <PluginSettings ctx={ctx} />
    </>
  );
}
