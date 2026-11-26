// Settings → AI → Claude Plan, ChatGPT Plan, Gemini Plan (docs/65): whether each agent CLI is
// installed, the account it's signed in to (when it says), and the plan's state while cmd uses it
// (ready, or at its limit until it resets). The switch and the rest are ordinary settings rows
// under it (layout.ts). Asks the core to look again when shown (ai.plans.check), since signing in
// happens outside cmd.

import { useEffect, useState, type ReactNode } from "react";
import { AI_CLI_PROVIDER_IDS, AI_CLI_PROVIDERS, type AiCliProvider, type AiPlanStatus } from "@cmd/protocol";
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

/** The section's title: "Claude Plan". */
export const planTitle = (id: AiCliProvider) => ({ "claude-code": "Claude Plan", codex: "ChatGPT Plan", "gemini-cli": "Gemini Plan" })[id];

/** The row's note: what the plan's state means for cmd, and its tone. */
export function planNote(st: AiPlanStatus, id: AiCliProvider = "claude-code"): { text: string; tone: "accent" | "warning" | "danger" | "dim" } {
  const def = AI_CLI_PROVIDERS[id];
  const who = st.account ? `Signed in as ${st.account}${st.plan ? ` (${st.plan})` : ""}.` : "Signed in.";
  switch (st.state) {
    case "missing":
      return { text: `Not installed. Install ${def.title}, then run “${def.login}” in a terminal.`, tone: "dim" };
    case "signedOut":
      return { text: st.error && /API key/.test(st.error) ? `${st.error} Run “${def.login}” to use your plan.` : `Not signed in to a ${def.plan}. Run “${def.login}” in a terminal.`, tone: "warning" };
    case "error":
      return { text: `Couldn't ask ${def.title} who's signed in${st.error ? `: ${st.error}` : "."}`, tone: "danger" };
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

/** One CLI's status row; Codex and Gemini show only once found (a person without them has nothing to switch on). */
export function CliPlan({ id }: { id: AiCliProvider }) {
  const st = useAiStatus()?.plans?.[id];
  const [busy, setBusy] = useState(false);
  const check = () => {
    if (!cmd.has("ai.plans.check")) return; // an older core
    setBusy(true);
    void cmd.call("ai.plans.check", {}).finally(() => setBusy(false));
  };
  useEffect(check, []);
  if (!st || (id !== "claude-code" && st.state === "missing" && !st.enabled)) return null;
  const note = planNote(st, id);
  const used = st.enabled ? usedText(st.used) : null;
  return (
    <FormSection title={planTitle(id)}>
      <FormRow title={AI_CLI_PROVIDERS[id].title} description={[st.version ? `Version ${st.version}` : null, used].filter(Boolean).join(" · ") || undefined} note={note.text} noteTone={note.tone}>
        <Button disabled={busy} onClick={check}>
          Check Again
        </Button>
      </FormRow>
    </FormSection>
  );
}

/** The plan whose switch is this setting key, if it is one. */
export const planOf = (key: string): AiCliProvider | undefined => AI_CLI_PROVIDER_IDS.find((p) => AI_CLI_PROVIDERS[p].enabled === key);

/** A plan's settings section with its status before it; Codex's and Gemini's are left out while the CLI isn't found (unless it's switched on). */
export function PlanSection({ id, children }: { id: AiCliProvider; children: ReactNode }) {
  const st = useAiStatus()?.plans?.[id];
  if (st?.state === "missing" && !st.enabled && id !== "claude-code") return null;
  return (
    <>
      <CliPlan id={id} />
      {children}
    </>
  );
}
