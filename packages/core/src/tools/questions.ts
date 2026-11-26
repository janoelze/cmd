// A question on a terminal's screen (docs/64, the Cockpit's approvals): an agent stopped at a
// menu it draws itself ("Do you trust the files in this folder?" with ❯ 1. Yes, proceed /
// 2. No, exit). Read from the screen's last lines, so the caller can say what is asked and an
// approval can say in plain words which answer the keys pick.

export interface ScreenQuestion {
  /** The question's line ("Do you trust the files in this folder?"); null when only the options show. */
  question: string | null;
  options: string[];
  /** The option the cursor (❯) is on. */
  selected: number;
}

/** Box-drawing and padding the agents' menus are framed with. */
const FRAME = /[│┃╭╮╰╯─━┌┐└┘|]/g;
const OPTION = /^(❯|›|>|→)?\s*(\d+)[.)]\s+(.+)$/;

/** The menu at the bottom of a screen, if there is one: its numbered options, the one marked, the question above. */
export function screenQuestion(screen: string): ScreenQuestion | null {
  const lines = screen.split("\n").map((l) => l.replace(FRAME, " ").trim());
  // The last run of numbered options, one of them marked.
  let end = -1;
  for (let i = lines.length - 1; i >= 0; i--) if (OPTION.test(lines[i]!)) {
    end = i;
    break;
  }
  if (end < 0) return null;
  let start = end;
  while (start > 0 && (OPTION.test(lines[start - 1]!) || (!lines[start - 1] && OPTION.test(lines[start - 2] ?? "")))) start--;
  const rows = lines.slice(start, end + 1).filter((l) => OPTION.test(l)).map((l) => OPTION.exec(l)!);
  const selected = rows.findIndex((m) => !!m[1]);
  if (rows.length < 2 || selected < 0) return null;
  let question: string | null = null;
  for (let i = start - 1; i >= Math.max(0, start - 12); i--) {
    const l = lines[i]!;
    if (/\?\s*$/.test(l)) {
      question = l;
      break;
    }
  }
  return { question, options: rows.map((m) => m[3]!.trim()), selected };
}

/** The option `keys` would pick (up and down move, enter picks); null when they don't pick one. */
export function picked(q: ScreenQuestion, keys: string[]): string | null {
  let at = q.selected;
  for (const k of keys) {
    if (k === "down") at = Math.min(at + 1, q.options.length - 1);
    else if (k === "up") at = Math.max(at - 1, 0);
    else if (k === "enter") return q.options[at] ?? null;
    else return null;
  }
  return null;
}

/** What starting an agent says about a question it stopped at: the question, its answers, and how to answer it. */
export function questionHint(q: ScreenQuestion): string {
  const opts = q.options.map((o, i) => `${i + 1}. ${o}${i === q.selected ? " (marked)" : ""}`).join(" / ");
  return `It stopped at a question on its screen${q.question ? `: “${q.question}”` : ""} (${opts}). Answer it with type and keys (enter picks the marked one; down, then enter, the next): the person approves the answer on a card, so don't ask them in words.`;
}
