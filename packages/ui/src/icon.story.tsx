// Icons: Phosphor, by name, at the sizes and in the weights the kit uses.
import { Icon, ICON, ImageIcon, type IconName, type IconWeight } from "./icon.tsx";

const NAMES: IconName[] = ["terminal-window", "folder", "file-text", "magnifying-glass", "gear", "sparkle", "arrow-clockwise", "trash", "caret-right", "x", "check-circle", "warning"];

const Grid = ({ weight }: { weight?: IconWeight }) => (
  <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 72px)", gap: "var(--space-3)" }}>
    {NAMES.map((n) => (
      <div key={n} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "var(--space-1)", color: "var(--icon)" }}>
        <Icon name={n} size={ICON.row} weight={weight} />
        <span style={{ font: "var(--text-2xs) var(--font-mono)", color: "var(--text-dim)", textAlign: "center", wordBreak: "break-all" }}>{n}</span>
      </div>
    ))}
  </div>
);

/** Regular: most icons. */
export const Regular = () => <Grid />;

/** Bold: small glyphs inside controls (steppers, a clear button, a checkbox's check). */
export const Bold = () => <Grid weight="bold" />;

/** Fill: a solid mark (a play button, a filled status). */
export const Fill = () => <Grid weight="fill" />;

/** Light: big marks (a missing album cover). */
export const Light = () => <Grid weight="light" />;

/** The kit's sizes (ICON): small, row, control, disclosure. */
export const Sizes = () => (
  <div style={{ display: "flex", gap: "var(--space-5)", alignItems: "end", color: "var(--icon)" }}>
    {Object.entries(ICON).map(([k, size]) => (
      <div key={k} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "var(--space-1)" }}>
        <Icon name="sparkle" size={size} />
        <span style={{ font: "var(--text-2xs) var(--font-mono)", color: "var(--text-dim)" }}>
          {k} {size}
        </span>
      </div>
    ))}
  </div>
);

/** A star drawn as an SVG, the way a plugin's own icon file arrives. */
const STAR = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="#e8a33d" d="M8 1l2.1 4.6 5 .5-3.8 3.4 1.1 4.9L8 11.9 3.6 14.4l1.1-4.9L.9 6.1l5-.5z"/></svg>')}`;

/** An image where an icon goes (a plugin's own icon), beside the glyph of the same size it lines up with. */
export const Image = () => (
  <div style={{ display: "flex", gap: "var(--space-5)", alignItems: "end", color: "var(--icon)" }}>
    {[ICON.small, ICON.row, ICON.feature].map((size) => (
      <div key={size} style={{ display: "flex", alignItems: "center", gap: "var(--space-1)" }}>
        <Icon name="star" size={size} />
        <ImageIcon src={STAR} size={size} />
      </div>
    ))}
  </div>
);
