// ThemePreview: themes drawn small, as Settings → Appearance shows them; ThemeCard and ThemeGrid:
// the gallery they are chosen from.
import { useState } from "react";
import { Badge } from "./status.tsx";
import { Button, IconButton } from "./button.tsx";
import { ThemeCard, ThemeGrid, ThemePreview, type ThemePreviewColors } from "./theme-preview.tsx";
import { allThemes } from "./themes/registry.ts";
import type { Theme } from "./themes/types.ts";

/** A theme's preview colours, as an index entry's `preview` holds them (plus its chrome). */
const colorsOf = (t: Theme): ThemePreviewColors => {
  const p = t.terminal;
  return { background: p.background ?? t.colors.well, foreground: p.foreground, accent: t.colors.accent, colors: [p.red, p.green, p.yellow, p.blue, p.magenta, p.cyan, p.brightBlack, p.white], chrome: t.colors.bg };
};
const NAMES = ["Red", "Green", "Yellow", "Blue", "Magenta", "Cyan", "Bright black", "White"];

/** A row's size, every built-in theme: dark and light ones read on the page's own theme. */
export const Rows = () => (
  <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-3)", width: 760 }}>
    {allThemes().map((t) => (
      <ThemePreview key={t.id} colors={colorsOf(t)} swatchNames={NAMES} label={`${t.title}, a ${t.appearance} theme`} />
    ))}
  </div>
);

/** A compact row's size: the window alone, for a long list (the built-in themes in Settings → Appearance). */
export const Small = () => (
  <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)", width: 560 }}>
    {allThemes().map((t) => (
      <ThemePreview key={t.id} size="sm" colors={colorsOf(t)} label={`${t.title}, a ${t.appearance} theme`} />
    ))}
  </div>
);

/** A card's size, filling its column. */
export const Cards = () => (
  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "var(--space-3)", width: 560 }}>
    {allThemes()
      .slice(0, 6)
      .map((t) => (
        <ThemePreview key={t.id} size="lg" colors={colorsOf(t)} swatchNames={NAMES} />
      ))}
  </div>
);

/** An index entry without chrome or with fewer than eight colours: the bar takes the background, the lights the accent. */
export const FewColours = () => <ThemePreview colors={{ background: "#1e1e2e", foreground: "#cdd6f4", accent: "#cba6f7", colors: ["#f38ba8", "#a6e3a1"] }} />;

/** The gallery: one in use (press another to choose it), one of yours with its menu, one broken, and one from the community to install. */
export const Gallery = () => {
  const dark = allThemes().filter((t) => t.appearance === "dark");
  const [chosen, setChosen] = useState(dark[0]!.id);
  return (
    <div style={{ width: 560 }}>
      <ThemeGrid pick="Dark theme">
        {dark.slice(0, 3).map((t, i) => (
          <ThemeCard
            key={t.id}
            colors={colorsOf(t)}
            title={t.title}
            selected={chosen === t.id}
            onSelect={() => setChosen(t.id)}
            badge={i === 2 ? <Badge size="sm">Installed</Badge> : undefined}
            menu={i === 2 ? <IconButton icon="dots-three" size="sm" label="More" /> : undefined}
          />
        ))}
        <ThemeCard colors={null} title="my-theme" badge={<Badge size="sm" tone="danger">Can't Use</Badge>} note="colors.bg: must be a colour like #1e1e2e." noteTone="danger" dim menu={<IconButton icon="dots-three" size="sm" label="More" />} />
        <ThemeCard colors={colorsOf(dark[4]!)} title="Sunrise Over the Harbour at Low Tide" meta="Jan" note="Soft greens and sand, for mornings by the water." action={<Button size="sm">Install</Button>} />
      </ThemeGrid>
    </div>
  );
};
