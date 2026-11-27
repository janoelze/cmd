// cmd.confirm and cmd.alert: the app's questions and failures as the kit's alerts
// (ask(), shown by the <Alerts/> each page mounts), not macOS's native box.

import { ask, type AlertTone } from "@cmd/ui";

export interface ConfirmOptions {
  message: string;
  detail?: string;
  /** The confirm button's label: the verb ("Close Workspace", "Move to Trash"). */
  confirm: string;
  /** danger: it can't be undone (the confirm is red); warning (default): worth a second look. */
  tone?: AlertTone;
  /** The text the question is about, as it is (a paste). */
  preview?: string;
}

/** Ask before doing something; true when confirmed (Escape and Cancel are false). */
export async function confirm(o: ConfirmOptions): Promise<boolean> {
  const { value } = await ask({
    tone: o.tone ?? "warning",
    title: o.message,
    detail: o.detail,
    preview: o.preview,
    buttons: [
      { value: "cancel", label: "Cancel" },
      { value: "ok", label: o.confirm, primary: true },
    ],
  });
  return value === "ok";
}

/** Something couldn't be done, and why: only OK (Escape too). */
export async function alert(o: { message: string; detail?: string; tone?: AlertTone }): Promise<void> {
  await ask({ tone: o.tone ?? "danger", title: o.message, detail: o.detail, buttons: [{ value: "cancel", label: "OK", primary: true }] });
}
