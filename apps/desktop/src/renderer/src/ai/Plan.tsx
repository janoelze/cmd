// Settings → AI → Claude Plan (docs/65): whether Claude Code is installed, the account it's
// signed in to, and the plan's state while cmd uses it (ready, or at its limit until it resets).
// The switch and the rest are ordinary settings rows under it (layout.ts). Asks the core to look
// again when shown (ai.plans.check), since signing in happens outside cmd.

import { useEffect, useState } from "react";
import type { AiPlanStatus } from "@cmd/protocol";
import { Button, FormRow, FormSection } from "@cmd/ui";
import { cmd } from "../lib/bridge.ts";
import { useAiStatus } from "./status.ts";

const WINDOWS: Record<string, string> = { five_hour: "session", seven_day: "week" };

/** A reset time as people read it: the time today, else the day and time. */
export function resetText(at: number, now = Date.now()): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

/** The row's note: what the plan's state means for cmd, and its tone. */
export function planNote(st: AiPlanStatus): { text: string; tone: "accent" | "warning" | "danger" | "dim" } {
  const who = st.account ? `Signed in as ${st.account}${st.plan ? ` (${st.plan})` : ""}.` : "Signed in.";
  switch (st.state) {
    case "missing":
      return { text: "Not installed. Install Claude Code, then run “claude login” in a terminal.", tone: "dim" };
    case "signedOut":
      return { text: st.error && /API key/.test(st.error) ? `${st.error} Run “claude login” to use your plan.` : "Not signed in to a Claude plan. Run “claude login” in a terminal.", tone: "warning" };
    case "error":
      return { text: `Couldn't ask Claude Code who's signed in${st.error ? `: ${st.error}` : "."}`, tone: "danger" };
    case "limited":
      return { text: `${who} Limit reached${st.limit?.resetsAt ? `, resets ${resetText(st.limit.resetsAt)}` : ""}.`, tone: "warning" };
    case "off":
      return { text: who, tone: "dim" };
    default:
      return st.error ? { text: st.error, tone: "danger" } : { text: `${who} Ready.`, tone: "accent" };
  }
}

/** How much of each limit window is used, as the last run said: "Session 4% · week 19% used". */
export function usedText(used: Record<string, number> | undefined): string | null {
  const parts = Object.entries(used ?? {})
    .filter(([w]) => WINDOWS[w])
    .map(([w, u], i) => `${i ? WINDOWS[w] : WINDOWS[w]!.charAt(0).toUpperCase() + WINDOWS[w]!.slice(1)} ${Math.round(u * 100)}%`);
  return parts.length ? `${parts.join(" · ")} used` : null;
}

export function ClaudePlan() {
  const st = useAiStatus()?.plans?.["claude-code"];
  const [busy, setBusy] = useState(false);
  const check = () => {
    if (!cmd.has("ai.plans.check")) return; // an older core
    setBusy(true);
    void cmd.call("ai.plans.check", {}).finally(() => setBusy(false));
  };
  useEffect(check, []);
  if (!st) return null;
  const note = planNote(st);
  const used = st.enabled ? usedText(st.used) : null;
  return (
    <FormSection title="Claude Plan">
      <FormRow title="Claude Code" description={[st.version ? `Version ${st.version}` : null, used].filter(Boolean).join(" · ") || undefined} note={note.text} noteTone={note.tone}>
        <Button disabled={busy} onClick={check}>
          Check Again
        </Button>
      </FormRow>
    </FormSection>
  );
}
