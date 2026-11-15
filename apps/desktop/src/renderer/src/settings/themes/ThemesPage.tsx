// Settings → Appearance's themes, live: the core's themes (liveThemesApi) and the theme.dark and
// theme.light settings the Theme section's popups show, so pressing Use and choosing in a popup
// are one change. The list itself is ThemesArea; pages.tsx's ThemesPage slot renders this.

import { cmd } from "../../lib/bridge.ts";
import { showContextMenu } from "../../lib/context.ts";
import { ThemesArea } from "./ThemesArea.tsx";
import { liveThemesApi, useThemeStore, type ThemesApi } from "./themes.ts";

export interface ThemesSectionProps {
  /** The theme.dark and theme.light settings now. */
  chosen: { dark: string; light: string };
  /** Set theme.dark or theme.light. */
  onUse: (appearance: "dark" | "light", id: string) => void;
  /** A theme a cmd://theme/<id> link asked for. */
  focus?: string;
  /** Stories and tests: stand-ins for the core's themes.* methods. */
  api?: ThemesApi;
  /** Stories: Install pressed on this community theme once the list is there. */
  initialInstall?: { id: string };
}

export function ThemesSection({ chosen, onUse, focus, api = liveThemesApi, initialInstall }: ThemesSectionProps) {
  const state = useThemeStore(api);
  return (
    <ThemesArea
      state={state}
      chosen={chosen}
      onUse={onUse}
      confirm={(o) => cmd.confirm(o)}
      menu={(items) => void showContextMenu(items)}
      reveal={(p) => cmd.revealPath(p)}
      focus={focus}
      initialInstall={initialInstall}
    />
  );
}
