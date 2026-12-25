// The colour a person gave a window (docs/67): one of the theme's tints, on its title bar. Kept in
// its workspace's view (`window.colors`, id → tint) like the rest of the layout, so it is there
// after a restart and when a closed window is reopened (which keeps its id).

import type { WindowId } from "@cmd/protocol";
import { isTint, type TintName } from "@cmd/ui/themes";
import { useEffect } from "react";
import { getState, setWorkspaceView, useStoreValue, workspaceOfWindow, type State } from "./store.ts";

const KEY = "window.colors";
type Colors = Record<WindowId, TintName>;

const colorsIn = (view: Record<string, unknown> | undefined): Colors => (view?.[KEY] as Colors | undefined) ?? {};

/** A window's colour: its own workspace's word first, else another's (it just moved: see useColorsFollow). */
export function windowColor(s: State, id: WindowId | null): TintName | null {
  if (!id) return null;
  const home = s.panes.get(id)?.workspaceId ?? s.windows.get(id)?.workspaceId;
  const own = home && colorsIn(s.workspaces.get(home)?.view)[id];
  // A name a later version added is no colour here.
  if (own) return isTint(own) ? own : null;
  for (const w of s.workspaces.values()) {
    const c = colorsIn(w.view)[id];
    if (c) return isTint(c) ? c : null;
  }
  return null;
}

export const useWindowColor = (id: WindowId | null): TintName | null => useStoreValue((s) => windowColor(s, id));

/** `colors` with one set or taken away, without the windows that are gone for good. */
export function withColor(colors: Colors, id: WindowId, color: TintName | null, exists: (id: WindowId) => boolean): Colors {
  const { [id]: _, ...rest } = colors;
  const kept = Object.fromEntries(Object.entries(rest).filter(([k]) => exists(k)));
  return color ? { ...kept, [id]: color } : kept;
}

/** Colour a window, or take its colour away (null). */
export function setWindowColor(id: WindowId, color: TintName | null): void {
  const s = getState();
  const home = workspaceOfWindow(id);
  if (!home) return;
  // Closed windows can still be reopened, in their colour.
  const exists = (x: WindowId) => s.panes.has(x) || s.windows.has(x) || s.closed.some((c) => c.id === x);
  for (const w of s.workspaces.values()) {
    const colors = colorsIn(w.view);
    if (w.id === home || id in colors) setWorkspaceView(w.id, KEY, withColor(colors, id, w.id === home ? color : null, exists));
  }
}

/** A coloured window that moved to another workspace takes its colour along, whoever moved it. */
export function useColorsFollow(): void {
  const moved = useStoreValue((s) => {
    for (const w of s.workspaces.values())
      for (const id of Object.keys(colorsIn(w.view))) {
        const home = s.panes.get(id)?.workspaceId ?? s.windows.get(id)?.workspaceId;
        if (home && home !== w.id && s.workspaces.has(home)) return id;
      }
    return null;
  });
  useEffect(() => {
    if (moved) setWindowColor(moved, windowColor(getState(), moved));
  }, [moved]);
}
