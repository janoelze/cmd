// The end of an agent's own transcript as a conversation (transcript.tail): what a
// worker (docs/66) said and did last, for its detail sheet. Reads only the file's last
// part, so a long worker costs the same as a short one.

import fs from "node:fs/promises";
import type { Agent, TranscriptEntry } from "@cmd/protocol";
import { parseClaude, type ConversationEntry } from "./parser.ts";

/** How much of the file's end is read; a worker's last steps fit many times over. */
const TAIL_BYTES = 512 * 1024;
/** One entry's text at most: a long answer is cut, the sheet shows its result whole from the agent. */
const ENTRY_CHARS = 4000;

export async function transcriptTail(a: Agent | null, limit = 40, bytes = TAIL_BYTES): Promise<TranscriptEntry[]> {
  const file = a?.native.transcriptPath;
  if (!a || !file || a.kind !== "claude") return [];
  let text: string;
  try {
    const h = await fs.open(file, "r");
    try {
      const { size } = await h.stat();
      const from = Math.max(0, size - bytes);
      const buf = Buffer.alloc(size - from);
      await h.read(buf, 0, buf.length, from);
      text = buf.toString("utf8");
      // Started mid-line: that line is half a JSON object.
      if (from > 0) text = text.slice(text.indexOf("\n") + 1);
    } finally {
      await h.close();
    }
  } catch {
    return []; // not written yet, or gone
  }
  const out: ConversationEntry[] = [];
  parseClaude(text, file, out, { sidechain: true });
  const n = Math.max(1, Math.min(200, limit));
  return out.slice(-n).map((e) => ({ role: e.role, text: e.text.length > ENTRY_CHARS ? e.text.slice(0, ENTRY_CHARS - 1) + "…" : e.text, ...(e.at ? { at: e.at } : {}) }));
}
