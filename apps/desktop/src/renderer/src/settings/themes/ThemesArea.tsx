// The themes in Settings → Appearance (docs/62-themes.md, docs/63 5.4), after the Theme section's
// popups: one list in three groups. Built In (the kit's themes, BUILTIN_THEME_IDS), Installed
// (your theme files, each with its preview and a menu to show or uninstall it; a broken or blocked
// one says why) and Browse Community (the index's themes matching the search, as cards with a
// preview, Install, and once installed Use for Dark or Light). Every row offers Use for Dark or
// Light, or says In Use: the same theme.dark and theme.light the popups above set, so the two stay
// in step. A theme is data: Install needs no confirmation, but it is always the person's press.
// Offline, it lists what the index last held. Rows carry entryProps(id), so cmd://theme/<id> lands on one.

import { Badge, Button, Callout, EmptyState, FormActions, FormRow, FormSection, IconButton, SearchField, Spinner, ThemePreview, type ThemePreviewColors } from "@cmd/ui";
import { useThemes } from "@cmd/ui/themes";
import { blockedBy, BUILTIN_THEME_IDS, PREVIEW_COLOR_NAMES, themePreview, type ThemeData, type ThemeEntry, type UserTheme } from "@cmd/protocol";
import { useEffect, useRef, useState } from "react";
import { entryProps } from "../useFocusEntry.ts";
import { ago, matchesQuery } from "../catalog.ts";
import type { ThemesState } from "./themes.ts";
import "./themes.css";

const LOOK = { dark: "Dark", light: "Light" } as const;

export interface ThemesAreaProps {
  state: ThemesState;
  /** The community search, from outside (the Library's field); absent, the section has its own. */
  query?: string;
  /** The theme.dark and theme.light settings now. */
  chosen: { dark: string; light: string };
  /** Make a theme the one for its appearance (theme.dark or theme.light). */
  onUse: (appearance: "dark" | "light", id: string) => void;
  confirm: (o: { message: string; detail?: string; confirm: string }) => Promise<boolean>;
  menu: (items: ({ label: string; run: () => void; enabled?: boolean } | "-")[]) => void;
  reveal?: (path: string) => void;
  /** The Library's (it lists no built-in themes); unused here. */
  openAppearance?: () => void;
  onInstalled?: (title: string) => void;
  /** A theme a cmd://theme/<id> link asked for: its Install is the primary button, and a missing one is said. */
  focus?: string;
  /** Stories: Install pressed on this index entry once the index is there. */
  initialInstall?: { id: string };
}

const previewOf = (t: ThemeData): ThemePreviewColors => ({ ...themePreview(t), chrome: t.colors.bg });

