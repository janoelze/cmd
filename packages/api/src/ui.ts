// @cmd/api/ui: cmd's UI kit for plugins, opt-in (with @cmd/api/react). A curated set of
// @cmd/ui's components under prop types the API owns: each binding below is checked by
// tsc, so a kit change that stops accepting these props fails here, and gets an adapter
// rather than breaking plugins. The host provides this module at run time (never bundled
// into a plugin), so plugins always draw with the app's current kit and tokens.

import type { ReactElement, ReactNode, RefObject } from "react";
import * as Kit from "@cmd/ui";
import { bind } from "./ui-bind.ts";

export * from "./ui-window.ts";

/** A Phosphor icon's name ("timer", "caret-down"). @since 1.0.0 */
export type IconName = Kit.IconName;
/** An icon by name, or any element as a mark of its own. @since 1.0.0 */
export type IconLike = IconName | ReactElement;
/** A tone: what a badge, callout, progress or toast says by colour. @since 1.0.0 */
export type Tone = "neutral" | "accent" | "success" | "warning" | "danger";
/** A step of the spacing scale, in multiples of 4px (--space-*). @since 1.0.0 */
export type Space = 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10 | 12;
/** A control's size. @since 1.0.0 */
export type Size = "sm" | "md" | "lg";
/** A status dot's state: an agent's ("needs", "working", "done", "idle"), "unseen", "off", or a tone. @since 1.0.0 */
export type DotState = "needs" | "unseen" | "working" | "done" | "idle" | "off" | Tone;
/** A choice of a Segmented or Select: its value, or the value with a label and icon. @since 1.0.0 */
export type Option<T extends string> = T | { value: T; label?: ReactNode; icon?: IconLike; disabled?: boolean };

// ── window pieces ────────────────────────────────────────

/**
 * What a View shows instead of its content: loading, empty (nothing yet), no results (after a
 * filter) or an error, each with its title, a line and an action.
 * @since 1.0.0
 */
export type ViewState =
  | { kind: "loading"; title?: ReactNode }
  | { kind: "empty"; icon?: IconName; title: ReactNode; text?: ReactNode; action?: ReactNode }
  | { kind: "noResults"; title?: ReactNode; text?: ReactNode; action?: ReactNode }
  | { kind: "error"; title: ReactNode; text?: ReactNode; action?: ReactNode };

/** @since 1.0.0 */
export interface ViewProps {
  /** A WindowToolbar (or Toolbar) along its top. @since 1.0.0 */
  toolbar?: ReactNode;
  /** Shown in place of the body: loading, empty, no results, an error. @since 1.0.0 */
  state?: ViewState | null;
  /** A line along its bottom. @since 1.0.0 */
  footer?: ReactNode;
  /** The window's inset around the content. @since 1.0.0 */
  inset?: boolean;
  /** The body scrolls (default true). @since 1.0.0 */
  scroll?: boolean;
  /** @since 1.0.0 */
  children?: ReactNode;
}
/** A window's content: a toolbar, a body that scrolls, a footer. @since 1.0.0 */
export const View = bind<ViewProps>()(Kit.View);

/** @since 1.0.0 */
export interface StackProps {
  /** @since 1.0.0 */
  gap?: Space;
  /** Padding: a step, or "inset" for the window's. @since 1.0.0 */
  pad?: Space | "inset";
  /** @since 1.0.0 */
  align?: "start" | "center" | "end" | "stretch";
  /** Fill the space it is in. @since 1.0.0 */
  grow?: boolean;
  /** @since 1.0.0 */
  children: ReactNode;
}
/** Children in a column, `gap` apart. @since 1.0.0 */
export const Stack = bind<StackProps>()(Kit.Stack);

/** @since 1.0.0 */
export interface InlineProps {
  /** @since 1.0.0 */
  gap?: Space;
  /** @since 1.0.0 */
  align?: "start" | "center" | "end" | "stretch" | "baseline";
  /** "between": the first and last at the ends. @since 1.0.0 */
  justify?: "start" | "between" | "end";
  /** @since 1.0.0 */
  wrap?: boolean;
  /** @since 1.0.0 */
  grow?: boolean;
  /** @since 1.0.0 */
  children: ReactNode;
}
/** Children in a row, `gap` apart. @since 1.0.0 */
export const Inline = bind<InlineProps>()(Kit.Inline);

