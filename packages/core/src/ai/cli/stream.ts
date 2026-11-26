// Reading Claude Code's stream-json (docs/65): the pieces of its messages the CLI backend uses,
// as pure functions. The limit messages are partly undocumented, so each is read defensively:
//
// - `rate_limit_event` (seen 2026-11-26, Claude Code 2.1.332): { rate_limit_info: { status:
//   "allowed" | "allowed_warning" | "rejected", resetsAt: <unix s>, rateLimitType: "five_hour"…,
//   overageStatus, overageDisabledReason, isUsingOverage, unifiedWindows: { five_hour:
//   { utilization: 0.04, resetsAt, status }, seven_day: {…} } } }
// - `system/api_retry`: { attempt, max_retries, retry_delay_ms, error_status, error:
//   "rate_limit" | "billing_error" | "authentication_failed" | … }
// - the result's (or an assistant message's) text when a limit is reached: "You've hit your
//   session limit · resets 6pm", "Claude AI usage limit reached|1764100000".

import type { ModelMessage } from "ai";
import type { AiPlanLimit } from "@cmd/protocol";
import type { Usage } from "../backends.ts";

// ── limits ───────────────────────────────────────────────

interface RateLimitWindow {
  utilization?: number;
  resetsAt?: number;
  status?: string;
}

export interface RateLimitInfo {
  status?: string;
  resetsAt?: number;
  rateLimitType?: string;
  unifiedWindows?: Record<string, RateLimitWindow>;
}

const WINDOW_WORDS: Record<string, string> = { five_hour: "session", seven_day: "weekly", seven_day_opus: "weekly Opus", seven_day_sonnet: "weekly Sonnet" };

/** What a rate_limit_event says: the windows' use, and the limit when one is reached. */
export function readRateLimit(info: RateLimitInfo | undefined): { used: Record<string, number>; limit: AiPlanLimit | null } {
  const used: Record<string, number> = {};
  for (const [name, w] of Object.entries(info?.unifiedWindows ?? {})) if (typeof w?.utilization === "number") used[name] = w.utilization;
  if (info?.status !== "rejected") return { used, limit: null };
  // The window that said no: the event's own type, else the first rejected window.
  const rejected = Object.entries(info.unifiedWindows ?? {}).find(([, w]) => w?.status === "rejected");
  const window = info.rateLimitType ?? rejected?.[0];
  const resets = info.resetsAt ?? rejected?.[1].resetsAt;
  return { used, limit: { window, ...(typeof resets === "number" ? { resetsAt: resets * 1000 } : {}), message: `You've hit your ${WINDOW_WORDS[window ?? ""] ?? "usage"} limit` } };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * When a limit message says it resets ("resets 6pm", "resets 3:30pm", "resets Oct 7 at 3am",
 * maybe with a time zone in brackets, read as local time): ms, the next such time after `now`.
 */
export function parseResetTime(text: string, now = Date.now()): number | undefined {
  const m = /resets\s+(?:(?<mon>[a-z]{3})[a-z]*\s+(?<day>\d{1,2})(?:,?\s+at)?\s+)?(?<h>\d{1,2})(?::(?<min>\d{2}))?\s*(?<ap>am|pm)/i.exec(text);
  if (!m?.groups) return undefined;
  const g = m.groups;
  let h = Number(g.h) % 12;
  if (g.ap!.toLowerCase() === "pm") h += 12;
  const d = new Date(now);
  d.setHours(h, Number(g.min ?? 0), 0, 0);
  if (g.mon) {
    const month = MONTHS.indexOf(g.mon.toLowerCase());
    if (month < 0) return undefined;
    d.setMonth(month, Number(g.day));
    if (d.getTime() <= now) d.setFullYear(d.getFullYear() + 1);
  } else if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** A limit in a message's text, else null. */
export function limitInText(text: string, now = Date.now()): AiPlanLimit | null {
  const epoch = /usage limit reached\|(\d{9,})/i.exec(text);
  if (epoch) return { resetsAt: Number(epoch[1]) * 1000, message: "You've hit your usage limit" };
  const hit = /hit your (?:(session|weekly|daily|opus|sonnet|usage)\s+)?limit/i.exec(text) ?? /(session|weekly|usage) limit reached/i.exec(text);
  if (!hit) return null;
  const word = (hit[1] ?? "usage").toLowerCase();
  const window = word === "session" ? "five_hour" : word === "weekly" ? "seven_day" : undefined;
  const resetsAt = parseResetTime(text, now);
  return { ...(window ? { window } : {}), ...(resetsAt ? { resetsAt } : {}), message: text.trim().split("\n")[0]!.slice(0, 200) };
}

// ── usage ────────────────────────────────────────────────

export interface ResultUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

/** A result's usage as cmd counts it; the CLI's dollar figure is a list-price estimate, nothing billed on a plan. */
export function usageOfResult(u: ResultUsage | undefined, costUSD: number | undefined): Usage {
  return {
    input: u?.input_tokens ?? 0,
    output: u?.output_tokens ?? 0,
    cacheRead: u?.cache_read_input_tokens ?? 0,
    cacheWrite: u?.cache_creation_input_tokens ?? 0,
    ...(typeof costUSD === "number" ? { estimateUSD: costUSD } : {}),
  };
}

// ── history ──────────────────────────────────────────────

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** A message's text: its text parts, with tool calls and results as short notes. */
export function messageText(m: ModelMessage): string {
  if (typeof m.content === "string") return m.content;
  return (m.content as { type: string; text?: string; toolName?: string; input?: unknown; output?: unknown }[])
    .map((p) => {
      if (p.type === "text") return p.text ?? "";
      if (p.type === "tool-call") return `[called ${p.toolName} ${clip(JSON.stringify(p.input ?? {}), 300)}]`;
      if (p.type === "tool-result") {
        const o = p.output as { value?: unknown } | undefined;
        return `[${p.toolName} returned ${clip(typeof o?.value === "string" ? o.value : JSON.stringify(o?.value ?? o ?? ""), 600)}]`;
      }
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

/**
 * What a CLI run is sent when it can't resume a session: the earlier conversation as a
 * transcript, then the newest message. Only the newest when there's nothing before it.
 */
export function promptOf(messages: ModelMessage[], fromLast = false): string {
  const last = messages[messages.length - 1];
  const newest = last ? messageText(last) : "";
  const before = fromLast ? [] : messages.slice(0, -1).filter((m) => m.role === "user" || m.role === "assistant" || m.role === "tool");
  if (!before.length) return newest;
  const lines = before.map((m) => `${m.role === "user" ? "Person" : m.role === "tool" ? "Tool" : "You"}: ${messageText(m)}`);
  return `<conversation_so_far>\n${lines.join("\n\n")}\n</conversation_so_far>\n\n${newest}`;
}
