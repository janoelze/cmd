// Workspaces (docs/11-workspaces.md): constants and helpers shared by core, CLI and UI.

import type { GitPlace, Pane, Workspace } from "./model.ts";
import { ICON_NAMES } from "./icons.gen.ts";

/** The workspace that always exists, rooted at the home folder; it catches everything without a better workspace. */
export const HOME_WORKSPACE_ID = "home";

/** A workspace's icon: its own Phosphor icon, else a house for Home and a folder for the rest (also for a name that's no icon, as SF Symbol names from before the switch are). */
export function workspaceIcon(s: { icon: string | null; home: boolean }): string {
  return s.icon && ICON_NAMES.has(s.icon) ? s.icon : s.home ? "house" : "folder";
}

/**
 * Where something is, as far as it differs from its workspace (docs/35): null in
 * the workspace's own checkout (or, outside a repository, inside the workspace's
 * folder); else its checkout, or the folder outside any. The UI's chips and
 * `cmd ls` say it in their own words.
 */
export function placeAgainst(
  git: GitPlace | null | undefined,
  cwd: string | null | undefined,
  workspace: Pick<Workspace, "root" | "home" | "git"> | undefined,
): { git: GitPlace; sameProject: boolean } | { folder: string } | null {
  if (!git) {
    if (!cwd || (workspace && (workspace.home ? cwd === workspace.root : cwd === workspace.root || cwd.startsWith(workspace.root + "/")))) return null;
    return { folder: cwd };
  }
  if (workspace?.git && git.top === workspace.git.top) return null;
  return { git, sameProject: workspace?.git?.project === git.project };
}

/**
 * A workspace's branch: a workspace knows its repository, not its branch (that changes without
 * it), so a terminal of it at the repository's top says which. Null outside a repository, or
 * when no terminal is there. The plugin API's Workspace.branch, in both halves.
 */
export function workspaceBranch(w: Pick<Workspace, "id" | "git">, panes: Iterable<Pick<Pane, "workspaceId" | "git">>): string | null {
  if (!w.git) return null;
  for (const p of panes) if (p.workspaceId === w.id && p.git?.top === w.git.top) return p.git.branch;
  return null;
}