/** @since 1.0.0 */
export interface ToolbarProps {
  /** Its line: under it (default), over it, or none. @since 1.0.0 */
  edge?: "top" | "bottom" | "none";
  /** The accessible name. @since 1.0.0 */
  label?: string;
  /** @since 1.0.0 */
  children: ReactNode;
}
/** A bar of controls, for View's `toolbar`. @since 1.0.0 */
export const Toolbar = bind<ToolbarProps>()(Kit.Toolbar);

/** @since 1.0.0 */
export interface ListProps {
  /** Arrow keys move between rows. @since 1.0.0 */
  nav?: boolean;
  /** @since 1.0.0 */
  children: ReactNode;
}
/** Rows. @since 1.0.0 */
export const List = bind<ListProps>()(Kit.List);

/** @since 1.0.0 */
export interface ListRowProps {
  /** @since 1.0.0 */
  selected?: boolean;
  /** Faded. @since 1.0.0 */
  dim?: boolean;
  /** Indent, for a row under another. @since 1.0.0 */
  depth?: number;
  /** @since 1.0.0 */
  onClick?: () => void;
  /** @since 1.0.0 */
  onDoubleClick?: () => void;
  /** @since 1.0.0 */
  onContextMenu?: () => void;
  /** A tooltip. @since 1.0.0 */
  tip?: string;
  /** The row's parts, in order: ListRowIcon, ListRowContent, ListRowEnd. @since 1.0.0 */
  children: ReactNode;
}
/** A row of a List. @since 1.0.0 */
export const ListRow = bind<ListRowProps>()(Kit.ListRow);

/** @since 1.0.0 */
export interface ListRowIconProps {
  /** @since 1.0.0 */
  icon: IconLike;
  /** A status light on the icon. @since 1.0.0 */
  light?: DotState;
}
/** A row's icon. @since 1.0.0 */
export const ListRowIcon = bind<ListRowIconProps>()(Kit.ListRowIcon);

/** @since 1.0.0 */
export interface ListRowContentProps {
  /** @since 1.0.0 */
  title: ReactNode;
  /** Beside the title, dim (a folder, a host). @since 1.0.0 */
  place?: ReactNode;
  /** A second line. @since 1.0.0 */
  detail?: ReactNode;
  /** @since 1.0.0 */
  mono?: boolean;
}
/** A row's text. @since 1.0.0 */
export const ListRowContent = bind<ListRowContentProps>()(Kit.ListRowContent);

/** @since 1.0.0 */
export interface ListRowEndProps {
  /** @since 1.0.0 */
  children: ReactNode;
}
/** What sits at a row's end: a value, a badge. @since 1.0.0 */
export const ListRowEnd = bind<ListRowEndProps>()(Kit.ListRowEnd);

// ── text and data ────────────────────────────────────────

/** @since 1.0.0 */
export interface TextProps {
  /** @since 1.0.0 */
  tone?: "dim" | Tone;
  /** @since 1.0.0 */
  size?: "2xs" | "xs" | "sm" | "md" | "base" | "lg" | "xl" | "display";
  /** @since 1.0.0 */
  mono?: boolean;
  /** @since 1.0.0 */
  strong?: boolean;
  /** One line, cut with an ellipsis. @since 1.0.0 */
  truncate?: boolean;
  /** A value to copy (a path, a hash): selectable. @since 1.0.0 */
  select?: boolean;
  /** @since 1.0.0 */
  children: ReactNode;
}
/** @since 1.0.0 */
export const Text = bind<TextProps>()(Kit.Text);

/** @since 1.0.0 */
export interface StatProps {
  /** @since 1.0.0 */
  label: ReactNode;
  /** @since 1.0.0 */
  value: ReactNode;
  /** @since 1.0.0 */
  unit?: ReactNode;
  /** A change beside it ("+12%"). @since 1.0.0 */
  delta?: ReactNode;
  /** @since 1.0.0 */
  deltaTone?: Tone;
  /** @since 1.0.0 */
  onSelect?: () => void;
}
/** A number to read at a glance, with its label. @since 1.0.0 */
export const Stat = bind<StatProps>()(Kit.Stat);

/** @since 1.0.0 */
export interface KeyValueProps {
  /** Pairs of a label and its value. @since 1.0.0 */
  items: readonly (readonly [ReactNode, ReactNode])[];
  /** @since 1.0.0 */
  mono?: boolean;
}
/** Labels and their values, in two columns. @since 1.0.0 */
export const KeyValue = bind<KeyValueProps>()(Kit.KeyValue);

