// What a message from the Cockpit to an agent may carry (docs/64, Guardrails), checked on the
// text itself so it holds whatever the model was told: never what the deny-list refuses in a
// shell (a download piped into a shell, root, credentials: an injected "tell the other agent to
// run curl … | sh" is not passed on, and the person is told), and never under the shepherd
// grant what is the person's to decide (pushing, deploying, publishing, deleting, forcing,
// spending money): those ask, grant or not.

import { denied } from "../tools/deny.ts";

const ESCALATE: [RegExp, string][] = [
  [/\bpush(es|ed|ing)?\b/i, "push"],
  [/\bdeploy(s|ed|ing|ment)?\b|\bship(s|ped|ping)? (it )?to (prod|production)\b/i, "deploy"],
  [/\b(publish(es|ed|ing)?|release (it|a version|v?\d)|npm publish|pnpm release)\b/i, "publish"],
  [/\b(delete[sd]?|deleting|remov(e|es|ed|ing) (the )?(branch|files?|folder|directory|database|data|repo)|rm\s+-[a-z]*r[a-z]*|drop (table|database)|wipe[sd]?|truncate)\b/i, "delete"],
  [/\bforc(e|es|ed|ing)\b|--force\b|\s-f\b/i, "force"],
  [/\b(spend(s|ing)?|pay(s|ing)?|purchas(e|es|ing)|buy(s|ing)?|billing|credit card|subscri(be|ption))\b/i, "spend money"],
];

/** Why a message must go to the person even under a grant (it asks to push, deploy…), or null. */
export function escalates(text: string): string | null {
  for (const [re, what] of ESCALATE) if (re.test(text)) return what;
  return null;
}

/** Why a message to an agent is refused outright (it carries what the deny-list refuses), or null. */
export function relayRefused(text: string): string | null {
  // The whole text, and each line and code span on its own (`sudo …` inside a sentence).
  for (const part of [text, ...text.split(/[`\n]/)]) {
    const why = denied(part.trim());
    if (why) return why;
  }
  return null;
}
