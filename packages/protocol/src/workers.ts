// Claude's workers in cmd's UI (docs/66): what a worker's detail sheet reads beside its Agent.

import type { AgentId } from "./model.ts";

/** One step of an agent's conversation, from its transcript (transcript.tail): a prompt, an answer, or a tool it used ("Read: src/a.ts"). */
export interface TranscriptEntry {
  role: "user" | "assistant" | "tool";
  text: string;
  at?: number;
}

export interface WorkersMethods {
  /** The last `limit` (40) steps of an agent's own transcript, e.g. a worker's; none when it has no transcript of its own. */
  "transcript.tail": { params: { agentId: AgentId; limit?: number }; result: { entries: TranscriptEntry[] } };
}