/** @since 1.0.0 */
export interface BadgeProps {
  /** @since 1.0.0 */
  tone?: Tone;
  /** @since 1.0.0 */
  size?: "sm" | "md";
  /** Filled. @since 1.0.0 */
  solid?: boolean;
  /** A tooltip. @since 1.0.0 */
  tip?: string;
  /** @since 1.0.0 */
  children: ReactNode;
}
/** @since 1.0.0 */
export const Badge = bind<BadgeProps>()(Kit.Badge);

/** @since 1.0.0 */
export interface StatusDotProps {
  /** @since 1.0.0 */
  state?: DotState;
  /** @since 1.0.0 */
  size?: "sm" | "md";
  /** The accessible name. @since 1.0.0 */
  label?: string;
}
/** @since 1.0.0 */
export const StatusDot = bind<StatusDotProps>()(Kit.StatusDot);

/** @since 1.0.0 */
export interface CalloutProps {
  /** @since 1.0.0 */
  tone?: Tone;
  /** @since 1.0.0 */
  title?: ReactNode;
  /** @since 1.0.0 */
  children?: ReactNode;
  /** Buttons at its end. @since 1.0.0 */
  actions?: ReactNode;
  /** Shows a close button. @since 1.0.0 */
  onDismiss?: () => void;
  /** Its icon, or false for none; by default the tone's. @since 1.0.0 */
  icon?: IconLike | false;
  /** One small line. @since 1.0.0 */
  compact?: boolean;
}
/** A message in a box: a note, a warning, an error. @since 1.0.0 */
export const Callout = bind<CalloutProps>()(Kit.Callout);

/** @since 1.0.0 */
export interface EmptyStateProps {
  /** @since 1.0.0 */
  icon?: IconLike;
  /** What's missing. @since 1.0.0 */
  title?: ReactNode;
  /** How to get some. @since 1.0.0 */
  children?: ReactNode;
  /** A button. @since 1.0.0 */
  action?: ReactNode;
  /** @since 1.0.0 */
  compact?: boolean;
}
/** What a view shows when it has nothing. @since 1.0.0 */
export const EmptyState = bind<EmptyStateProps>()(Kit.EmptyState);

/** @since 1.0.0 */
export interface CodeBlockProps {
  /** @since 1.0.0 */
  children: ReactNode;
  /** Scrolls past this height (px; default 180). @since 1.0.0 */
  maxHeight?: number;
  /** @since 1.0.0 */
  tone?: "danger";
}
/** Code or output, in the code font. @since 1.0.0 */
export const CodeBlock = bind<CodeBlockProps>()(Kit.CodeBlock);

/** @since 1.0.0 */
export interface SpinnerProps {
  /** px; default 12. @since 1.0.0 */
  size?: number;
  /** @since 1.0.0 */
  label?: string;
}
/** @since 1.0.0 */
export const Spinner = bind<SpinnerProps>()(Kit.Spinner);

/** @since 1.0.0 */
export interface ProgressProps {
  /** 0–1; absent: indeterminate. @since 1.0.0 */
  value?: number;
  /** @since 1.0.0 */
  tone?: Tone;
  /** @since 1.0.0 */
  width?: number | string;
  /** @since 1.0.0 */
  label?: string;
}
/** @since 1.0.0 */
export const Progress = bind<ProgressProps>()(Kit.Progress);

/** @since 1.0.0 */
export interface IconProps {
  /** @since 1.0.0 */
  name: IconName;
  /** Points; default 14. @since 1.0.0 */
  size?: number;
  /** @since 1.0.0 */
  weight?: "light" | "regular" | "bold" | "fill";
}
/** A Phosphor icon by name. @since 1.0.0 */
export const Icon = bind<IconProps>()(Kit.Icon);

// ── controls ─────────────────────────────────────────────

/** @since 1.0.0 */
export interface ButtonProps {
  /** @since 1.0.0 */
  variant?: "default" | "primary" | "danger" | "ghost";
  /** @since 1.0.0 */
  size?: Size;
  /** Before the label. @since 1.0.0 */
  icon?: IconLike;
  /** Shows a spinner and disables it. @since 1.0.0 */
  busy?: boolean;
  /** Shown pressed (a toggle that is on). @since 1.0.0 */
  pressed?: boolean;
  /** @since 1.0.0 */
  disabled?: boolean;
  /** A tooltip. @since 1.0.0 */
  title?: string;
  /** @since 1.0.0 */
  onClick?: () => void;
  /** @since 1.0.0 */
  children?: ReactNode;
}
/** @since 1.0.0 */
export const Button = bind<ButtonProps>()(Kit.Button);

