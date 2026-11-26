// Agent Activity, a built-in window (docs/16-widgets.md): every agent in this
// Workspace, or all of them, at a glance: who waits for you first, then who is
// working, then what finished. Rows say what the sidebar says (fieldsOf), so
// the two never disagree; a click goes to the agent's terminal (a worker's host's; its
// info button shows the worker itself, docs/66). The counts are
// the title bar's status, and its menu switches the scope.

import { Button, type DotState, ICON, IconButton, List, ListRow, ListRowActions, ListRowContent, ListRowEnd, ListRowIcon, Stack, Text, treeRails, View, type IconName } from "@cmd/ui";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { bucketOf, isWorker, workersRunning, type Agent } from "@cmd/protocol";
import { newAgent, selectPane } from "../../lib/actions.ts";
import { cmd } from "../../lib/bridge.ts";
import { fieldsOf, whereOf, type SidebarRow } from "../../lib/model.ts";
import { showWorker } from "../../shell/menus.ts";
import { showWorkspace } from "../../shell/workspaces.tsx";
import { useStore } from "../../lib/store.ts";
import type { WindowViewProps } from "../registry.ts";
import { useWidgetStatus } from "../../lib/windows.ts";
import { shortAgo } from "../../components/SidebarRows.tsx";

/** Waiting for you, then working, then the rest; most recent first within each. */
const RANK = { needs: 0, working: 1, unseen: 2, rest: 3 } as const;
function rank(a: Agent, agents: Agent[]): number {
  const b = bucketOf(a, agents);
  if (b === "needs") return RANK.needs;
  // A host done while its workers run works on (docs/66).
  if (a.state === "working" || a.state === "starting" || workersRunning(a, agents)) return RANK.working;
  return b === "unseen" ? RANK.unseen : RANK.rest;
}

export function AgentActivity({ win }: WindowViewProps) {
  const s = useStore();
  const scope = win.state.scope === "all" ? "all" : "workspace";
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  // Agents re-sort as their state changes: they glide to their new place.
  const { roots, children } = useMemo(() => {
    const shown = [...s.agents.values()].filter((a) => scope === "all" || a.workspaceId === win.workspaceId);
    const ids = new Set(shown.map((a) => a.id));
    const children = new Map<string, Agent[]>();
    const roots: Agent[] = [];
    for (const a of shown) {
      if (a.parentId && ids.has(a.parentId)) children.set(a.parentId, [...(children.get(a.parentId) ?? []), a]);
      else roots.push(a);
    }
    const order = (x: Agent, y: Agent) => rank(x, shown) - rank(y, shown) || y.stateSince - x.stateSince;
    roots.sort(order);
    for (const list of children.values()) list.sort(order);
    return { roots, children };
  }, [s.agents, scope, win.workspaceId]);

  const all = [...s.agents.values()].filter((a) => scope === "all" || a.workspaceId === win.workspaceId);
  const counts = {
    needs: all.filter((a) => bucketOf(a) === "needs").length,
    working: all.filter((a) => a.state === "working" || a.state === "starting").length,
    done: all.filter((a) => a.state === "done").length,
  };

  // The title bar's status: who waits, who works, what's done (its menu has the scope).
  useWidgetStatus(win.id, [counts.needs && `${counts.needs} waiting for you`, counts.working && `${counts.working} working`, counts.done && `${counts.done} done`].filter(Boolean).join(" · ") || null, "summary");

  const go = (a: Agent) => {
    // Subagents without a terminal of their own live in their host's.
    let at: Agent | undefined = a;
    while (at && !at.paneId && at.parentId) at = s.agents.get(at.parentId);
    const pane = at?.paneId;
    if (!pane) return;
    if (at!.workspaceId === s.workspaceId) selectPane(pane);
    else showWorkspace(at!.workspaceId, { select: pane });
    void cmd.call("agent.markSeen", { agentId: a.id }).catch(() => {});
  };

  const lines: ActivityLine[] = [];
  const rowOf = (a: Agent): SidebarRow => ({ key: a.id, pane: a.paneId ? (s.panes.get(a.paneId) ?? null) : null, win: null, agent: a, children: [], urgent: null });
  const add = (a: Agent, depth: number, parent?: Agent) => {
    const kids = children.get(a.id) ?? [];
    // Its children as rows, for a host's summary of its workers ("Done · 2 workers running").
    const f = fieldsOf({ ...rowOf(a), children: kids.map(rowOf) }, undefined, now);
    const sp = s.workspaces.get(a.workspaceId);
    // A worker's place only where it isn't its parent's (its own worktree).
    const where = !parent || (parent.git?.top ?? parent.cwd) !== (a.git?.top ?? a.cwd) ? whereOf(a.git, a.cwd, sp) : null;
    const worker = isWorker(a);
    lines.push({
      key: a.id,
      depth,
      icon: f.icon,
      light: f.light,
      name: f.name,
      kind: worker && f.kind !== "general-purpose" ? f.kind : undefined,
      status: f.status?.text,
      place: [scope === "all" && depth === 0 ? sp?.name : undefined, where?.text].filter(Boolean).join(" · "),
      placeTip: where?.tip,
      time: shortAgo(a.stateSince, now),
      needs: bucketOf(a) === "needs",
      failed: worker && a.state === "failed",
      onClick: () => go(a),
      onInfo: worker ? () => showWorker(a.id) : undefined,
    });
    for (const c of kids) add(c, depth + 1, a);
  };
  for (const a of roots) add(a, 0);

  return <AgentActivityView lines={lines} scope={scope} onNew={() => void newAgent("claude")} />;
}

