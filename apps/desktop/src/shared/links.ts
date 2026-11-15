// cmd:// links, as the website's "Add to cmd" buttons make them: cmd://plugin/<id> opens Settings →
// Plugins and cmd://theme/<id> Settings → Appearance, on that entry (main/links.ts). Only the kind and the id are
// read, and the id must be one (protocol's PLUGIN_ID, THEME_ID); anything else in the URL (a
// query, a fragment, more path) is ignored or refuses the link. A link never installs anything:
// Settings shows the entry, and the person presses Install.

import { PLUGIN_ID, THEME_ID } from "@cmd/protocol";

/** The URL scheme the release app registers. */
export const LINK_SCHEME = "cmd";

/** What a link asks for: a Settings page and the entry on it to bring into view. */
export interface CmdLink {
  page: "plugins" | "appearance";
  focus: string;
}

const MAX = 300;

/** A cmd:// link's Settings page and entry, or null for anything that isn't exactly one. */
export function parseCmdLink(raw: unknown): CmdLink | null {
  if (typeof raw !== "string" || raw.length > MAX) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== `${LINK_SCHEME}:` || u.username || u.password || u.port) return null;
  // cmd://plugin/<id>: the host is the kind, the one path segment the id (a trailing slash is fine).
  const parts = u.pathname.split("/").filter(Boolean);
  if (parts.length !== 1 || /^\/{2,}|\/{2,}/.test(u.pathname)) return null;
  let id: string;
  try {
    id = decodeURIComponent(parts[0]!);
  } catch {
    return null;
  }
  const kind = u.hostname.toLowerCase();
  if (kind === "plugin" && PLUGIN_ID.test(id)) return { page: "plugins", focus: id };
  if (kind === "theme" && THEME_ID.test(id)) return { page: "appearance", focus: id };
  return null;
}

/** The first cmd:// link among a process's arguments (how Windows and Linux hand a link to a new instance). */
export function linkInArgs(argv: readonly string[]): CmdLink | null {
  for (const a of argv) if (a.startsWith(`${LINK_SCHEME}://`)) return parseCmdLink(a);
  return null;
}
