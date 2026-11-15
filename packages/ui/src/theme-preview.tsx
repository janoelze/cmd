// ThemePreview: what a theme looks like before you choose it, in a few of its colours: a small
// window (a title bar with its three lights, a prompt in the accent, a few lines of text, a
// cursor) on the theme's terminal background, and its terminal colours as a strip of swatches.
// Settings → Appearance draws one per theme, built in, installed or in the community index (whose
// entries carry only these colours). The colours are the theme's, not tokens: they arrive as
// custom properties on the element, so no theme leaks into the page around it.

import type { CSSProperties } from "react";

export interface ThemePreviewColors {
  /** The terminal's background. */
  background: string;
  foreground: string;
  accent: string;
  /** The terminal's colours, in the order the swatches show them (the index's: red, green, yellow, blue, magenta, cyan, bright black, white). */
  colors: readonly string[];
  /** The window chrome around the terminal (the theme's bg), when known; else the background. */
  chrome?: string;
}

export interface ThemePreviewProps {
  colors: ThemePreviewColors;
  /** sm: a compact row's (a window only, 52 × 32); md: a row's (104 wide, with its swatches); lg: a card's, wider (fills its column). */
  size?: "sm" | "md" | "lg";
  /** Each swatch's name, for its tooltip (protocol's PREVIEW_COLOR_NAMES). */
  swatchNames?: readonly string[];
  /** What the preview shows, for assistive tech ("Sunrise, a light theme"); absent: decorative. */
  label?: string;
}

/** A theme drawn small: a window in its colours and its terminal colours as swatches. */
export function ThemePreview({ colors: c, size = "md", swatchNames, label }: ThemePreviewProps) {
  const style = { "--tp-bg": c.background, "--tp-fg": c.foreground, "--tp-accent": c.accent, "--tp-chrome": c.chrome ?? c.background } as CSSProperties;
  const at = (i: number) => c.colors[i] ?? c.accent;
  return (
    <span className="ui-theme-preview" data-size={size} style={style} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      <span className="ui-theme-preview-window">
        <span className="ui-theme-preview-bar">
          <i style={{ background: at(0) }} />
          <i style={{ background: at(2) }} />
          <i style={{ background: at(1) }} />
        </span>
        <span className="ui-theme-preview-body">
          <span className="ui-theme-preview-line">
            <b style={{ background: "var(--tp-accent)" }} />
            <b style={{ background: at(1), width: "30%" }} />
          </span>
          <span className="ui-theme-preview-line">
            <b style={{ width: "62%" }} />
          </span>
          <span className="ui-theme-preview-line">
            <b style={{ background: at(3), width: "22%" }} />
            <b style={{ width: "34%" }} />
          </span>
          <span className="ui-theme-preview-line">
            <b data-cursor />
          </span>
        </span>
      </span>
      <span className="ui-theme-preview-swatches">
        {c.colors.map((col, i) => (
          <i key={i} style={{ background: col }} data-tip={swatchNames?.[i]} />
        ))}
      </span>
    </span>
  );
}
