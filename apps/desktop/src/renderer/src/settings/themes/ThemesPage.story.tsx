// Settings → Appearance's themes over stand-ins for the core (fixtures.ts): the built-in ones, yours
// in every state (in use, to use, broken, blocked), the community's as cards, offline, empty, and
// one installing. Use for Dark or Light works in the story, as theme.dark and theme.light would.
import { useState, type ReactNode } from "react";
import { ThemesSection } from "./ThemesPage.tsx";
import { fakeThemesApi, themeRegistry, themesOffline, userThemes } from "./fixtures.ts";
import type { ThemesApi } from "./themes.ts";

/** A Settings page's column (the window at its default size, less the sidebar). */
function Page({ api: make, focus, width = 620, install }: { api: () => ThemesApi; focus?: string; width?: number; install?: string }): ReactNode {
  const [api] = useState(make);
  const [chosen, setChosen] = useState({ dark: "mira.harbor", light: "light" });
  return (
    <div style={{ width, padding: "var(--space-5)", background: "var(--bg)" }}>
      <ThemesSection api={api} chosen={chosen} focus={focus} initialInstall={install ? { id: install } : undefined} onUse={(a, id) => setChosen((c) => ({ ...c, [a]: id }))} />
    </div>
  );
}

const all = () => fakeThemesApi({ installed: [userThemes.harbor, userThemes.paper, userThemes.broken, userThemes.blocked], registry: themeRegistry() });

/** Everything at once: yours in every state, the community's with one installed and one blocked. */
export const Default = () => <Page api={all} />;
/** The window at its smallest: the cards in one column. */
export const Narrow = () => <Page api={all} width={500} />;
/** Nothing installed and nobody has shared a theme yet. */
export const Empty = () => <Page api={() => fakeThemesApi()} />;
/** Offline: what the index listed last time, and a way to try again. */
export const Offline = () => <Page api={() => fakeThemesApi({ registry: themesOffline() })} />;
/** A cmd://theme link to a theme nobody shared. */
export const Missing = () => <Page api={() => fakeThemesApi({ registry: themeRegistry() })} focus="nobody.nothing" />;
/** An install that fails, with the store's words on the card. */
export const InstallFails = () => <Page api={() => fakeThemesApi({ registry: themeRegistry(), installMs: 0, installError: "The download of Ember doesn't match the community list, so it wasn't installed." })} install="kai.ember" />;
