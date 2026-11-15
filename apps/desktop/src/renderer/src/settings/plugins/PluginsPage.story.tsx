// Settings → Plugins as the Settings window draws it (the warning, the Use plugins switch, then
// the page), over stand-ins for the core (fixtures.ts) in each state: plugins in every state with
// a loaded community, nothing installed yet, offline with what the index last held, unreachable,
// the install confirmation, and the window at its smallest.

import { DEFAULT_SETTINGS } from "@cmd/protocol";
import { FormSection, Page, TitleBand, View } from "@cmd/ui";
import type { ReactNode } from "react";
import { SettingRow, type RowContext } from "../SettingsWindow.tsx";
import { fakeApi, offline, plugins, registry } from "./fixtures.ts";
import { PluginsPage, PluginsTrust, type PluginsPageProps } from "./PluginsPage.tsx";

const noop = () => {};
const ctx: RowContext = { snap: { settings: DEFAULT_SETTINGS, overrides: [], errors: [], path: "" }, secrets: null, save: noop, reset: noop, saveSecret: noop };

/** The page beside the Settings sidebar: 860 wide less the sidebar's 220 by default, 700 less it at the smallest. */
function Settings({ width = 640, height = 1900, ...p }: Omit<PluginsPageProps, "ctx"> & { width?: number; height?: number }): ReactNode {
  return (
    <div style={{ width, height, display: "flex" }}>
      <View inset toolbar={<TitleBand title="Plugins" />}>
        <Page>
          <div>
            <PluginsTrust />
            <FormSection title="Plugins">
              <SettingRow k="plugins.enabled" ctx={ctx} />
            </FormSection>
            <PluginsPage ctx={ctx} {...p} />
          </div>
        </Page>
      </View>
    </div>
  );
}

const everything = [plugins.timer, plugins.nowplaying, { ...plugins.pomodoro, update: { version: "1.2.0", permissions: [] } }, plugins.linked, plugins.broken, plugins.old, plugins.off, plugins.blocked];

/** Included, installed in every state (an update, linked, failed, made for an older cmd, off, blocked), and the community: installable, installed, needing a newer cmd, unavailable. */
export const Loaded = () => <Settings api={fakeApi({ installed: everything, registry: registry() })} />;
/** A first look: only the included plugins, and a community with nothing in it yet. */
export const Empty = () => <Settings height={720} api={fakeApi({ installed: [plugins.timer, plugins.nowplaying], registry: registry({ entries: [], blocked: [] }) })} />;
/** Offline: the community as the index last listed it, three days ago. */
export const Offline = () => <Settings api={fakeApi({ installed: [plugins.timer, plugins.nowplaying], registry: offline() })} />;
/** The index never answered: nothing to list. */
export const Unreachable = () => <Settings height={720} api={fakeApi({ installed: [plugins.timer, plugins.nowplaying], registry: { url: "", entries: [], blocked: [], fetchedAt: null, error: "Couldn't reach raw.githubusercontent.com." } })} />;
/** A cmd://plugin link's plugin: its Install is the primary button, its confirmation open. */
export const Install = () => <Settings height={900} focus="mira.linear" initialInstall={{ id: "mira.linear" }} api={fakeApi({ installed: [plugins.timer, plugins.nowplaying], registry: registry() })} />;
/** The Settings window at its smallest (700 wide): the rows wrap, nothing is cut. */
export const Smallest = () => <Settings width={480} api={fakeApi({ installed: everything, registry: registry() })} />;
/** Use plugins off: installed plugins stay listed and say they're off; included ones keep running. */
export const Off = () => <Settings height={800} api={fakeApi({ enabled: false, installed: [plugins.timer, plugins.nowplaying, { ...plugins.pomodoro, state: "disabled" }, { ...plugins.linked, state: "disabled" }], registry: registry() })} />;
/** The community read: one to update, the rest installable, needing a newer cmd, or unavailable with the reason. */
export const Community = () => <Settings api={fakeApi({ installed: [{ ...plugins.pomodoro, update: { version: "1.2.0", permissions: [] } }], registry: registry() })} />;
