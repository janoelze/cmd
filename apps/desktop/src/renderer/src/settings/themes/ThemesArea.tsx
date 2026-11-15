// The themes in Settings → Appearance (docs/62-themes.md, docs/63 5.4), under Appearance: one
// gallery of swatch cards for one appearance at a time (Dark or Light, the segment beside the
// title): yours, the built-in themes, then the community's you don't have yet, each with Install
// (no confirmation: a theme is data, but it is always the person's press). Pressing a card makes it
// the theme for its appearance (theme.dark or theme.light), and the one in use is ringed. Yours say
// Installed and have a menu to show or uninstall them; a broken or blocked one says why. The search
// looks through both appearances. Offline, it lists what the index last held. Cards carry
// entryProps(id), so cmd://theme/<id> lands on one (and the gallery turns to that theme's appearance).

import { Badge, Button, FormActions, FormRow, FormSection, Icon, IconButton, Inline, SearchField, Segmented, Spinner, ThemeCard, ThemeGrid, type ThemePreviewColors } from "@cmd/ui";
import { useThemes } from "@cmd/ui/themes";
import { blockedBy, BUILTIN_THEME_IDS, themePreview, type ThemeData, type ThemeEntry, type UserTheme } from "@cmd/protocol";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { entryProps } from "../useFocusEntry.ts";
import { ago, matchesQuery } from "../catalog.ts";
import type { ThemesState } from "./themes.ts";
import "./themes.css";

type Look = "dark" | "light";
const LOOK = { dark: "Dark", light: "Light" } as const;

export interface ThemesAreaProps {
  state: ThemesState;
  /** The theme.dark and theme.light settings now. */
  chosen: { dark: string; light: string };
  /** theme.appearance: the gallery opens on it (auto: the system's), and turns when it changes. */
  appearance?: "auto" | Look;
  /** Make a theme the one for its appearance (theme.dark or theme.light). */
  onUse: (appearance: Look, id: string) => void;
  confirm: (o: { message: string; detail?: string; confirm: string }) => Promise<boolean>;
  menu: (items: ({ label: string; run: () => void; enabled?: boolean } | "-")[]) => void;
  reveal?: (path: string) => void;
  onInstalled?: (title: string) => void;
  /** A theme a cmd://theme/<id> link asked for: its Install is the primary button, and a missing one is said. */
  focus?: string;
  /** Stories: Install pressed on this index entry once the index is there. */
  initialInstall?: { id: string };
}

