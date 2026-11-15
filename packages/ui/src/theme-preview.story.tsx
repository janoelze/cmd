// ThemePreview: themes drawn small, as Settings → Appearance shows them.
import { ThemePreview, type ThemePreviewColors } from "./theme-preview.tsx";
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
