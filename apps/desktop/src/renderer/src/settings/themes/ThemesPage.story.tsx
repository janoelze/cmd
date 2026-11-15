// Settings → Appearance's theming over stand-ins for the core (fixtures.ts): Appearance and the
// Dock icon, then the gallery (yours in every state: in use, broken, blocked; the built-in ones;
// the community's to install), offline, empty, a missing link and a failed install. Pressing a card and
// switching Appearance work in the story, as theme.dark, theme.light and theme.appearance would.
import { FormRow, Segmented, Switch } from "@cmd/ui";
import { useState, type ReactNode } from "react";
import { ThemesSection } from "./ThemesPage.tsx";
import { fakeThemesApi, themeRegistry, themesOffline, userThemes } from "./fixtures.ts";
import type { ThemesApi } from "./themes.ts";

type Appearance = "auto" | "dark" | "light";

/** A Settings page's column (the window at its default size, less the sidebar). */
function Page({ api: make, focus, width = 580, install, look = "dark" }: { api: () => ThemesApi; focus?: string; width?: number; install?: string; look?: Appearance }): ReactNode {
  const [api] = useState(make);
  const [chosen, setChosen] = useState({ dark: "mira.harbor", light: "light" });
  const [appearance, setAppearance] = useState<Appearance>(look);
  const [dock, setDock] = useState(true);
  const rows = [
    <FormRow key="a" title="Appearance" description="Dark, light, or follow the system.">
      <Segmented value={appearance} options={["auto", "dark", "light"]} labels={{ auto: "Auto", dark: "Dark", light: "Light" }} onChange={setAppearance} />
    </FormRow>,
    <FormRow key="d" title="Themed Dock icon" description="The Dock icon in the theme's colours.">
      <Switch checked={dock} onChange={setDock} label="Themed Dock icon" />
    </FormRow>,
  ];
  return (
    <div style={{ width, padding: "var(--space-5)", background: "var(--bg)" }}>
      <ThemesSection api={api} rows={rows} appearance={appearance} chosen={chosen} focus={focus} initialInstall={install ? { id: install } : undefined} onUse={(a, id) => setChosen((c) => ({ ...c, [a]: id }))} />
    </div>
  );
}

const all = () => fakeThemesApi({ installed: [userThemes.harbor, userThemes.paper, userThemes.broken, userThemes.blocked], registry: themeRegistry() });

/** Everything at once: yours in every state, the built-in ones, the community's (one already yours, one blocked). */
export const Default = () => <Page api={all} />;
/** Light appearance: the gallery shows the light themes. */
export const Light = () => <Page api={all} look="light" />;
/** The window at its smallest (700 wide, less the sidebar): two columns. */
export const Narrow = () => <Page api={all} width={440} />;
/** Nothing installed and nobody has shared a theme yet. */
export const Empty = () => <Page api={() => fakeThemesApi()} />;
/** Offline: what the index listed last time, and a way to try again. */
export const Offline = () => <Page api={() => fakeThemesApi({ registry: themesOffline() })} />;
/** A cmd://theme link to a theme nobody shared. */
export const Missing = () => <Page api={() => fakeThemesApi({ registry: themeRegistry() })} focus="nobody.nothing" />;
/** A cmd://theme link to a light theme while the gallery shows dark: it turns to Light. */
export const LinkedLight = () => <Page api={() => fakeThemesApi({ registry: themeRegistry() })} focus="jan.low-tide" />;
/** An install that fails, with the store's words on the card. */
export const InstallFails = () => <Page api={() => fakeThemesApi({ registry: themeRegistry(), installMs: 0, installError: "The download of Ember doesn't match the community list, so it wasn't installed." })} install="kai.ember" />;
