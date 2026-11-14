// The Library's Themes area (docs/62-themes.md): Installed (your theme files, each with its
// preview, whether it is the one in use, Use for Dark or Light, and a menu to show or uninstall
// it; a broken or blocked one says why) with a note that the built-in themes are in Settings →
// Appearance, and Community (the index's themes matching the search, as cards with a preview,
// Install, and once installed Use for Dark or Light). A theme is data: Install needs no
// confirmation, but it is always the person's press. Offline, it lists what the index last held.

import { Badge, Button, Callout, EmptyState, IconButton, LinkButton, SectionHeading, Spinner, ThemePreview, type ThemePreviewColors } from "@cmd/ui";
import { blockedBy, PREVIEW_COLOR_NAMES, themePreview, type ThemeData, type ThemeEntry, type UserTheme } from "@cmd/protocol";
import { useEffect, useRef } from "react";
import { ago, matchesQuery } from "./plugins.ts";
import type { ThemesState } from "./themes.ts";

const LOOK = { dark: "Dark", light: "Light" } as const;

export interface ThemesAreaProps {
  state: ThemesState;
  query: string;
  /** The theme.dark and theme.light settings now. */
  chosen: { dark: string; light: string };
  /** Make a theme the one for its appearance (theme.dark or theme.light). */
  onUse: (appearance: "dark" | "light", id: string) => void;
  confirm: (o: { message: string; detail?: string; confirm: string }) => Promise<boolean>;
  menu: (items: ({ label: string; run: () => void; enabled?: boolean } | "-")[]) => void;
  reveal?: (path: string) => void;
  /** Settings → Appearance, where the built-in themes are. */
  openAppearance?: () => void;
  onInstalled?: (title: string) => void;
  /** A theme to bring into view (a cmd://theme/<id> link): its card is marked and its button focused. */
  focus?: string;
  /** Stories: Install pressed on this index entry once the index is there. */
  initialInstall?: { id: string };
}

const previewOf = (t: ThemeData): ThemePreviewColors => ({ ...themePreview(t), chrome: t.colors.bg });

export function ThemesArea({ state, query, chosen, onUse, confirm, menu, reveal, openAppearance, onInstalled, focus, initialInstall }: ThemesAreaProps) {
  const { themes, registry } = state;
  const have = new Map((themes ?? []).map((t) => [t.id, t]));
  const installed = (themes ?? []).filter((t) => matchesQuery([t.id, t.theme?.title], query));
  const community = (registry?.entries ?? []).filter((e) => matchesQuery([e.title, e.id, e.author, e.description, LOOK[e.appearance]], query));
  const focused = useRef<HTMLDivElement>(null);
  const missing = !!focus && !!registry && !registry.error && !registry.entries.some((e) => e.id === focus) && !have.has(focus);

  // A link's theme: into view once the index is there, its button focused (one press from installing).
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (!focus || shown.current === focus || !focused.current) return;
    shown.current = focus;
    focused.current.scrollIntoView({ block: "center" });
    focused.current.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
  }, [focus, registry, themes]);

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

  return (
    <>
      <section className="wl-section">
        <SectionHeading>Installed</SectionHeading>
        {themes === null ? (
          <div className="lib-loading">
            <Spinner label="Loading themes" />
          </div>
        ) : installed.length ? (
          <div className="lib-list">
            {installed.map((t) => {
              const why = t.blocked ?? t.error;
              const busy = state.busy[t.id];
              return (
                <div key={t.id} className="lib-row" data-dim={why ? true : undefined} data-flag={why ? "danger" : undefined}>
                  {t.theme ? <ThemePreview colors={previewOf(t.theme)} swatchNames={PREVIEW_COLOR_NAMES} /> : <span className="lib-theme-blank" />}
                  <div className="lib-row-body">
                    <div className="lib-row-head">
                      <span className="lib-row-title">{t.theme?.title ?? t.id}</span>
                      {t.theme && <Badge size="sm">{LOOK[t.theme.appearance]}</Badge>}
                      {why && (
                        <Badge size="sm" tone="danger">
                          {t.blocked ? "Blocked" : "Can't Use"}
                        </Badge>
                      )}
                    </div>
                    {why ? (
                      <span className="lib-row-text" data-tone="danger">
                        {why}
                      </span>
                    ) : (
                      <span className="lib-row-text lib-dim">{t.id}</span>
                    )}
                    {state.errors[t.id] && (
                      <Callout compact tone="danger" onDismiss={() => state.dismiss(t.id)}>
                        {state.errors[t.id]}
                      </Callout>
                    )}
                  </div>
                  <div className="lib-row-end">
                    {busy ? <Spinner label="Uninstalling" /> : !why && t.theme && use(t.theme)}
                    <IconButton icon="dots-three" size="sm" label="More" onClick={() => more(t)} />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState compact>{query ? `None of your themes matches “${query}”.` : "Themes you install show here. Find some under Community."}</EmptyState>
        )}
        <span className="lib-row-text lib-dim">
          The themes that come with cmd are in Settings → Appearance.{" "}
          {openAppearance && (
            <LinkButton tone="accent" onClick={openAppearance}>
              Open Appearance
            </LinkButton>
          )}
        </span>
      </section>
      <section className="wl-section">
        <SectionHeading aside={registry?.fetchedAt ? <span className="lib-dim">Updated {ago(registry.fetchedAt)}</span> : undefined}>Community</SectionHeading>
        {registry?.error && (
          <Callout
            tone={registry.entries.length ? "warning" : "danger"}
            actions={
              <Button size="sm" busy={state.reading} onClick={state.refresh}>
                Try Again
              </Button>
            }
          >
            {registry.entries.length && registry.fetchedAt ? `Couldn't reach the community index, so this is what it listed ${ago(registry.fetchedAt)}.` : `Couldn't read the community index. ${registry.error}`}
          </Callout>
        )}
        {missing && <Callout tone="warning">The community index has no theme “{focus}”.</Callout>}
        {registry === null ? (
          <div className="lib-loading">
            <Spinner label="Reading the community index" />
          </div>
        ) : community.length ? (
          <div className="lib-theme-grid">
            {community.map((e) => {
              const mine = have.get(e.id);
              const block = blockedBy(registry, e.id, e.version, "theme")?.reason;
              const error = state.errors[e.id];
              return (
                <div key={e.id} className="lib-theme-card" data-dim={block ? true : undefined} data-focus={e.id === focus || undefined} ref={e.id === focus ? focused : undefined}>
                  <ThemePreview size="lg" colors={e.preview} swatchNames={PREVIEW_COLOR_NAMES} label={`${e.title}, a ${e.appearance} theme`} />
                  <div className="lib-theme-card-head">
                    <span className="lib-theme-card-title" title={e.title}>
                      {e.title}
                    </span>
                    <Badge size="sm">{LOOK[e.appearance]}</Badge>
                  </div>
                  <span className="lib-row-meta">
                    {e.author} · {e.version}
                  </span>
                  <span className="lib-theme-card-desc">{block ? `Unavailable: ${block}` : e.description}</span>
                  {error && (
                    <Callout compact tone="danger" onDismiss={() => state.dismiss(e.id)}>
                      {error}
                    </Callout>
                  )}
                  <div className="lib-theme-card-end">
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
          <EmptyState compact>Nothing in the community index matches “{query}”.</EmptyState>
        ) : !registry.error ? (
          <EmptyState compact icon="palette" title="No community themes yet">
            Themes people share show here. Check yours with <code>cmd theme validate</code> and share it.
          </EmptyState>
        ) : null}
      </section>
    </>
  );
}
