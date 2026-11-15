// Settings → Appearance's theming, live: the Theme section (Appearance and the Dock icon, the
// schema's rows), then the theme gallery and the community's themes (ThemesArea) over the core's
// themes (liveThemesApi). Pressing a card sets theme.dark or theme.light, which search still finds
// as their own rows. pages.tsx's ThemesPage slot renders this in place of the Theme section.

import type { ReactNode } from "react";
import { FormSection } from "@cmd/ui";
import { cmd } from "../../lib/bridge.ts";
import { showContextMenu } from "../../lib/context.ts";
import { ThemesArea } from "./ThemesArea.tsx";
import { liveThemesApi, useThemeStore, type ThemesApi } from "./themes.ts";

export interface ThemesSectionProps {
  /** The Theme section's rows (theme.appearance, theme.dockIcon). */
  rows?: ReactNode;
  /** theme.appearance now: the gallery shows its themes. */
  appearance?: "auto" | "dark" | "light";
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

export function ThemesSection({ rows, appearance, chosen, onUse, focus, api = liveThemesApi, initialInstall }: ThemesSectionProps) {
  const state = useThemeStore(api);
  return (
    <>
      {rows && <FormSection>{rows}</FormSection>}
      <ThemesArea
        state={state}
        chosen={chosen}
        appearance={appearance}
        onUse={onUse}
        confirm={(o) => cmd.confirm(o)}
        menu={(items) => void showContextMenu(items)}
        reveal={(p) => cmd.revealPath(p)}
        focus={focus}
        initialInstall={initialInstall}
      />
    </>
  );
}
