// The Cockpit as one feature (docs/64; kernel/features.ts): its methods (CockpitMethods,
// protocol cockpit.ts; cockpit.toggle only asks the app to show or hide its window), its startup
// job (the Operator's conversations and windows, migrate.ts) and its teardown. The service acts through the core's own methods
// (CoreContext.call), gated by TOOL_ACCESS (tools/), and asks the AI service for each turn on
// the smart tier; it is made with the first call, one per core.

import type { CockpitMethods } from "@cmd/protocol";
import type { CoreContext } from "../kernel/context.ts";
import type { Feature } from "../kernel/features.ts";
import type { HandlerSlice } from "../kernel/handlers.ts";
import { toolsOf } from "../tools/feature.ts";
import { checkName, NAME_SCHEMA, nameInput, nameSystem, type NamerAnswer } from "../agents/namer.ts";
import { CockpitService } from "./service.ts";
import { migrateOperator } from "./migrate.ts";

const services = new WeakMap<CoreContext, CockpitService>();

/** The core's Cockpit, made on first use. */
export function cockpitOf(core: CoreContext): CockpitService {
  let s = services.get(core);
  if (!s) {
    s = new CockpitService({
      workspaces: () => core.workspaces.list().filter((w) => w.closedAt === null),
      call: (m, p) => core.call(m, p as never),
      agent: (r) => core.ai.agent({ ...r, tier: "smart", purpose: "cockpit" }),
      broadcast: (e) => core.broadcast(e),
      acting: (call) => toolsOf(core).show(call),
      onAgent: (fn) => void core.agents.on("updated", fn),
      onCommandEnd: (fn) => void core.panes.on("osc", (id, ev) => ev.type === "prompt" && ev.mark === "D" && fn(id, ev.exitCode ?? null)),
      onServing: (fn) => void core.actions.on("url", fn),
      agentGone: (id) => {
        const a = core.agents.get(id);
        return !a || a.state === "exited";
      },
      notify: (n) => core.notifications.info(n.title, n.body),
      // A terminal's window is its pane: its tool calls are found with the terminal's other events too.
      record: (e) => core.data.record(e.windowId && core.panes.get(e.windowId) ? { ...e, paneId: e.windowId } : e),
      name: async (turns) => {
        if (!core.ai.ready("cockpit.name")) return null;
        const input = nameInput({ current: null, turns: turns.map((t) => ({ at: t.at, prompt: t.prompt, files: [], final: t.final })), others: [], project: null });
        const r = await core.ai.object<NamerAnswer>({ tier: "fast", purpose: "cockpit.name", background: true, system: nameSystem(), prompt: input, schema: NAME_SCHEMA as unknown as Record<string, unknown>, effort: "minimal", maxOutputTokens: 300, temperature: 0 });
        const checked = checkName(r.value.name, [], null);
        return checked.problem ? null : checked.name;
      },
      db: core.store.db,
      approvals: toolsOf(core).approvals,
    });
    services.set(core, s);
  }
  return s;
}

export const cockpitFeature = {
  id: "cockpit",
  handlers: (core: CoreContext): HandlerSlice<keyof CockpitMethods> => ({
    "cockpit.get": () => cockpitOf(core).get(),
    "cockpit.send": (p) => (cockpitOf(core).send(p.text ?? "", p.selected ?? null, p.attachments ?? []), null),
    "cockpit.stop": () => (cockpitOf(core).stop(), null),
    "cockpit.reset": () => (cockpitOf(core).reset(), null),
    "cockpit.history": () => cockpitOf(core).history(),
    "cockpit.open": (p) => (cockpitOf(core).open(p.id), null),
    "cockpit.direction": (p) => cockpitOf(core).directions(!!p.ended),
    "cockpit.setDirection": (p) => cockpitOf(core).setDirection(p),
    // `cmd cockpit`: the window is the app's (main/cockpit.ts), the core passes the request on.
    "cockpit.toggle": () => (core.broadcast({ type: "cockpit.toggle" }), null),
  }),
  // The Operator's conversations become past ones here, once; its windows on the board go (docs/64, Retiring the Operator).
  startup: {
    label: "Moving the Operator into the Cockpit",
    run: (core: CoreContext) => {
      migrateOperator(core.store.db);
      for (const w of core.windows.others()) if (w.kind === "operator") core.windows.close(w.id);
    },
  },
  dispose: (core: CoreContext) => services.get(core)?.dispose(),
} satisfies Feature;
