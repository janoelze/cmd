// The top bar (docs/21-sidebars.md): the app window's drag region, full width,
// over the sidebars and the board. The workspace switcher in the middle, like a
// window title; at the right end Search (the palette's search), a divider,
// Show Sidebars, the view modes, a divider, New… and the Cockpit (docs/64), as plain buttons
// like the footer's.

import { ICON, IconButton, Spinner, type IconName } from "@cmd/ui";
import { prettyAccelerator, type CommandId } from "../../../shared/commands.ts";
import { useKeybindings } from "../lib/keybindings.ts";
import type { ViewMode } from "./board/layouts.ts";
import { useCockpitStatus, type CockpitStatus } from "../cockpit/shown.ts";

const MODES: { value: ViewMode; icon: IconName; tip: string }[] = [
  { value: "focus", icon: "rectangle", tip: "Focus" },
  { value: "grid", icon: "squares-four", tip: "Grid" },
  { value: "strip", icon: "columns", tip: "Strip" },
  { value: "canvas", icon: "layout", tip: "Canvas" },
];

interface Props {
  /** The workspace switcher (WorkspaceBar). */
  workspaceBar: React.ReactNode;
  mode: ViewMode;
  /** Some sidebar is shown (Show Sidebars). */
  sidebars: boolean;
  run: (id: CommandId) => void;
  onNew: () => void;
}

export function TopBar(p: Props) {
  const keys = useKeybindings();
  return (
    <header className="topbar">
      <div className="topbar-lead" />
      <div className="topbar-center">{p.workspaceBar}</div>
      <div className="topbar-trail">
        <IconButton icon="magnifying-glass" label="Search" shortcut={prettyAccelerator(keys.bindings["view.search"]?.[0])} iconSize={ICON.bar} onClick={() => p.run("view.search")} />
        <span className="bar-sep" aria-hidden />
        <IconButton
          icon="sidebar-simple"
          label={p.sidebars ? "Hide Sidebars" : "Show Sidebars"}
          shortcut={prettyAccelerator(keys.bindings["view.sidebars"]?.[0])}
          iconSize={ICON.bar}
          pressed={p.sidebars}
          onClick={() => p.run("view.sidebars")}
        />
        <span className="bar-sep" aria-hidden />
        <div className="topbar-modes" role="group" aria-label="View">
          {MODES.map((m) => (
            <IconButton
              key={m.value}
              icon={m.icon}
              label={m.tip}
              shortcut={prettyAccelerator(keys.bindings[`view.${m.value}`]?.[0])}
              iconSize={ICON.bar}
              pressed={p.mode === m.value}
              onClick={() => p.run(`view.${m.value}`)}
            />
          ))}
        </div>
        <span className="bar-sep" aria-hidden />
        <IconButton icon="plus" label="New…" shortcut={prettyAccelerator(keys.bindings["file.new"]?.[0])} iconSize={ICON.bar} onClick={p.onNew} />
        <CockpitButton status={useCockpitStatus()} shortcut={prettyAccelerator(keys.bindings["cockpit.toggle"]?.[0])} onClick={() => p.run("cockpit.toggle")} />
      </div>
    </header>
  );
}

/** The Cockpit's button: pressed while it shows, a spinner while it works, the attention tone when it waits for you, its monitors in the label. */
export function CockpitButton({ status, shortcut, onClick }: { status: CockpitStatus; shortcut?: string; onClick: () => void }) {
  const monitors = status.monitors ? ` · ${status.monitors} ${status.monitors === 1 ? "monitor" : "monitors"}` : "";
  return (
    <IconButton
      icon={status.busy ? <Spinner size={ICON.bar} /> : "gauge"}
      label={`${status.shown ? "Hide" : "Show"} Cockpit${monitors}`}
      shortcut={shortcut}
      iconSize={ICON.bar}
      pressed={status.shown}
      tone={status.attention ? "needs" : undefined}
      pulse={status.attention}
      onClick={onClick}
    />
  );
}
