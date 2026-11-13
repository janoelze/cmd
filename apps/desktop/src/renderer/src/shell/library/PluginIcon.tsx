// A plugin's icon in the Library: its image (the file in its package, or the index's URL), its
// Phosphor icon on a tile in a hue of its own (as the Widget Library's avatars), or the icon its
// id generates (generatedIcon in protocol: the same on the website and in the CLI).

import { iconNode, iconOr } from "@cmd/ui";
import { generatedIconUrl, type PluginIcon as Icon } from "@cmd/protocol";
import { projectHue } from "../../lib/model.ts";

export function PluginIcon({ id, icon, size = "md" }: { id: string; icon: Icon; size?: "md" | "lg" }) {
  const glyph = size === "lg" ? 22 : 18;
  if (icon.type === "name")
    return (
      <span className="lib-icon" data-size={size} style={{ ["--hue" as string]: projectHue(id) }}>
        {iconNode(iconOr(icon.name, "puzzle-piece"), glyph)}
      </span>
    );
  const src = icon.type === "file" && icon.url ? icon.url : generatedIconUrl(id);
  return (
    <span className="lib-icon" data-size={size} data-image>
      <img src={src} alt="" draggable={false} />
    </span>
  );
}
