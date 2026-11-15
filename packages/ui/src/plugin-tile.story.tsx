// PluginTile: plugins as Settings → Plugins and the install confirmation draw them, each with the
// package badge: on a hue with a Phosphor icon, with an image of their own, and with the pattern a
// plugin's id generates when it has no icon.
import { FormRow, FormSection } from "./layout.tsx";
import { Switch } from "./choice.tsx";
import { PluginTile } from "./plugin-tile.tsx";

/** A pattern like protocol's generatedIcon: a mirrored 5 × 5 grid on a colour, as an image. */
const pattern = (fill: string, cells: number[]) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 5 5"><rect width="5" height="5" fill="#f4f4f5"/>${cells.map((i) => `<rect x="${i % 5}" y="${Math.floor(i / 5)}" width="1" height="1" fill="${fill}"/>`).join("")}</svg>`)}`;
const LOGO = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#5E6AD2"/><path d="M16 36 L28 48 L48 20" stroke="white" stroke-width="6" fill="none" stroke-linecap="round"/></svg>`)}`;

const row = { display: "flex", alignItems: "center", gap: "var(--space-4)", flexWrap: "wrap" } as const;

/** A row's size: icons on hues around the circle (light hues get a dark glyph), an image, a generated pattern. */
export const Row = () => (
  <div style={row}>
    <PluginTile hue={12} icon="timer" />
    <PluginTile hue={52} icon="music-note" />
    <PluginTile hue={140} icon="notepad" />
    <PluginTile hue={205} icon="rocket-launch" />
    <PluginTile hue={268} />
    <PluginTile hue={320} icon="key" />
    <PluginTile src={LOGO} />
    <PluginTile src={pattern("#8b5cf6", [0, 4, 6, 8, 11, 12, 13, 16, 18, 20, 22, 24])} />
  </div>
);

/** The install confirmation's size, beside a row's. */
export const Sizes = () => (
  <div style={row}>
    <PluginTile hue={205} icon="rocket-launch" size="lg" label="Deploy Button" />
    <PluginTile src={LOGO} size="lg" />
    <PluginTile hue={205} icon="rocket-launch" />
  </div>
);

/** As Settings → Plugins lists them: a FormRow's `lead`, the title and what it adds beside it; `dim` when it's off. */
export const InRows = () => (
  <div style={{ width: 520 }}>
    <FormSection title="Included">
      <FormRow lead={<PluginTile hue={12} icon="timer" />} title="Timer" description="1 window">
        <Switch label="Turn off Timer" checked onChange={() => {}} />
      </FormRow>
      <FormRow lead={<PluginTile hue={268} icon="music-note" />} title="Now Playing" description="1 window" dim>
        <Switch label="Turn on Now Playing" checked={false} onChange={() => {}} />
      </FormRow>
    </FormSection>
  </div>
);
