// Lists as the Commands widget and the sidebar draw them: a Panel with its header (a name
// that opens a menu, a summary, actions on hover), sections of rows built from slots (an
// icon that gives way to a status light, the content, an end that gives way to actions on
// hover, Chips for projects), a folding section, a tree with rails, twisties, and Mark alone.
import { useState } from "react";
import { IconButton } from "./button.tsx";
import { Chip, List, ListHeading, ListRow, ListRowActions, ListRowContent, ListRowEnd, ListRowIcon, ListSection, ListValue, Mark, Panel, PanelBody, PanelHeader, PanelSummary, treeRails, Twisty, TwistySpace } from "./list.tsx";
import type { DotState } from "./status.tsx";

/** The Commands widget: running, then finished (it folds); a failed run in red with Run Again on hover. */
export const Commands = () => {
  const [open, setOpen] = useState(true);
  return (
    <div style={{ width: 360, height: 300, display: "flex", borderRadius: "var(--radius-md)", overflow: "hidden", boxShadow: "inset 0 0 0 1px var(--separator)" }}>
      <Panel>
        <PanelHeader title="Commands" onTitleClick={() => {}} actions={<IconButton size="sm" icon="trash" label="Clear" />}>
          <PanelSummary tone="danger">1 failed</PanelSummary>
        </PanelHeader>
        <PanelBody>
          <List>
            <ListSection title="Running" count={1}>
              <ListRow>
                <ListRowIcon icon="terminal-window" light="working" />
                <ListRowContent mono title="pnpm dev" detail="Running · 4 min" />
                <ListRowEnd>
                  <Chip hue={200}>cmd</Chip>
                </ListRowEnd>
              </ListRow>
            </ListSection>
            <ListSection title="Finished" count={3} open={open} onToggle={() => setOpen((o) => !o)}>
              <ListRow>
                <ListRowIcon icon="terminal-window" light="danger" />
                <ListRowContent mono title="pnpm test" detail="Failed · exit 1 · 12 s" tone="danger" />
                <ListRowEnd>
                  <Chip hue={200}>cmd</Chip>
                  <ListValue>2m</ListValue>
                </ListRowEnd>
                <ListRowActions>
                  <IconButton size="sm" icon="arrow-clockwise" label="Run Again" />
                </ListRowActions>
              </ListRow>
              <ListRow selected>
                <ListRowIcon icon="terminal-window" />
                <ListRowContent mono title="git status" detail="0.2 s" />
                <ListRowEnd>
                  <ListValue>5m</ListValue>
                </ListRowEnd>
              </ListRow>
              <ListRow>
                <ListRowIcon icon="bell" />
                <ListRowContent title="One line, with a place" place="~/src/cmd" />
                <ListRowEnd>
                  <ListValue strong>84%</ListValue>
                </ListRowEnd>
              </ListRow>
            </ListSection>
          </List>
        </PanelBody>
      </Panel>
    </div>
  );
};

/**
 * Rows under rows (an agent's workers, and theirs): rails from each node (the light) to its
 * children's, like a simple git graph, a working child's in the working tint. The host's node
 * folds its workers (hover it); folded, its end says how many still run. A plain terminal
 * beside them takes no lane.
 */
export const Nested = () => {
  const [open, setOpen] = useState(true);
  const rows: TreeRow[] = [
    { key: "host", depth: 0, light: "working", title: "Review the branch", detail: "Done · 2 of 4 workers running", fold: true },
    ...(open
      ? ([
          { key: "w1", depth: 1, light: "working", title: "Read the diff", kind: "Explore", detail: "Grep “tracker” in packages" },
          { key: "w1a", depth: 2, light: "working", title: "Find the callers", kind: "Explore", detail: "Read tracker.ts" },
          { key: "w2", depth: 1, light: "done", title: "Check the docs", detail: "Done 2m ago" },
          { key: "w3", depth: 1, light: "off", title: "Run the e2e suite", detail: "Failed: API Error: 529 Overloaded", tone: "danger" },
        ] satisfies TreeRow[])
      : []),
    { key: "term", depth: 0, icon: "terminal-window", title: "zsh", place: "~/src/cmd" },
    { key: "host2", depth: 0, light: "needs", title: "Release notes", detail: "Wants to run pnpm release", tone: "needs" },
    { key: "w4", depth: 1, light: "done", title: "Collect the changes", kind: "Explore", detail: "Done 5m ago" },
  ];
  const rails = treeRails(rows.map((r) => ({ depth: r.depth, live: r.light === "working" })));
  return (
    <div style={{ width: 320 }}>
      <List>
        <ListHeading title="Agents" count={3} />
        {rows.map((r, i) => (
          <ListRow key={r.key} flipKey={r.key} rails={rails[i]} selected={r.key === "w2"}>
            <ListRowIcon icon={r.icon ?? "sparkle"} light={r.light} open={r.fold ? open : undefined} onToggle={r.fold ? () => setOpen(!open) : undefined} />
            <ListRowContent title={r.title} kind={r.kind} place={r.place} detail={r.detail} tone={r.tone} />
            {r.fold && !open && (
              <ListRowEnd>
                <ListValue>2 running</ListValue>
              </ListRowEnd>
            )}
          </ListRow>
        ))}
      </List>
    </div>
  );
};

interface TreeRow {
  key: string;
  depth: number;
  icon?: "terminal-window";
  light?: DotState;
  title: string;
  kind?: string;
  place?: string;
  detail?: string;
  tone?: "needs" | "danger";
  fold?: boolean;
}

/** The same tree folded: the host's node keeps its light, its end counts the workers still running. */
export const NestedFolded = () => {
  const rails = treeRails([{ depth: 0 }, { depth: 0 }]);
  return (
    <div style={{ width: 320 }}>
      <List>
        <ListRow rails={rails[0]}>
          <ListRowIcon icon="sparkle" light="working" open={false} onToggle={() => {}} />
          <ListRowContent title="Review the branch" detail="Done · 2 of 4 workers running" />
          <ListRowEnd>
            <ListValue>2 running</ListValue>
          </ListRowEnd>
        </ListRow>
        <ListRow rails={rails[1]}>
          <ListRowIcon icon="terminal-window" />
          <ListRowContent title="zsh" place="~/src/cmd" />
        </ListRow>
      </List>
    </div>
  );
};

/** Rows that fold without a tree (a file's diff under it): a twisty where there are children, the same space where there aren't. */
export const Disclosure = () => {
  const [open, setOpen] = useState(true);
  return (
    <div style={{ width: 320 }}>
      <List>
        <ListRow>
          <Twisty open={open} onToggle={() => setOpen(!open)} />
          <ListRowIcon icon="file" />
          <ListRowContent title="list.tsx" place="packages/ui/src" />
        </ListRow>
        <ListRow>
          <TwistySpace />
          <ListRowIcon icon="file" />
          <ListRowContent title="README.md" place="packages/ui" />
        </ListRow>
      </List>
    </div>
  );
};

/** Mark outside a row (a table's status cell): an icon, the light in its place, a dim one. */
export const Marks = () => (
  <div style={{ display: "flex", gap: "var(--space-4)", alignItems: "center" }}>
    <Mark icon="terminal-window" />
    <Mark icon="terminal-window" light="working" />
    <Mark icon="terminal-window" light="needs" />
    <Mark icon="clock" tone="dim" />
    <Chip hue={30}>side-project</Chip>
    <Chip hue={280} tip="A worktree of cmd">cmd-workbench</Chip>
  </div>
);