const previewOf = (t: ThemeData): ThemePreviewColors => ({ ...themePreview(t), chrome: t.colors.bg });
const systemLook = (): Look => (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
const lookOf = (a: ThemesAreaProps["appearance"]): Look => (a === "dark" || a === "light" ? a : systemLook());

export function ThemesArea({ state, chosen, appearance, onUse, confirm, menu, reveal, onInstalled, focus, initialInstall }: ThemesAreaProps) {
  const [query, setQuery] = useState("");
  const { themes, registry } = state;
  const builtin = useThemes().filter((t) => BUILTIN_THEME_IDS.includes(t.id)) as ThemeData[];
  const have = new Map((themes ?? []).map((t) => [t.id, t]));
  const [look, setLook] = useState<Look>(() => lookOf(appearance));

  // The appearance chosen above turns the gallery to it.
  const seen = useRef(appearance);
  useEffect(() => {
    if (seen.current !== appearance) setLook(lookOf(appearance));
    seen.current = appearance;
  }, [appearance]);
  // A linked theme's appearance, once it is known (the index may still be loading).
  const linked = focus && (builtin.find((t) => t.id === focus)?.appearance ?? have.get(focus)?.theme?.appearance ?? registry?.entries.find((e) => e.id === focus)?.appearance);
  const turned = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!linked || turned.current === focus) return;
    turned.current = focus;
    setLook(linked);
  }, [linked, focus]);

  const pressed = useRef(false);
  useEffect(() => {
    const e = initialInstall && registry?.entries.find((x) => x.id === initialInstall.id);
    if (!e || pressed.current) return;
    pressed.current = true;
    void state.install(e.id);
  }, [registry]); // eslint-disable-line react-hooks/exhaustive-deps

  // One gallery: yours, the built-in ones, then the community's you don't have. A search looks
  // through both appearances (each card then says which); without one, the chosen appearance's.
  const shows = (a: Look | undefined, words: (string | undefined)[]) => (query ? matchesQuery(words, query) : !a || a === look);
  const mine = (themes ?? []).filter((t) => shows(t.theme?.appearance, [t.theme?.title, t.id]));
  const ours = builtin.filter((t) => shows(t.appearance, [t.title, t.id, LOOK[t.appearance]]));
  const community = (registry?.entries ?? []).filter((e) => !have.has(e.id) && shows(e.appearance, [e.title, e.id, e.author, e.description, LOOK[e.appearance]]));
  const missing = !!focus && !!registry && !registry.error && !registry.entries.some((e) => e.id === focus) && !have.has(focus) && !BUILTIN_THEME_IDS.includes(focus);

  const uninstall = async (t: UserTheme) => {
    const title = t.theme?.title ?? t.id;
    const inUse = t.theme && chosen[t.theme.appearance] === t.id;
    const ok = await confirm({ message: `Uninstall ${title}?`, detail: inUse ? `Its file is deleted, and cmd goes back to the ${LOOK[t.theme!.appearance]} theme.` : "Its file is deleted.", confirm: "Uninstall" });
    if (ok) await state.uninstall(t.id);
  };
  const more = (t: UserTheme) =>
    menu([
      { label: "Show in Finder", run: () => reveal?.(t.path), enabled: !!reveal },
      "-",
      { label: "Uninstall…", run: () => void uninstall(t) },
    ]);
  const install = async (e: ThemeEntry) => {
    if (await state.install(e.id)) onInstalled?.(e.title);
  };
  /** A usable theme's card props: ringed when in use, pressed to use it. */
  const pick = (t: ThemeData) => ({ selected: chosen[t.appearance] === t.id, onSelect: () => onUse(t.appearance, t.id) });
  const installed = <Badge size="sm">Installed</Badge>;
  /** In a search, every card says which appearance it is. */
  const lookBadge = (a: Look | undefined) => (query && a ? <Badge size="sm">{LOOK[a]}</Badge> : undefined);
  const status = (title: string, icon: "warning" | "wifi-slash" | null, description?: ReactNode, action?: ReactNode) => (
    <FormRow lead={icon ? <Icon name={icon} size={18} /> : undefined} title={title} description={description}>
      {action}
    </FormRow>
  );
  const head = (
    <>
      <SearchField size="sm" value={query} onChange={setQuery} placeholder="Search themes" />
      <Segmented size="sm" value={look} options={["dark", "light"]} labels={LOOK} onChange={(v) => (setLook(v), setQuery(""))} label="Show themes for" />
    </>
  );
  const problems = [
    missing && status(`The community has no theme “${focus}”.`, "warning"),
    registry?.error &&
      status(
        "Couldn't reach the community themes.",
        "wifi-slash",
        registry.entries.length && registry.fetchedAt ? `These are the ones listed ${ago(registry.fetchedAt)}.` : "Check your connection and try again.",
        <Button size="sm" busy={state.reading} onClick={state.refresh}>
          Try Again
        </Button>,
      ),
  ].filter(Boolean);
  const empty = query && !mine.length && !ours.length && !community.length;

  return (
    <>
      <FormSection title="Themes" aside={<span className="themes-head">{head}</span>} plain>
        {problems.length > 0 && <FormSection>{problems}</FormSection>}
        {empty ? (
          <FormSection>{status(`No theme matches “${query}”`, null)}</FormSection>
        ) : (
          <ThemeGrid pick={query ? "Theme" : `${LOOK[look]} theme`}>
            {mine.map((t) => {
              const why = t.blocked ?? t.error;
              const usable = !why && t.theme;
              return (
                <ThemeCard
                  key={t.id}
                  {...entryProps(t.id)}
                  colors={t.theme ? previewOf(t.theme) : null}
                  title={t.theme?.title ?? t.id}
                  badge={
                    why ? (
                      <Badge size="sm" tone="danger">
                        {t.blocked ? "Blocked" : "Can't Use"}
                      </Badge>
                    ) : (
                      installed
                    )
                  }
                  meta={!why && lookBadge(t.theme?.appearance)}
                  note={state.errors[t.id] ?? why}
                  noteTone="danger"
                  dim={!!why}
                  {...(usable ? pick(usable) : {})}
                  menu={state.busy[t.id] ? <Spinner label="Uninstalling" /> : <IconButton icon="dots-three" size="sm" label="More" onClick={() => more(t)} />}
                />
              );
            })}
            {ours.map((t) => (
              <ThemeCard key={t.id} {...entryProps(t.id)} colors={previewOf(t)} title={t.title} badge={lookBadge(t.appearance)} {...pick(t)} />
            ))}
            {registry &&
              community.map((e) => {
                const block = blockedBy(registry, e.id, e.version, "theme")?.reason;
                const error = state.errors[e.id];
                return (
                  <ThemeCard
                    key={e.id}
                    {...entryProps(e.id)}
                    colors={e.preview}
                    title={e.title}
                    meta={e.author}
                    note={block ?? error ?? e.description}
                    noteTone={block || error ? "danger" : "dim"}
                    dim={!!block}
                    badge={
                      block ? (
                        <Badge size="sm" tone="danger">
                          Unavailable
                        </Badge>
                      ) : (
                        lookBadge(e.appearance)
                      )
                    }
                    action={
                      !block && (
                        <Button size="sm" variant={e.id === focus ? "primary" : undefined} busy={state.busy[e.id] === "installing"} onClick={() => void install(e)}>
                          Install
                        </Button>
                      )
                    }
                  />
                );
              })}
          </ThemeGrid>
        )}
      </FormSection>
      <FormActions
        hint={
          registry === null ? (
            <Inline gap={1.5}>
              <Spinner size={11} />
              Reading the community themes…
            </Inline>
          ) : registry.entries.length || registry.error ? (
            `Community themes only change colours.${registry.fetchedAt ? ` Updated ${ago(registry.fetchedAt)}.` : ""}`
          ) : (
            <>
              No community themes yet. Share yours: check it with <code>cmd theme validate</code>.
            </>
          )
        }
      >
        <Button icon="arrow-clockwise" busy={state.reading} onClick={state.refresh}>
          Check for New Themes
        </Button>
      </FormActions>
    </>
  );
}
