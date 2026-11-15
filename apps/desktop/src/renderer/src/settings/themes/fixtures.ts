// Stand-ins for the Themes section's stories and tests (Settings → Appearance): theme files in every
// state, a community index of themes, and a ThemesApi over them that answers like the core
// (installs take a moment, or never finish, or fail with the store's words).

import { themePreview, type ThemeData, type ThemeEntry, type ThemeRegistryList, type UserTheme } from "@cmd/protocol";
import "@cmd/ui/themes/builtin";
import { themeFor } from "@cmd/ui/themes";
import type { ThemesApi } from "./themes.ts";

const DAY = 24 * 60 * 60 * 1000;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A built-in theme's colours under another id and title: a community theme as its file would be. */
const like = (builtin: string, id: string, title: string): ThemeData => ({ ...(themeFor(builtin)! as ThemeData), id, title });

const THEMES = {
  harbor: like("tokyo-night", "mira.harbor", "Harbor"),
  paper: like("github-light", "ola.paper", "Paper"),
  ember: like("gruvbox-dark", "kai.ember", "Ember"),
  tide: like("everforest-light", "jan.low-tide", "Sunrise Over the Harbour at Low Tide"),
  flash: like("dracula", "evil.flash", "Flash"),
};

const themeEntry = (t: ThemeData, author: string, description: string, version = "1.0.0"): ThemeEntry => ({
  id: t.id,
  title: t.title,
  author,
  description,
  appearance: t.appearance,
  repo: `https://github.com/${author.toLowerCase()}/cmd-${t.id.split(".")[1]}`,
  version,
  asset: `https://github.com/${author.toLowerCase()}/cmd-${t.id.split(".")[1]}/releases/download/v${version}/${t.id}.json`,
  sha256: "e".repeat(64),
  preview: themePreview(t),
});

export const themeEntries: ThemeEntry[] = [
  themeEntry(THEMES.harbor, "Mira", "Deep blues for long nights, with a warm accent."),
  themeEntry(THEMES.paper, "Ola", "Black on white, like a printed page.", "2.1.0"),
  themeEntry(THEMES.ember, "Kai", "Warm browns and a glowing orange accent."),
  themeEntry(THEMES.tide, "Jan", "Soft greens and sand, for mornings by the water."),
  themeEntry(THEMES.flash, "Evil", "Bright colours that change every minute."),
];
export const themeBlocked = [{ kind: "theme" as const, id: "evil.flash", reason: "It flashes, which can trigger seizures." }];

export const userThemes: Record<"harbor" | "broken" | "blocked" | "paper", UserTheme> = {
  harbor: { id: "mira.harbor", path: "/Users/you/.cmd/themes/mira.harbor.json", theme: THEMES.harbor },
  paper: { id: "ola.paper", path: "/Users/you/.cmd/themes/ola.paper.json", theme: THEMES.paper },
  broken: { id: "my-theme", path: "/Users/you/.cmd/themes/my-theme.json", error: "It isn't a theme cmd can use: colors.bg: must be a colour like \"#1e1e2e\" (or \"#1e1e2e80\" with alpha)." },
  blocked: { id: "evil.flash", path: "/Users/you/.cmd/themes/evil.flash.json", theme: THEMES.flash, blocked: "It flashes, which can trigger seizures." },
};

export const themeRegistry = (o: Partial<ThemeRegistryList> = {}): ThemeRegistryList => ({ url: "https://raw.githubusercontent.com/janoelze/cmd-community/main/index.json", entries: themeEntries, blocked: themeBlocked, fetchedAt: Date.now() - 2 * 60 * 60 * 1000, ...o });
export const themesOffline = (): ThemeRegistryList => themeRegistry({ fetchedAt: Date.now() - 3 * DAY, error: "Couldn't reach raw.githubusercontent.com. Check your connection and try again." });

/** A ThemesApi over these: `install` takes `installMs` (Infinity: never finishes) or fails with `installError`. */
export function fakeThemesApi(o: { installed?: UserTheme[]; registry?: ThemeRegistryList; installMs?: number; installError?: string } = {}): ThemesApi {
  let list = [...(o.installed ?? [])];
  const listeners = new Set<(t: UserTheme[]) => void>();
  const changed = () => listeners.forEach((fn) => fn(list));
  return {
    list: async () => ({ home: "/Users/you/.cmd/themes", themes: list }),
    registry: async () => o.registry ?? themeRegistry({ entries: [], blocked: [] }),
    async install(spec) {
      if (o.installMs === Infinity) return new Promise(() => {});
      await wait(o.installMs ?? 400);
      if (o.installError) throw new Error(o.installError);
      const t = Object.values(THEMES).find((x) => "id" in spec && x.id === spec.id)!;
      const u: UserTheme = { id: t.id, path: `/Users/you/.cmd/themes/${t.id}.json`, theme: t };
      list = [...list, u];
      changed();
      return u;
    },
    async uninstall(id) {
      await wait(200);
      list = list.filter((t) => t.id !== id);
      changed();
    },
    onChanged(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
