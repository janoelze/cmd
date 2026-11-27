// Alerts: cmd's own warning, info and confirm sheets, instead of the native macOS alert.
// AlertDialog draws one; ask() opens one from anywhere and resolves with the button
// pressed (an <Alerts/> mounted once per page shows them, one at a time, in order).

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "./button.tsx";
import { Checkbox } from "./choice.tsx";
import { iconNode, type IconLike } from "./icon.tsx";
import { Dialog } from "./overlay.tsx";

/** What an alert is about: something to know, something to weigh, or something that can't be undone or went wrong. */
export type AlertTone = "info" | "warning" | "danger";

export interface AlertButton<V extends string = string> {
  /** What it returns when pressed. */
  value: V;
  label: string;
  /** The answer the alert recommends: drawn as the primary (danger in a danger alert), Return presses it, it takes focus. */
  primary?: boolean;
  /** Not the primary's colour even in a danger alert ("Don't Save" beside "Save"). */
  destructive?: boolean;
}

export interface AlertOptions<V extends string = string> {
  tone?: AlertTone;
  /** By default the tone's (info, warning, warning-octagon). */
  icon?: IconLike;
  /** The question or what happened, in a short sentence. */
  title: ReactNode;
  /** What it means, what happens next. */
  detail?: ReactNode;
  /** Text that the answer is about, as it is (a paste, a command, an error's output). */
  preview?: ReactNode;
  /** Buttons left to right; the primary goes last. Default: one OK. */
  buttons?: AlertButton<V>[];
  /** The value Escape and a click outside give (none: they press nothing, the alert stays). Default "cancel" when a button has it. */
  cancel?: V | null;
  /** A checkbox across from the buttons ("Don't ask again"). */
  check?: { label: string; checked?: boolean };
}

const TONE_ICON: Record<AlertTone, IconLike> = { info: "info", warning: "warning", danger: "warning-octagon" };

/**
 * A short question or message over the window, in cmd's look instead of macOS's:
 * an icon in the tone's colour, a title, what it means, and buttons, the
 * recommended one last. Escape answers `cancel`. Use it to confirm something
 * that can't be undone, to choose between a few ways on, or to say that
 * something failed. A form or a list belongs in a Dialog.
 */
export function AlertDialog<V extends string = string>({
  open,
  onAnswer,
  tone = "warning",
  icon,
  title,
  detail,
  preview,
  buttons = [{ value: "ok" as V, label: "OK", primary: true }],
  cancel,
  check,
  checked,
  onCheck,
}: AlertOptions<V> & {
  open: boolean;
  /** A button's value, or the cancel value on Escape. */
  onAnswer: (value: V) => void;
  checked?: boolean;
  onCheck?: (v: boolean) => void;
}) {
  const esc = cancel !== undefined ? cancel : (buttons.find((b) => b.value === "cancel")?.value ?? null);
  const primary = buttons.find((b) => b.primary) ?? buttons[buttons.length - 1];
  return (
    <Dialog
      open={open}
      onClose={() => esc != null && onAnswer(esc)}
      dismissable={esc != null}
      width={420}
      position="center"
      className="ui-alert"
      label={typeof title === "string" ? title : undefined}
      actions={buttons.map((b) => (
        <Button key={b.value} variant={b === primary ? (tone === "danger" ? "danger" : "primary") : undefined} data-destructive={b.destructive || undefined} autoFocus={b === primary} onClick={() => onAnswer(b.value)}>
          {b.label}
        </Button>
      ))}
    >
      <div className="ui-alert-main" data-tone={tone}>
        <span className="ui-alert-badge">{iconNode(icon ?? TONE_ICON[tone], 18, "fill")}</span>
        <div className="ui-alert-column">
          <div className="ui-alert-text">
            <div className="ui-alert-title">{title}</div>
            {detail && <div className="ui-alert-detail">{detail}</div>}
          </div>
          {preview != null && <pre className="ui-alert-preview">{preview}</pre>}
          {check && (
            <Checkbox checked={!!checked} onChange={(v) => onCheck?.(v)}>
              {check.label}
            </Checkbox>
          )}
        </div>
      </div>
    </Dialog>
  );
}

// ── ask() ──────────────────────────────────────────────

interface Pending {
  id: number;
  opts: AlertOptions;
  resolve: (a: { value: string | null; checked: boolean }) => void;
}
let queue: Pending[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

/**
 * Show an alert and wait for the answer: the button's value (null if Escape had
 * no cancel to give) and the checkbox. Several asked at once show one after the
 * other. Needs an <Alerts/> mounted.
 */
export function ask<V extends string = string>(opts: AlertOptions<V>): Promise<{ value: V | null; checked: boolean }> {
  return new Promise((resolve) => {
    queue = [...queue, { id: nextId++, opts: opts as AlertOptions, resolve: resolve as Pending["resolve"] }];
    emit();
  });
}

/** Shows what ask() opens, the first in line; mount it once per page, like the Toaster. */
export function Alerts() {
  const list = useSyncExternalStore(
    (fn) => (listeners.add(fn), () => listeners.delete(fn)),
    () => queue,
  );
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const head = list[0];
  if (!head) return null;
  const isChecked = checked[head.id] ?? !!head.opts.check?.checked;
  return (
    <AlertDialog
      key={head.id}
      open
      {...head.opts}
      checked={isChecked}
      onCheck={(v) => setChecked((c) => ({ ...c, [head.id]: v }))}
      onAnswer={(value) => {
        queue = queue.filter((p) => p !== head);
        emit();
        head.resolve({ value, checked: isChecked });
      }}
    />
  );
}