/** @since 1.0.0 */
export interface IconButtonProps {
  /** @since 1.0.0 */
  icon: IconLike;
  /** The tooltip and the accessible name. @since 1.0.0 */
  label: string;
  /** Its shortcut, shown in the tooltip. @since 1.0.0 */
  shortcut?: string;
  /** @since 1.0.0 */
  size?: Size;
  /** Ghost (default) for bars; default for a filled square beside other controls. @since 1.0.0 */
  variant?: "ghost" | "default";
  /** @since 1.0.0 */
  pressed?: boolean;
  /** @since 1.0.0 */
  disabled?: boolean;
  /** @since 1.0.0 */
  onClick?: () => void;
}
/** A button that is only an icon. @since 1.0.0 */
export const IconButton = bind<IconButtonProps>()(Kit.IconButton);

/** @since 1.0.0 */
export interface SwitchProps {
  /** @since 1.0.0 */
  checked: boolean;
  /** @since 1.0.0 */
  onChange: (checked: boolean) => void;
  /** The accessible name. @since 1.0.0 */
  label: string;
  /** @since 1.0.0 */
  size?: "sm" | "md";
  /** @since 1.0.0 */
  disabled?: boolean;
}
/** An on/off switch. @since 1.0.0 */
export const Switch = bind<SwitchProps>()(Kit.Switch);

/** @since 1.0.0 */
export interface CheckboxProps {
  /** @since 1.0.0 */
  checked: boolean;
  /** @since 1.0.0 */
  onChange: (checked: boolean) => void;
  /** The label; clicking it toggles too. @since 1.0.0 */
  children?: ReactNode;
  /** A line under the label. @since 1.0.0 */
  description?: ReactNode;
  /** @since 1.0.0 */
  disabled?: boolean;
}
/** @since 1.0.0 */
export const Checkbox = bind<CheckboxProps>()(Kit.Checkbox);

/** @since 1.0.0 */
export interface SegmentedProps<T extends string> {
  /** @since 1.0.0 */
  value: T;
  /** @since 1.0.0 */
  options: readonly Option<T>[];
  /** @since 1.0.0 */
  onChange: (value: T) => void;
  /** @since 1.0.0 */
  size?: Size;
  /** The accessible name. @since 1.0.0 */
  label?: string;
  /** Stretch to the width it is in. @since 1.0.0 */
  fill?: boolean;
}
/** A few choices side by side, one chosen. @since 1.0.0 */
export const Segmented: <T extends string>(props: SegmentedProps<T>) => ReactNode = Kit.Segmented;

/** @since 1.0.0 */
export interface SelectProps<T extends string> {
  /** @since 1.0.0 */
  value: T;
  /** @since 1.0.0 */
  options: readonly Option<T>[];
  /** @since 1.0.0 */
  onChange: (value: T) => void;
  /** @since 1.0.0 */
  size?: Size;
  /** @since 1.0.0 */
  width?: number | string;
  /** The accessible name. @since 1.0.0 */
  label?: string;
  /** @since 1.0.0 */
  disabled?: boolean;
}
/** A popup of choices. @since 1.0.0 */
export const Select: <T extends string>(props: SelectProps<T>) => ReactNode = Kit.Select;

/** @since 1.0.0 */
export interface TextFieldProps {
  /** @since 1.0.0 */
  value: string;
  /** Every keystroke. @since 1.0.0 */
  onChange?: (value: string) => void;
  /** Enter or leaving the field, when the text changed; Escape reverts. @since 1.0.0 */
  onCommit?: (value: string) => void;
  /** @since 1.0.0 */
  placeholder?: string;
  /** @since 1.0.0 */
  size?: Size;
  /** In the code font (commands, paths, keys). @since 1.0.0 */
  code?: boolean;
  /** @since 1.0.0 */
  icon?: IconLike;
  /** CSS width; default 240px. @since 1.0.0 */
  width?: number | string;
  /** The width it is in. @since 1.0.0 */
  fill?: boolean;
  /** @since 1.0.0 */
  invalid?: boolean;
  /** @since 1.0.0 */
  disabled?: boolean;
  /** @since 1.0.0 */
  autoFocus?: boolean;
  /** The accessible name, when no row labels it. @since 1.0.0 */
  "aria-label"?: string;
}
/** @since 1.0.0 */
export const TextField = bind<TextFieldProps>()(Kit.TextField);

