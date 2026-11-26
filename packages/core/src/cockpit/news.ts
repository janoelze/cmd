// What the Cockpit started reports back (docs/64, Monitors: "what it started"): an agent it
// started or messaged when it is done, fails or needs input; a command it ran when it ends,
// with its status; a server its address once printed. Each is a line for people and a line for
// the model, or nothing (not one of its own, or no change). The service tells it as news.

import type { Agent, AgentState, PaneId, WorkspaceId } from "@cmd/protocol";
import { agentLine } from "../tools/board.ts";
import { newsLine } from "./manage.ts";
import type { Conversation } from "./store.ts";

/** States worth telling about an agent it started. */
export const NEWS: readonly AgentState[] = ["done", "needs_input", "failed", "exited"];

export interface News {
  line: string;
  text: string;
  workspaceId: WorkspaceId | null;
  paneId: PaneId | null;
}

/** An agent changed: news when it is one of its own and reached a state worth telling. Updates what the conversation watches. */
export function agentNews(c: Conversation, a: Agent, wsName: (id: WorkspaceId) => string): News | null {
  const was = c.agents.get(a.id);
  if (was === undefined || was === a.state) return null;
  if (a.state === "exited") c.agents.delete(a.id);
  else c.agents.set(a.id, a.state);
  if (!NEWS.includes(a.state)) return null;
  return { line: newsLine(a), text: `${a.paneId ? c.refs.of(a.paneId) : "its terminal"} (${wsName(a.workspaceId)}): ${agentLine(a)}`, workspaceId: a.workspaceId, paneId: a.paneId };
}

/** A command ended in a terminal: news when it is one it started. */
export function commandNews(c: Conversation, paneId: PaneId, exitCode: number | null): News | null {
  const cmd = c.commands.get(paneId);
  if (!cmd) return null;
  c.commands.delete(paneId);
  const how = exitCode === null ? "ended" : exitCode === 0 ? "ended (status 0)" : `failed (status ${exitCode})`;
  return { line: `${cmd.label} ${exitCode === 0 || exitCode === null ? "ended" : "failed"}.`, text: `${c.refs.of(paneId)}: ${cmd.label} ${how}. Read it for its output.`, workspaceId: null, paneId };
}

/** A server printed its address: news once per address, when it is one it started. */
export function servingNews(c: Conversation, paneId: PaneId, url: string): News | null {
  const cmd = c.commands.get(paneId);
  if (!cmd || cmd.url === url) return null;
  cmd.url = url;
  return { line: `${cmd.label} is up at ${url}.`, text: `${c.refs.of(paneId)}: ${cmd.label} serves ${url} (it keeps running).`, workspaceId: null, paneId };
}
