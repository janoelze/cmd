// The Navigator's rows (SessionRow) with stand-in agents and terminals: a host whose
// workers hang off its rail (one working with a worker of its own, one done, one
// failed), a host folded, a plain terminal beside them, and search results (flat).

import { List, ListSection, View } from "@cmd/ui";
import { useLayoutEffect } from "react";
import type { Agent, AgentId, AgentState, Pane, PaneId, WorkspaceId } from "@cmd/protocol";
import { RefWindow } from "../../reference/RefWindow.tsx";
import { usePersisted } from "../../lib/store.ts";
import type { SidebarRow } from "../../lib/model.ts";
import { SessionRow } from "../../components/SidebarRows.tsx";

const NOW = Date.now();
const WS = "ws-story" as WorkspaceId;
const noop = () => {};

function agent(id: string, state: AgentState, name: string, o: Partial<Agent> & { type?: string } = {}): Agent {
  const { type, ...rest } = o;
  const worker = !!rest.parentId;
  return {
    id: id as AgentId,
    paneId: null,
    workspaceId: WS,
    kind: "claude",
    name,
    // No chip: in the real app a host in its workspace's checkout has none, and a worker none where its host's is the same.
    cwd: "/",
    parentId: null,
    rootId: id as AgentId,
    depth: 0,
    spawn: worker ? { source: "claude-subagent", agentType: type ?? "general-purpose" } : { source: "user" },
    native: {},
    state,
    stateSince: NOW - 120_000,
    detail: null,
    lastMessage: null,
    lastPrompt: null,
    seenAt: NOW,
    createdAt: NOW - 600_000,
    ...rest,
  };
}

function pane(id: string, title: string, foreground: string): Pane {
  return { id: id as PaneId, workspaceId: WS, title, cwd: "/Users/me/src/cmd", shell: "zsh", pid: 1, foreground, cols: 80, rows: 24, createdAt: NOW, lastActivityAt: NOW, exitCode: null, agentId: null, usage: null, attention: null, muted: false, sizedBy: null, progress: null } as Pane;
}

const row = (a: Agent | null, p: Pane | null, children: SidebarRow[] = []): SidebarRow => ({ key: a?.id ?? p!.id, pane: p, win: null, agent: a, children, urgent: null });

/** A host with three workers: one working (with a worker of its own), one done, one failed. */
function team(id: string): SidebarRow {
  const host = agent(id, "done", "Review the branch", { paneId: `${id}-pane` as PaneId });
  const w = (k: string, state: AgentState, name: string, o: Partial<Agent> & { type?: string } = {}) => agent(`${id}-${k}`, state, name, { parentId: host.id, rootId: host.id, depth: 1, ...o });
  return row(host, pane(`${id}-pane`, "claude", "claude"), [
    row(w("w1", "working", "Read the diff", { type: "Explore", detail: "Grep “tracker” in packages" }), null, [
      row(w("w1a", "working", "Find the callers", { type: "Explore", parentId: `${id}-w1` as AgentId, depth: 2, detail: "Read tracker.ts" }), null),
    ]),
    row(w("w2", "done", "Check the docs", { lastMessage: "The docs match." }), null),
    row(w("w3", "failed", "Run the e2e suite", { lastMessage: "API Error: 529 Overloaded" }), null),
  ]);
}

const TERMINAL = row(null, pane("term-pane", "zsh", "zsh"));
const SOLO = row(agent("solo", "needs_input", "Release notes", { paneId: "solo-pane" as PaneId, detail: "Wants to run pnpm release" }), pane("solo-pane", "claude", "claude"));

/** Folds the given rows (sidebar.collapsed), as a click on their node would. */
function useFolded(keys: string[]) {
  const [, setCollapsed] = usePersisted<string[]>("sidebar.collapsed", []);
  useLayoutEffect(() => setCollapsed((c) => [...c.filter((k) => !keys.includes(k)), ...keys]), []);
}

function Rows({ rows, flat, title = "Agents" }: { rows: SidebarRow[]; flat?: boolean; title?: string }) {
  return (
    <RefWindow icon="sidebar-simple" name="Navigator" size={[300, 520]}>
      <View>
        <List>
          <ListSection title={title} count={rows.length} role="tree" aria-label={title}>
            {rows.map((r) => (
              <SessionRow key={r.key} row={r} depth={0} flat={flat} now={NOW} selected={"host-a-pane" as PaneId} onSelect={noop} onMenu={noop} onClose={noop} shortcutOf={new Map()} />
            ))}
          </ListSection>
        </List>
      </View>
    </RefWindow>
  );
}

/** A host's workers on its rail, a working one's (and its own worker's) tinted; a plain terminal and another agent beside it take no lane. Hover the host's light to fold it. */
export const Default = () => <Rows rows={[team("host-a"), SOLO, TERMINAL]} />;

/** The host folded: its light stays, its end says how many workers still run. */
export const Folded = () => {
  useFolded(["host-b"]);
  return <Rows rows={[team("host-b"), SOLO, TERMINAL]} />;
};

/** Search results: flat, no rails and no folding. */
export const Search = () => <Rows title="Open" flat rows={[team("host-c"), SOLO, TERMINAL]} />;
