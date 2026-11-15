// ThemePreview: what a theme looks like before you choose it, in a few of its colours: a small
// window (a title bar with its three lights, a prompt in the accent, a few lines of text, a
// cursor) on the theme's terminal background, and its terminal colours as a strip of swatches.
// Settings → Appearance draws one per theme, built in, installed or in the community index (whose
// entries carry only these colours); its gallery draws ThemeCards, a calmer swatch of the same colours. The colours are the theme's, not tokens: they arrive as
// custom properties on the element, so no theme leaks into the page around it.

import type { CSSProperties, ReactNode } from "react";
import { iconNode } from "./icon.tsx";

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

export interface ThemeCardProps {
  /** The theme's colours; null: a theme file cmd can't read (an empty swatch). */
  colors: ThemePreviewColors | null;
  title: string;
  /** More about it, as the swatch's tooltip (a community theme's description). */
  tip?: string;
  /** Under the title: Installed, Blocked. */
  badge?: ReactNode;
  /** One dim line under the title, after the badge: who made it. */
  meta?: ReactNode;
  /** Under that, up to two lines: what's wrong (`noteTone`). The whole text is its tooltip. */
  note?: string;
  noteTone?: "dim" | "danger";
  /** The theme in use: a ring in the accent around the swatch, a check on its corner, the name in bold. */
  selected?: boolean;
  /** Choose it: the whole card is one radio button (in a ThemeGrid with `pick`). Absent, the card only shows. */
  onSelect?: () => void;
  /** The theme can't be used now (blocked, broken): its swatch and title fade. */
  dim?: boolean;
  /** At the end of the title's line, above the card's own press: a ⋯ menu button. */
  menu?: ReactNode;
  /** The card's one button, at its foot (Install). */
  action?: ReactNode;
  /** `data-*` attributes for the card (a page finding it: `data-entry`). */
  [data: `data-${string}`]: string | undefined;
}

/**
 * A theme to choose, as a swatch with its name under it (like macOS's wallpaper picker): one
 * rounded surface in the theme's background with its window lights and a few lines of code in
 * its accent and text colours, no frame around it. In use: a ring in the accent, a check on the
 * swatch's corner and the name in bold. With `onSelect`, pressing anywhere on the card chooses it;
 * its menu and button sit above that press. Settings → Appearance's gallery is a ThemeGrid of these.
 */
export function ThemeCard({ colors: c, title, tip, badge, meta, note, noteTone = "dim", selected, onSelect, dim, menu, action, ...data }: ThemeCardProps) {
  const at = (i: number) => c?.colors[i] ?? c?.accent;
  const style = c ? ({ "--tp-bg": c.background, "--tp-fg": c.foreground, "--tp-accent": c.accent } as CSSProperties) : undefined;
  return (
    <div {...data} className="ui-theme-card" data-selected={selected || undefined} data-dim={dim || undefined} data-pick={onSelect ? true : undefined}>
      {onSelect && <button type="button" className="ui-theme-card-pick" role="radio" aria-checked={!!selected} aria-label={title} onClick={onSelect} />}
      <span className="ui-theme-swatch" style={style} data-blank={c ? undefined : true} title={tip}>
        {c && (
          <>
            <span className="ui-theme-swatch-lights">
              <i style={{ background: at(0) }} />
              <i style={{ background: at(2) }} />
              <i style={{ background: at(1) }} />
            </span>
            <span className="ui-theme-swatch-line">
              <b style={{ background: "var(--tp-accent)", width: "18%" }} />
              <b style={{ background: at(1), width: "34%" }} />
            </span>
            <span className="ui-theme-swatch-line">
              <b style={{ width: "62%" }} />
            </span>
            <span className="ui-theme-swatch-line">
              <b style={{ background: at(3), width: "26%" }} />
              <b style={{ width: "30%" }} />
            </span>
          </>
        )}
        {selected && <span className="ui-theme-swatch-check">{iconNode("check", 10, "bold")}</span>}
      </span>
      <span className="ui-theme-card-text">
        <span className="ui-theme-card-title">
          <span className="ui-theme-card-name" title={title}>
            {title}
          </span>
          {menu && <span className="ui-theme-card-menu">{menu}</span>}
        </span>
        {(badge || meta) && (
          <span className="ui-theme-card-meta">
            {badge}
            {meta && <span>{meta}</span>}
          </span>
        )}
        {note && (
          <span className="ui-theme-card-note" data-tone={noteTone} title={note}>
            {note}
          </span>
        )}
      </span>
      {action && <span className="ui-theme-card-action">{action}</span>}
    </div>
  );
}

/**
 * ThemeCards in as many columns as fit (four in Settings at its default width, three at its narrowest). With `pick` (what is
 * chosen, "Dark theme"), the cards are one radio group.
 */
export function ThemeGrid({ pick, children }: { pick?: string; children: ReactNode }) {
  return (
    <div className="ui-theme-grid" {...(pick ? { role: "radiogroup", "aria-label": pick } : {})}>
      {children}
    </div>
  );
}
