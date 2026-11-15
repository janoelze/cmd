// PluginTile: how a plugin looks wherever cmd names it as a plugin (Settings → Plugins, the install
// confirmation; the website's plugin_tile() mirrors it). A rounded square in the plugin's own hue
// with its icon, or its image, and a small package badge in the corner, so a plugin never looks
// like one of its windows (those carry a plain glyph). On the board nothing looks like this.

import type { CSSProperties } from "react";
import { iconNode, type IconName } from "./icon.tsx";

export interface PluginTileProps {
  /** The tile's hue, 0 to 360, the same every time for a plugin (the app hashes its id). */
  hue?: number;
  /** A Phosphor icon drawn on the hue (the manifest's `icon`). */
  icon?: IconName;
  /** An image instead of the hue and icon: the plugin's own icon file, or the pattern its id generates. */
  src?: string;
  /** md: a row's; lg: a dialog's heading. */
  size?: "md" | "lg";
  /** What the tile shows, for assistive tech; absent, it is decorative (the title is beside it). */
  label?: string;
}

/**
 * A plugin's tile: its icon on a square in its hue (or its own image), with a `package` badge
 * bottom-right. Only for plugins as installable things; windows keep their plain glyph.
 */
export function PluginTile({ hue = 240, icon = "puzzle-piece", src, size = "md", label }: PluginTileProps) {
  const big = size === "lg";
  const style = src ? undefined : ({ "--pt-tile": `hsl(${hue} var(--avatar))` } as CSSProperties);
  return (
    <span className="ui-plugin-tile" data-size={size} data-image={src ? true : undefined} style={style} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {src ? <img src={src} alt="" draggable={false} /> : iconNode(icon, big ? 24 : 18)}
      <span className="ui-plugin-tile-badge">{iconNode("package", big ? 12 : 9, "bold")}</span>
    </span>
  );
}