export function ThemesArea({ state, query: outside, chosen, onUse, confirm, menu, reveal, onInstalled, focus, initialInstall }: ThemesAreaProps) {
  const [own, setOwn] = useState("");
  const query = outside ?? own;
  const { themes, registry } = state;
  const builtin = useThemes().filter((t) => BUILTIN_THEME_IDS.includes(t.id)) as ThemeData[];
  const have = new Map((themes ?? []).map((t) => [t.id, t]));
  const community = (registry?.entries ?? []).filter((e) => matchesQuery([e.title, e.id, e.author, e.description, LOOK[e.appearance]], query));
  const missing = !!focus && !!registry && !registry.error && !registry.entries.some((e) => e.id === focus) && !have.has(focus) && !BUILTIN_THEME_IDS.includes(focus);

  const pressed = useRef(false);
  useEffect(() => {
    const e = initialInstall && registry?.entries.find((x) => x.id === initialInstall.id);
    if (!e || pressed.current) return;
    pressed.current = true;
    void state.install(e.id);
  }, [registry]); // eslint-disable-line react-hooks/exhaustive-deps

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
  /** Use for Dark or Light, or In Use: what a usable theme offers. */
  const use = (t: ThemeData) =>
    chosen[t.appearance] === t.id ? (
      <Badge size="sm" tone="success">
        In Use
      </Badge>
    ) : (
      <Button size="sm" onClick={() => onUse(t.appearance, t.id)}>
        Use for {LOOK[t.appearance]}
      </Button>
    );
  const look = (t: ThemeData) => <Badge size="sm">{LOOK[t.appearance]}</Badge>;

  return (
    <>
      <FormSection title="Built In">
        {builtin.map((t) => (
          <FormRow key={t.id} compact {...entryProps(t.id)} lead={<ThemePreview size="sm" colors={previewOf(t)} />} title={t.title} accessory={look(t)}>
            {use(t)}
          </FormRow>
        ))}
      </FormSection>

      <FormSection title="Installed">
        {themes === null ? (
          <div className="themes-loading">
            <Spinner label="Loading themes" />
          </div>
        ) : themes.length ? (
          themes.map((t) => {
            const why = t.blocked ?? t.error;
            return (
              <FormRow
                key={t.id}
                compact
                {...entryProps(t.id)}
                data-dim={why ? "" : undefined}
                lead={t.theme ? <ThemePreview size="sm" colors={previewOf(t.theme)} /> : <span className="themes-blank" />}
                title={t.theme?.title ?? t.id}
                accessory={
                  <>
                    {t.theme && look(t.theme)}
                    {why && (
                      <Badge size="sm" tone="danger">
                        {t.blocked ? "Blocked" : "Can't Use"}
                      </Badge>
                    )}
                  </>
                }
                description={why}
                note={state.errors[t.id]}
                noteTone="danger"
              >
                {state.busy[t.id] ? <Spinner label="Uninstalling" /> : !why && t.theme && use(t.theme)}
                <IconButton icon="dots-three" size="sm" label="More" onClick={() => more(t)} />
              </FormRow>
            );
          })
        ) : (
          <EmptyState compact>Themes you install show here. Find some under Browse Community.</EmptyState>
        )}
      </FormSection>

      <FormSection title="Browse Community" aside={registry?.fetchedAt ? `Updated ${ago(registry.fetchedAt)}` : undefined} plain>
        <div className="themes-community">
          {outside === undefined && <SearchField value={own} onChange={setOwn} placeholder="Search community themes" fill />}
          {registry?.error && (
            <Callout
              tone={registry.entries.length ? "warning" : "danger"}
              actions={
                <Button size="sm" busy={state.reading} onClick={state.refresh}>
                  Try Again
                </Button>
              }
            >
              {registry.entries.length && registry.fetchedAt ? `Couldn't check for new themes, so these are the ones listed ${ago(registry.fetchedAt)}.` : `Couldn't load community themes. ${registry.error}`}
            </Callout>
          )}
          {missing && <Callout tone="warning">There's no community theme “{focus}”.</Callout>}
          {registry === null ? (
            <div className="themes-loading">
              <Spinner label="Loading community themes" />
            </div>
          ) : community.length ? (
            <div className="themes-grid">
              {community.map((e) => {
                const mine = have.get(e.id);
                const block = blockedBy(registry, e.id, e.version, "theme")?.reason;
                const error = state.errors[e.id];
                return (
                  <div key={e.id} className="themes-card" data-dim={block ? true : undefined} {...entryProps(e.id)}>
                    <ThemePreview size="lg" colors={e.preview} swatchNames={PREVIEW_COLOR_NAMES} label={`${e.title}, a ${e.appearance} theme`} />
                    <div className="themes-card-head">
                      <span className="themes-card-title" title={e.title}>
                        {e.title}
                      </span>
                      <Badge size="sm">{LOOK[e.appearance]}</Badge>
                    </div>
                    <span className="themes-card-meta">
                      {e.author} · {e.version}
                    </span>
                    <span className="themes-card-desc">{block ? `Unavailable: ${block}` : e.description}</span>
                    {error && (
                      <Callout compact tone="danger" onDismiss={() => state.dismiss(e.id)}>
                        {error}
                      </Callout>
                    )}
                    <div className="themes-card-end">
                      {block ? (
                        <Badge size="sm" tone="danger" tip={block}>
                          Unavailable
                        </Badge>
                      ) : mine?.theme && !mine.error && !mine.blocked ? (
                        use(mine.theme)
                      ) : (
                        <Button size="sm" variant={e.id === focus ? "primary" : undefined} busy={state.busy[e.id] === "installing"} onClick={() => void install(e)}>
                          Install
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : query && registry.entries.length ? (
            <EmptyState compact>No community theme matches “{query}”.</EmptyState>
          ) : !registry.error ? (
            <EmptyState compact icon="palette" title="No community themes yet">
              Themes people share show here. Check yours with <code>cmd theme validate</code> and share it.
            </EmptyState>
          ) : null}
        </div>
        <FormActions hint="Themes only change colours.">
          <Button icon="arrow-clockwise" busy={state.reading} onClick={state.refresh}>
            Check for New Themes
          </Button>
        </FormActions>
      </FormSection>
    </>
  );
}
