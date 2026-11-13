// Part of @cmd/api/ui (ui.ts re-exports it): what draws a window as cmd's own windows are drawn,
// beyond the basic pieces: its toolbar (WindowToolbar and its items), a Dial to read across the
// room, a media TimeBar. Same rules as ui.ts: the API owns the props, tsc checks the kit takes them.

import type { FC, ReactNode } from "react";
import * as Kit from "@cmd/ui";
import { bind } from "./ui-bind.ts";
import type { IconLike, IconName } from "./ui.ts";

/** @since 1.0.0 */
export interface WindowToolbarProps {
  /** The accessible name ("Timer", "Filter events"). @since 1.0.0 */
  label?: string;
  /** Under the content (a player's transport): its line on top. @since 1.0.0 */
  bottom?: boolean;
  /** ToolbarButton, ToolbarSegmented, ToolbarSpacer… @since 1.0.0 */
  children: ReactNode;
}
/** A window's own toolbar, as cmd's windows have it: when it gets narrow, labels go first, then items move to a ⋯ menu. @since 1.0.0 */
export const WindowToolbar = bind<WindowToolbarProps>()(Kit.WindowToolbar);

/** @since 1.0.0 */
export interface ToolbarButtonProps {
  /** Without one it is a text button: the label always shows. @since 1.0.0 */
  icon?: IconLike;
  /** The tooltip and accessible name, and its text where `showLabel`. @since 1.0.0 */
  label: string;
  /** The label beside the icon, while there is room. @since 1.0.0 */
  showLabel?: boolean;
  /** Its shortcut, in the tooltip. @since 1.0.0 */
  shortcut?: string;
  /** On (a toggle). @since 1.0.0 */
  pressed?: boolean;
  /** @since 1.0.0 */
  disabled?: boolean;
  /** A tone for its icon: the main action ("accent"), a failure, something that needs you. @since 1.0.0 */
  tone?: "accent" | "danger" | "needs";
  /** A tooltip other than the label. @since 1.0.0 */
  tip?: string;
  /** @since 1.0.0 */
  onClick?: () => void;
}
/** A button of a WindowToolbar. @since 1.0.0 */
export const ToolbarButton: FC<ToolbarButtonProps> = Kit.ToolbarButton;

/** @since 1.0.0 */
export interface ToolbarSegmentedProps<T extends string> {
  /** @since 1.0.0 */
  value: T;
  /** Short labels, or icons (the label is then the tooltip). @since 1.0.0 */
  options: readonly { value: T; label: string; icon?: IconName }[];
  /** @since 1.0.0 */
  onChange: (value: T) => void;
  /** The accessible name; the popup's title when the bar is narrow. @since 1.0.0 */
  label: string;
}
/** One of a few, in a WindowToolbar (presets, view modes); a popup when the bar is narrow. @since 1.0.0 */
export const ToolbarSegmented: <T extends string>(props: ToolbarSegmentedProps<T>) => ReactNode = Kit.ToolbarSegmented;

/** Space that pushes what follows to the bar's end. @since 1.0.0 */
export const ToolbarSpacer: FC<Record<string, never>> = Kit.ToolbarSpacer;

/** @since 1.0.0 */
export interface DialProps {
  /** How much of the ring is drawn, 0–1. @since 1.0.0 */
  progress: number;
  /** The ring and value: accent (running), needs (done), dim (paused or idle). @since 1.0.0 */
  tone?: "accent" | "needs" | "dim";
  /** What it reads ("17:42"). @since 1.0.0 */
  value: string;
  /** A quiet line under it ("ends 14:32"). @since 1.0.0 */
  caption?: ReactNode;
  /** The value's steady name ("Time"). @since 1.0.0 */
  label: string;
  /** The value is a button that asks to edit it. @since 1.0.0 */
  onEdit?: () => void;
  /** Editing: the value is a field (Enter commits, Escape cancels, so does leaving it). @since 1.0.0 */
  edit?: { text: string; onChange: (text: string) => void; onCommit: () => void; onCancel: () => void };
}
/** A value to read across the room in a ring that shows how much is left (a timer), as large as the view lets it be. @since 1.0.0 */
export const Dial = bind<DialProps>()(Kit.Dial);

/** @since 1.0.0 */
export interface TimeBarProps {
  /** Seconds. @since 1.0.0 */
  duration: number;
  /** Where it is (s). @since 1.0.0 */
  time: number;
  /** It runs on by itself from `time` at `rate` (no re-render per frame): pass a new `time` only when the player reports one. @since 1.0.0 */
  playing?: boolean;
  /** @since 1.0.0 */
  rate?: number;
  /** Click or drag to seek; called once, where the pointer is let go. @since 1.0.0 */
  onSeek?: (time: number) => void;
  /** @since 1.0.0 */
  label?: string;
}
/** A track's position (what has played, in the accent), to seek in. @since 1.0.0 */
export const TimeBar = bind<TimeBarProps>()(Kit.TimeBar);

