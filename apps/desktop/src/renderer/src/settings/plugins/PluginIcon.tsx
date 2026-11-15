// A plugin's tile (the kit's PluginTile) from what the core says of its icon: its Phosphor icon on
// its hue (projectHue of its id), its image (the file in its package, or the index's URL), or the
// icon its id generates (generatedIcon in protocol: the same on the website and in the CLI).

import { iconOr, PluginTile } from "@cmd/ui";
import { generatedIconUrl, type PluginIcon as Icon } from "@cmd/protocol";
import { projectHue } from "../../lib/model.ts";

export function PluginIcon({ id, icon, size = "md" }: { id: string; icon: Icon; size?: "md" | "lg" }) {
  if (icon.type === "name") return <PluginTile hue={projectHue(id)} icon={iconOr(icon.name, "puzzle-piece")} size={size} />;
  return <PluginTile src={icon.type === "file" && icon.url ? icon.url : generatedIconUrl(id)} size={size} />;
}
