// The themes in Settings → Appearance: yours (themes.list), what the community index offers
// (themes.registry), and what is being done to them (install, uninstall). Behind a small ThemesApi
// so stories and tests drive the Themes section with stand-ins; liveThemesApi is the core's
// themes.* methods, each asked for with `has` first (an older core answers as if it had none).

import { useCallback, useEffect, useRef, useState } from "react";
import type { CoreEvent, ThemeRegistryList, UserTheme } from "@cmd/protocol";
import { cmd } from "../../lib/bridge.ts";

export type ThemeInstallSpec = { id: string } | { path: string } | { url: string; sha256: string };

/** What the Themes section needs from the core. */
export interface ThemesApi {
  list(): Promise<{ home: string | null; themes: UserTheme[] }>;
  registry(refresh?: boolean): Promise<ThemeRegistryList>;
  install(spec: ThemeInstallSpec): Promise<UserTheme>;
  uninstall(id: string): Promise<void>;
  /** Themes changed elsewhere (a file saved by hand, the CLI): every one. Returns the unsubscribe. */
  onChanged(fn: (themes: UserTheme[]) => void): () => void;
}

const unavailable = () => Promise.reject(new Error("This version of cmd can't install themes yet."));
const EMPTY: ThemeRegistryList = { url: "", entries: [], blocked: [], fetchedAt: null };

/** The core's themes.* methods. */
export const liveThemesApi: ThemesApi = {
  list: () => (cmd.has("themes.list") ? cmd.call("themes.list", {}) : Promise.resolve({ home: null, themes: [] })),
  registry: (refresh) => (cmd.has("themes.registry") ? cmd.call("themes.registry", refresh ? { refresh } : {}) : Promise.resolve(EMPTY)),
  install: (spec) => (cmd.has("themes.install") ? cmd.call("themes.install", spec) : unavailable()),
  uninstall: (id) => (cmd.has("themes.uninstall") ? cmd.call("themes.uninstall", { id }).then(() => {}) : unavailable()),
  onChanged: (fn) => cmd.onEvent((e: CoreEvent) => e.type === "themes.changed" && fn(e.themes)),
};

export interface ThemesState {
  /** Null until themes.list answered. */
  themes: UserTheme[] | null;
  /** Where your theme files are (null: a core without one). */
  home: string | null;
  registry: ThemeRegistryList | null;
  /** The index is being read. */
  reading: boolean;
  busy: Record<string, "installing" | "uninstalling">;
  /** The last action's failure, per theme id. */
  errors: Record<string, string>;
  refresh(): void;
  install(id: string): Promise<boolean>;
  uninstall(id: string): Promise<boolean>;
  dismiss(id: string): void;
}

/** The Themes section's state over a ThemesApi: loaded on mount, kept current by themes.changed and after each action. */
export function useThemeStore(api: ThemesApi = liveThemesApi): ThemesState {
  const [themes, setThemes] = useState<UserTheme[] | null>(null);
  const [home, setHome] = useState<string | null>(null);
  const [registry, setRegistry] = useState<ThemeRegistryList | null>(null);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState<ThemesState["busy"]>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const live = useRef(true);

  const load = useCallback(() => {
    void api.list().then(
      (l) => live.current && (setThemes(l.themes), setHome(l.home)),
      () => live.current && setThemes([]),
    );
  }, [api]);
  const read = useCallback(
    (refresh?: boolean) => {
      setReading(true);
      void api
        .registry(refresh)
        .then(
          (r) => live.current && setRegistry(r),
          (e: Error) => live.current && setRegistry((r) => ({ ...(r ?? EMPTY), error: e.message })),
        )
        .finally(() => live.current && setReading(false));
    },
    [api],
  );
  useEffect(() => {
    live.current = true;
    load();
    read();
    const off = api.onChanged((t) => live.current && setThemes(t));
    return () => {
      live.current = false;
      off();
    };
  }, [api, load, read]);

  const act = useCallback(
    async (id: string, what: "installing" | "uninstalling", run: () => Promise<unknown>): Promise<boolean> => {
      setBusy((b) => ({ ...b, [id]: what }));
      setErrors(({ [id]: _, ...rest }) => rest);
      try {
        await run();
        return true;
      } catch (e) {
        if (live.current) setErrors((x) => ({ ...x, [id]: (e as Error).message }));
        return false;
      } finally {
        if (live.current) {
          setBusy(({ [id]: _, ...rest }) => rest);
          load();
        }
      }
    },
    [load],
  );

  return {
    themes,
    home,
    registry,
    reading,
    busy,
    errors,
    refresh: () => read(true),
    install: (id) => act(id, "installing", () => api.install({ id })),
    uninstall: (id) => act(id, "uninstalling", () => api.uninstall(id)),
    dismiss: (id) => setErrors(({ [id]: _, ...rest }) => rest),
  };
}

/** Every word of the query in one of the words (any case). */
export function matchesQuery(words: (string | undefined)[], query: string): boolean {
  const hay = words.filter(Boolean).join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
}

/** "2 h ago": when the index was read, short. */
export function ago(t: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400);
  return d === 1 ? "yesterday" : `${d} days ago`;
}