/** One agent's row: what the sidebar says about it (fieldsOf), where it works, since when. */
export interface ActivityLine {
  key: string;
  /** Subagents sit under their host. */
  depth: number;
  icon: IconName;
  light?: DotState;
  name: ReactNode;
  /** A worker's type ("Explore"), dim after its name. */
  kind?: string;
  status?: ReactNode;
  place: string;
  placeTip?: string;
  time: string;
  /** Waiting for you: its status in the needs tone. */
  needs: boolean;
  /** A worker that failed: its status in the danger tone (it doesn't wait for you: its host reads the error). */
  failed?: boolean;
  onClick: () => void;
  /** A worker's details (Show Worker), from a button on hover. */
  onInfo?: () => void;
}

/** The list, drawn (AgentActivity.story.tsx shows every state). */
export function AgentActivityView({ lines, scope, onNew }: { lines: ActivityLine[]; scope: "all" | "workspace"; onNew: () => void }) {
  const rails = treeRails(lines.map((l) => ({ depth: l.depth, live: l.light === "working" })));
  return (
    <View
      state={
        lines.length
          ? null
          : { kind: "empty", icon: "users", title: scope === "all" ? "No agents running" : "No agents in this workspace", text: "Agents you start show up here as they work.", action: <Button onClick={onNew}>New Claude Session</Button> }
      }
    >
      <List>
        {lines.map((l, i) => (
          <ListRow
            key={l.key}
            flipKey={l.key}
            // Workers hang off their host's rail, a working one's tinted.
            rails={rails[i]}
            onClick={l.onClick}
          >
            <ListRowIcon icon={l.icon} light={l.light} />
            <ListRowContent title={l.name} kind={l.kind} tone={l.needs ? "needs" : l.failed ? "danger" : undefined} detail={l.status} />
            <ListRowEnd>
              <Stack gap={0} align="end">
                <span data-tip={l.placeTip}>
                  <Text size="xs" tone="dim" truncate>
                    {l.place}
                  </Text>
                </span>
                <Text size="xs" tone="dim">
                  {l.time}
                </Text>
              </Stack>
            </ListRowEnd>
            {l.onInfo && (
              <ListRowActions>
                <IconButton size="sm" icon="info" iconSize={ICON.disclosure} label="Show Worker" onClick={l.onInfo} />
              </ListRowActions>
            )}
          </ListRow>
        ))}
      </List>
    </View>
  );
}
