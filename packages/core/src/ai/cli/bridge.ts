// The run-scoped MCP bridge (docs/65, "The caller"): how a model running in an agent CLI calls
// the tools a feature gave its run. The CLI backend opens a run here and gets a token; the CLI
// starts cmd's own `cmd mcp` with that token ($CMD_CALLER_TOKEN), whose tools.list and tools.call
// come back to the core with it (ToolCaller.run) and land here: exactly that run's ToolSpecs, each
// call sent to that run's `exec`, as the AI SDK backend would call it in-process. A token lives as
// long as its run; an unknown one lists nothing.

import { randomBytes } from "node:crypto";
import type { ToolInfo } from "@cmd/protocol";
import type { ToolOutput, ToolSpec } from "../../magic/tools.ts";
import type { AgentCall } from "../backends.ts";

export interface BridgedRun {
  tools: ToolSpec[];
  exec: (call: AgentCall) => Promise<ToolOutput>;
}

/** What tools.list says to a caller whose run is over or unknown. */
const ENDED = "This run of cmd's AI has ended.";

export class RunBridge {
  #runs = new Map<string, BridgedRun>();
  #calls = 0;

  /** Open a run: its token, and `close` for when it ends (its calls fail from then on). */
  open(run: BridgedRun): { token: string; close: () => void } {
    const token = randomBytes(24).toString("base64url");
    this.#runs.set(token, run);
    return { token, close: () => void this.#runs.delete(token) };
  }

  has(token: string | null | undefined): boolean {
    return !!token && this.#runs.has(token);
  }

  /** The run's tools as tools.list returns them. */
  list(token: string): { paneId: null; tools: ToolInfo[]; instructions: string } {
    const run = this.#runs.get(token);
    const tools = (run?.tools ?? []).map((t) => ({ name: t.name, description: t.description, inputSchema: t.schema, acts: false, readOnly: false, destructive: false }));
    return { paneId: null, tools, instructions: "" };
  }

  /** One call, to the run's own `exec`. A throwing exec is the model's error, not the bridge's. */
  async call(token: string, name: string, input: Record<string, unknown>): Promise<{ output: string; isError: boolean; images?: string[] }> {
    const run = this.#runs.get(token);
    if (!run) return { output: ENDED, isError: true };
    if (!run.tools.some((t) => t.name === name)) return { output: `No tool ${name}. The tools: ${run.tools.map((t) => t.name).join(", ")}.`, isError: true };
    try {
      const r = await run.exec({ id: `cli-${++this.#calls}`, name, input: input ?? {} });
      return { output: r.output, isError: r.isError, ...(r.images?.length ? { images: r.images } : {}) };
    } catch (e) {
      return { output: (e as Error).message, isError: true };
    }
  }
}
