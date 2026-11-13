// `cmd ls`'s tree: agents under the terminals they run in, each with where it works when
// that isn't its workspace's folder (docs/35).

import { placeAgainst, type Agent, type GitPlace, type Pane, type Workspace } from "@cmd/protocol";

export const tilde = (p: string) => (process.env.HOME && (p === process.env.HOME || p.startsWith(process.env.HOME + "/")) ? "~" + p.slice(process.env.HOME.length) : p);

/** Where an agent or terminal is, where that differs from its workspace (docs/35): "on <branch>" for a worktree of its project, "in <project>" elsewhere. */
function whereText(git: GitPlace | null | undefined, cwd: string, workspace: Workspace | undefined): string {
  const at = placeAgainst(git, cwd, workspace);
  if (!at) return "";
  if ("folder" in at) return `  in ${tilde(at.folder)}`;
  const branch = at.git.linked && at.git.branch ? ` on ${at.git.branch}` : "";
  return at.sameProject && branch ? `  ${branch.trim()}` : `  in ${tilde(at.git.top)}${branch}`;
}

export function printTree(panes: Pane[], agents: Agent[], workspaces: Map<string, Workspace>): void {
  const byParent = new Map<string | null, Agent[]>();
  for (const a of agents) byParent.set(a.parentId, [...(byParent.get(a.parentId) ?? []), a]);
  const line = (a: Agent, indent: string) => {
    const name = a.name ? ` ${a.name}` : "";
    const where = a.depth === 0 ? whereText(a.git, a.cwd, workspaces.get(a.workspaceId)) : "";
    const detail = a.detail ? `  — ${a.detail}` : "";
    console.log(`${indent}${short(a.id)} ${a.kind}${name} [${a.state}]${a.paneId ? ` pane ${short(a.paneId)}` : " (virtual)"}${where}${detail}`);
    for (const c of byParent.get(a.id) ?? []) line(c, indent + "  ");
  };
  const roots = agents.filter((a) => !a.parentId || !agents.some((p) => p.id === a.parentId));
  for (const r of roots) line(r, "");
  for (const p of panes) if (!p.agentId) console.log(`${short(p.id)} ${p.foreground} — ${p.title}${whereText(p.git, p.cwd, workspaces.get(p.workspaceId)) || `  ${tilde(p.cwd)}`}`);
  if (!panes.length && !agents.length) console.log("(nothing running)");
}

export const short = (id: string) => id.slice(0, 8);
