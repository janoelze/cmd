// Menu: actions in a popover (a list with icons, details, shortcuts and a row's ⋯), anchored to
// the control that opens it. Native menus (cmd.contextMenu) stay native; this is for menus
// that need more than one can show.

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { ICON, iconNode, type IconLike } from "./icon.tsx";
import { IconButton } from "./button.tsx";
import { Popover, type Align, type Placement } from "./overlay.tsx";

const cls = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

/** How a menu item was chosen: with ⌘ held (open in a new window), say. */
export interface MenuChoice {
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export interface MenuItemProps {
  label: ReactNode;
  /** A second line, dim. */
  detail?: ReactNode;
  icon?: IconLike;
  shortcut?: string;
  /** Before the shortcut, at the row's end: a status dot, say. */
  accessory?: ReactNode;
  /** The current choice: a checkmark, or a tinted row in a `marks="row"` menu. */
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** For the host's own styling of one item (an attention mark, say). */
  className?: string;
  /** Type-ahead matches this (default: the label, if it is text). */
  text?: string;
  onSelect: (how: MenuChoice) => void;
  /** Right-click on the item: the menu closes first. */
  onContextMenu?: () => void;
  /**
   * What else the item can do: a ⋯ at the row's end (shown while it is highlighted), → on
   * the keyboard and a right-click (unless onContextMenu says otherwise) run it after the
   * menu closes. The host opens the item's actions, as their own menu.
   */
  onMore?: () => void;
}

const TYPEAHEAD_MS = 700;

/**
 * Actions in a popover. It opens on the checked item (else none); arrow keys,
 * Home and End move the highlight (it follows the pointer too), Enter chooses,
 * typing jumps to an item. Choosing closes it; Escape and Tab close it and give
 * the anchor its focus back.
 */
export function Menu({
  anchor,
  open,
  onClose,
  items,
  width = 240,
  maxWidth,
  matchWidth,
  placement,
  align,
  marks = "check",
  inline,
  label,
  className,
}: {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  /** null is a separator; a string is a section heading. */
  items: readonly (MenuItemProps | null | string)[];
  /** A fixed width (240 by default), or "content": as wide as its widest item, up to maxWidth. */
  width?: number | "content";
  maxWidth?: number;
  /** As wide as the anchor (a popup button's menu). */
  matchWidth?: boolean;
  placement?: Placement;
  align?: Align;
  /** How the checked item shows: a checkmark column (default), or its row tinted and no column. */
  marks?: "check" | "row";
  /** Each detail beside its label, dim, instead of on a second line: one line per item. */
  inline?: boolean;
  label?: string;
  className?: string;
}) {
  const choosable = items.map((it, i) => (it && typeof it === "object" && !it.disabled ? i : -1)).filter((i) => i >= 0);
  const checked = items.findIndex((it) => !!it && typeof it === "object" && !!it.checked);
  const [active, setActive] = useState(-1);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  useEffect(() => {
    if (!open) return;
    setActive(checked);
    requestAnimationFrame(() => list.current?.focus());
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (active >= 0) list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const dismiss = (refocus: boolean) => {
    onClose();
    if (refocus) anchor.current?.focus();
  };
  const choose = (i: number, how: MenuChoice) => {
    const it = items[i];
    if (!it || typeof it !== "object" || it.disabled) return;
    onClose();
    it.onSelect(how);
  };
  const keys = (e: KeyboardEvent) => {
    const at = choosable.indexOf(active);
    const go = (n: number) => (e.preventDefault(), setActive(choosable[(n + choosable.length) % choosable.length] ?? -1));
    const more = active >= 0 ? (items[active] as MenuItemProps).onMore : undefined;
    if (e.key === "ArrowDown") go(at < 0 ? 0 : at + 1);
    else if (e.key === "ArrowRight" && more) (e.preventDefault(), onClose(), more());
    else if (e.key === "ArrowUp") go(at < 0 ? -1 : at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(-1);
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (active >= 0) choose(active, e);
    } else if (e.key === "Tab") {
      e.preventDefault();
      dismiss(true);
    } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      // Type-ahead, like a native menu: what was typed in quick succession.
      const t = typed.current;
      t.text = (e.timeStamp - t.at < TYPEAHEAD_MS ? t.text : "") + e.key.toLowerCase();
      t.at = e.timeStamp;
      const hit = choosable.find((i) => {
        const it = items[i] as MenuItemProps;
        const text = it.text ?? (typeof it.label === "string" ? it.label : "");
        return text.toLowerCase().startsWith(t.text);
      });
      if (hit !== undefined) setActive(hit);
    }
  };
  return (
    <Popover
      anchor={anchor}
      open={open}
      onClose={(why) => dismiss(why === "escape")}
      role="menu"
      label={label}
      width={matchWidth ? anchor.current?.offsetWidth : width}
      maxWidth={maxWidth}
      placement={placement}
      align={align}
      className={cls("ui-menu", className)}
    >
      <div ref={list} tabIndex={-1} className="ui-menu-list" data-marks={marks} data-inline={inline || undefined} onKeyDown={keys}>
        {items.map((it, i) =>
          it === null ? (
            <div key={i} className="ui-menu-sep" role="separator" />
          ) : typeof it === "string" ? (
            <div key={i} className="ui-menu-heading">
              {it}
            </div>
          ) : (
            <div
              key={i}
              data-i={i}
              role={it.checked === undefined ? "menuitem" : "menuitemradio"}
              // Named by the label alone, not its detail (a path) or shortcut.
              aria-label={it.text ?? (typeof it.label === "string" ? it.label : undefined)}
              aria-description={typeof it.detail === "string" ? it.detail : undefined}
              aria-checked={it.checked}
              aria-disabled={it.disabled || undefined}
              className={cls("ui-menu-item", it.className)}
              data-active={i === active || undefined}
              data-danger={it.danger || undefined}
              onPointerMove={() => !it.disabled && setActive(i)}
              onClick={(e) => choose(i, e)}
              onContextMenu={
                (it.onContextMenu ?? it.onMore) &&
                ((e) => {
                  e.preventDefault();
                  onClose();
                  (it.onContextMenu ?? it.onMore)!();
                })
              }
            >
              {marks === "check" && <span className="ui-menu-check">{it.checked && iconNode("check", ICON.control, "bold")}</span>}
              {it.icon != null && <span className="ui-menu-icon">{iconNode(it.icon, ICON.row)}</span>}
              <span className="ui-menu-text">
                <span className="ui-menu-label">{it.label}</span>
                {it.detail && <span className="ui-menu-detail">{it.detail}</span>}
              </span>
              {it.accessory != null && <span className="ui-menu-accessory">{it.accessory}</span>}
              {it.shortcut && (
                <kbd className="ui-kbd" data-plain>
                  {it.shortcut}
                </kbd>
              )}
              {it.onMore && <IconButton className="ui-menu-more" icon="dots-three" size="sm" label="More" tabIndex={-1} onClick={(e) => (e.stopPropagation(), onClose(), it.onMore!())} />}
            </div>
          ),
        )}
      </div>
    </Popover>
  );
}
