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
import { Monitors, monitorOf, monitorsText, type Spend } from "./monitors.ts";
import { workDay } from "./brief.ts";
import { str, type Input, type ToolContext } from "../tools/kit.ts";

/** How often timers and the budget are checked. */
const TICK_MS = 15_000;
const ticks = new WeakMap<CoreContext, NodeJS.Timeout>();

/** `watch`: create (the default), cancel or list. */
async function watch(monitors: Monitors, i: Input, b: ToolContext): Promise<string> {
  const what = str(i.do) ?? "create";
  if (what === "list") return monitorsText(monitors.list());
  if (what === "cancel") {
    const id = str(i.id)?.trim() ?? "";
    if (!monitors.cancel(id)) throw new Error(`no monitor ${id}: watch list shows them`);
    return `Stopped ${id}.`;
  }
  if (what !== "create") throw new Error("do is create, cancel or list");
  const m = monitors.add(await monitorOf(i, b, Date.now()));
  return `Watching as ${m.id}: ${m.label}.${m.next ? ` First at ${new Date(m.next).toTimeString().slice(0, 5)}.` : ""} It wakes you with your note when it fires.`;
}

const services = new WeakMap<CoreContext, CockpitService>();
const monitorsByCore = new WeakMap<CoreContext, Monitors>();

/** The core's monitors (monitors.ts), made with its Cockpit. */
export function monitorsOf(core: CoreContext): Monitors {
  cockpitOf(core);
  return monitorsByCore.get(core)!;
}

/** The day's Cockpit turns from the log, for the token budget after a restart. */
const spentToday = (core: CoreContext): Spend[] =>
  core.data.query({ types: ["cockpit.turn"], at: [workDay(), Date.now() + 1], by: "time", order: "asc", limit: 5000 }).map((e) => {
    const d = e.data as { tokens?: { in: number; out: number }; woke?: boolean };
    return { at: e.at, tokens: (d.tokens?.in ?? 0) + (d.tokens?.out ?? 0), woke: !!d.woke };
  });

/** The core's Cockpit, made on first use. */
export function cockpitOf(core: CoreContext): CockpitService {
  let s = services.get(core);
  if (!s) {
    const service = (): CockpitService => services.get(core)!;
    const monitors = new Monitors({
      db: core.store.db,
      now: () => Date.now(),
      limits: () => ({ wakeups: Number(core.settings.settings["cockpit.wakeups"] ?? 12), tokens: Number(core.settings.settings["cockpit.budget"] ?? 2_000_000) }),
      agent: (id) => core.agents.get(id) ?? null,
      pane: (id) => core.panes.get(id) ?? null,
      screen: (id) => core.panes.read(id, 200),
      workspaceName: (id) => core.workspaces.get(id)?.name ?? "a closed workspace",
      textMatches: (seq, expr) => core.data.textMatching([seq], expr).has(seq),
      fire: (fires) => service().fire(fires),
      held: (text) => service().held(text),
      resume: () => service().resume(),
      changed: (m) => core.broadcast({ type: "cockpit.changed", monitors: m }),
      waiting: () => service().waiting(),
      spent: () => spentToday(core),
    });
    monitorsByCore.set(core, monitors);
    core.agents.on("updated", (a) => monitors.agentChanged(a));
    core.panes.on("osc", (id, ev) => ev.type === "prompt" && ev.mark === "D" && monitors.commandEnded(id, ev.exitCode ?? null));
    core.panes.on("output", (id, data) => monitors.output(id, data));
    core.panes.on("removed", (id) => monitors.paneRemoved(id));
    core.data.on("recorded", (e) => monitors.event(e));
    s = new CockpitService({
      wake: () => monitors.wake(),
      spent: (x) => monitors.spend(x),
      report: (paneId, line, text) => monitors.reported(paneId, line, text),
      watch: (i, b) => watch(monitors, i, b),
      integration: () => !!core.settings.settings["agents.integration"],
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
    // An agent that ends takes its shepherd grant with it (gone from the tracker: removed, or exited with workers left).
    const svc = s;
    core.agents.on("removed", (id) => svc.shepherd.exited(id));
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
    "cockpit.monitors": () => monitorsOf(core).list(),
    "cockpit.grants": () => cockpitOf(core).shepherd.grants(),
    "cockpit.unwatch": (p) => {
      if (!monitorsOf(core).cancel(p.id)) throw new Error(`no monitor ${p.id}`);
      return null;
    },
  }),
  // The Operator's conversations become past ones here, once; its windows on the board go (docs/64, Retiring the Operator).
  startup: {
    label: "Moving the Operator into the Cockpit",
    run: (core: CoreContext) => {
      migrateOperator(core.store.db);
      // Monitors outlive restarts: read back, timers checked every few seconds.
      const monitors = monitorsOf(core);
      monitors.load();
      const timer = setInterval(() => monitors.tick(), TICK_MS);
      timer.unref?.();
      ticks.set(core, timer);
      for (const w of core.windows.others()) if (w.kind === "operator") core.windows.close(w.id);
    },
  },
  dispose: (core: CoreContext) => {
    clearInterval(ticks.get(core));
    monitorsByCore.get(core)?.dispose();
    services.get(core)?.dispose();
  },
} satisfies Feature;