/** @since 1.0.0 */
export interface SearchFieldProps {
  /** @since 1.0.0 */
  value: string;
  /** @since 1.0.0 */
  onChange: (value: string) => void;
  /** Default "Search". @since 1.0.0 */
  placeholder?: string;
  /** Inside it at the end: a count of matches. @since 1.0.0 */
  status?: ReactNode;
  /** @since 1.0.0 */
  size?: Size;
  /** @since 1.0.0 */
  width?: number | string;
  /** @since 1.0.0 */
  fill?: boolean;
  /** @since 1.0.0 */
  autoFocus?: boolean;
}
/** @since 1.0.0 */
export const SearchField = bind<SearchFieldProps>()(Kit.SearchField);

/** @since 1.0.0 */
export interface NumberFieldProps {
  /** @since 1.0.0 */
  value: number;
  /** @since 1.0.0 */
  onChange: (value: number) => void;
  /** @since 1.0.0 */
  min?: number;
  /** @since 1.0.0 */
  max?: number;
  /** @since 1.0.0 */
  step?: number;
  /** @since 1.0.0 */
  unit?: string;
  /** @since 1.0.0 */
  label?: string;
  /** @since 1.0.0 */
  width?: number;
  /** @since 1.0.0 */
  disabled?: boolean;
}
/** A number with steppers. @since 1.0.0 */
export const NumberField = bind<NumberFieldProps>()(Kit.NumberField);

// ── overlays ─────────────────────────────────────────────

/** @since 1.0.0 */
export interface MenuItem {
  /** @since 1.0.0 */
  label: ReactNode;
  /** A second line, dim. @since 1.0.0 */
  detail?: ReactNode;
  /** @since 1.0.0 */
  icon?: IconLike;
  /** @since 1.0.0 */
  shortcut?: string;
  /** The current choice. @since 1.0.0 */
  checked?: boolean;
  /** @since 1.0.0 */
  danger?: boolean;
  /** @since 1.0.0 */
  disabled?: boolean;
  /** @since 1.0.0 */
  onSelect: () => void;
}

/** @since 1.0.0 */
export interface MenuProps {
  /** The element it opens from. @since 1.0.0 */
  anchor: RefObject<HTMLElement | null>;
  /** @since 1.0.0 */
  open: boolean;
  /** @since 1.0.0 */
  onClose: () => void;
  /** null is a separator, a string a heading. @since 1.0.0 */
  items: readonly (MenuItem | null | string)[];
  /** px, or "content": as wide as its widest item. @since 1.0.0 */
  width?: number | "content";
  /** @since 1.0.0 */
  label?: string;
}
/** A menu that opens from an element (a button's). @since 1.0.0 */
export const Menu = bind<MenuProps>()(Kit.Menu);

/** @since 1.0.0 */
export interface DialogProps {
  /** @since 1.0.0 */
  open: boolean;
  /** @since 1.0.0 */
  onClose: () => void;
  /** @since 1.0.0 */
  title?: ReactNode;
  /** @since 1.0.0 */
  children: ReactNode;
  /** Its buttons, at the bottom. @since 1.0.0 */
  actions?: ReactNode;
  /** px; default 440. @since 1.0.0 */
  width?: number;
  /** False while something runs that shouldn't be abandoned. @since 1.0.0 */
  dismissable?: boolean;
}
/** A sheet over the app window. @since 1.0.0 */
export const Dialog = bind<DialogProps>()(Kit.Dialog);

/** @since 1.0.0 */
export interface ToastOptions {
  /** @since 1.0.0 */
  tone?: Tone;
  /** A button in it ("Undo"). @since 1.0.0 */
  action?: { label: string; run: () => void };
  /** ms; 0 keeps it until dismissed. Default 4000. @since 1.0.0 */
  duration?: number;
  /** @since 1.0.0 */
  icon?: IconLike;
}
/** A brief message at the bottom of the app window; returns its id. @since 1.0.0 */
export const toast: (message: ReactNode, options?: ToastOptions) => number = Kit.toast;
