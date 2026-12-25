// The views file across launches (docs/28 §3): a rebuild cut short starts over at the next
// one, a finished one doesn't run again, and what a cmd that stored the version first may
// have lost comes back.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@cmd/protocol";
import { DataService } from "../src/data/service.ts";
import { ActivityView } from "../src/data/views/activity.ts";
import { SessionsView } from "../src/data/views/sessions.ts";
import { ViewsStore } from "../src/data/views/views.ts";
import { inlinePacer, type Pacer } from "../src/kernel/scheduler.ts";
import { rmTemp } from "./tmp.ts";

let dir: string;
let data: DataService;
let views: ViewsStore;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-views-"));
  data = new DataService({ file: path.join(dir, "events.sqlite"), recordedBy: "test", settings: () => DEFAULT_SETTINGS });
});
afterEach(() => {
  views.close();
  data.dispose();
  rmTemp(dir);
});

/** A launch: the views file opened (again), its views as the core makes them. */
function launch(pace: Pacer = inlinePacer) {
  try {
    views?.close();
  } catch {}
  views = new ViewsStore(path.join(dir, "views.sqlite"));
  return { activity: new ActivityView(data, views, { deferRebuild: true, pace }), sessions: new SessionsView(views, data, { deferRebuild: true, pace }) };
}
const due = (v: ReturnType<typeof launch>) => [v.activity.needsRebuild, v.sessions.needsRebuild];
const catchUp = async (v: ReturnType<typeof launch>) => (await v.activity.catchUp(), await v.sessions.catchUp());

/** Three agents with a turn each and three sessions, more than a rebuild step (5000 seqs) apart. */
function fill() {
  const v = new ActivityView(data, new ViewsStore(null));
  for (const a of ["a1", "a2", "a3"]) {
    for (const [i, name] of ["UserPromptSubmit", "Stop"].entries()) v.insert({ at: 1000 + i, agent: "claude", name, payload: { hook_event_name: name, session_id: a, prompt: "do it" } }, `p-${a}`, a);
    data.record({ id: `m-${a}`, at: 1000, type: "transcript.message", source: "transcript:claude", sessionId: `claude:${a}`, text: "do it", data: { role: "user" } });
    data.store.db.exec(`UPDATE sqlite_sequence SET seq = seq + 6000 WHERE name = 'events'`);
  }
}
const have = (v: ReturnType<typeof launch>) => [["a1", "a2", "a3"].filter((a) => v.activity.turns(a).length), v.sessions.list({}).map((s) => s.id).sort()];
const ALL = [["a1", "a2", "a3"], ["a1", "a2", "a3"]];

describe("a view's rebuild", () => {
  it("cut short, starts over at the next launch; finished, it doesn't run again", async () => {
    fill();
    // The core stops at the first pause: one agent and one session in.
    const stopped = launch({ ...inlinePacer, yield: () => new Promise<void>(() => {}) });
    void stopped.activity.catchUp();
    void stopped.sessions.catchUp();
    expect(have(stopped)).toEqual([["a1"], ["a1"]]);
    const next = launch();
    expect(due(next)).toEqual([true, true]);
    await catchUp(next);
    expect(have(next)).toEqual(ALL);
    expect(due(launch())).toEqual([false, false]);
  });

  it("asked for later (a forget) and cut short, runs again too", async () => {
    fill();
    await catchUp(launch());
    const stopped = launch({ ...inlinePacer, yield: () => new Promise<void>(() => {}) });
    void stopped.activity.rebuild();
    void stopped.sessions.rebuild();
    const next = launch();
    expect(due(next)).toEqual([true, true]);
    await catchUp(next);
    expect(have(next)).toEqual(ALL);
  });

  it("tells listeners of turns saved while it runs, not of those it replays", async () => {
    fill();
    const told: string[] = [];
    const v = launch();
    v.activity.onTurn((t) => told.push(t.agentId));
    const running = v.activity.catchUp();
    v.activity.saveTurn({ ...v.activity.turns("a1")[0]!, agentId: "live" }); // between two steps
    await running;
    expect(told).toEqual(["live"]);
  });

  it("finds the agents by index seeks, not by reading every hook event", async () => {
    fill();
    const { db } = data.store;
    const prepare = db.prepare.bind(db);
    const plans: string[] = [];
    db.prepare = (sql) => {
      if (/^SELECT (DISTINCT )?agent_id/.test(sql)) plans.push(...(prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(sql.includes("?") ? [""] : [])) as { detail: string }[]).map((r) => r.detail));
      return prepare(sql);
    };
    await launch().activity.catchUp();
    db.prepare = prepare;
    expect(plans).toEqual([expect.stringContaining("SEARCH events USING COVERING INDEX events_agent (agent_id>?)")]);
  });

  it("of an empty log ends at once and isn't due again", async () => {
    await catchUp(launch());
    expect(due(launch())).toEqual([false, false]);
  });
});

describe("a view an older cmd wrote", () => {
  /** As a cmd before 0.34.2 left it: the version stored, no cursor. */
  const old = () => views.db.exec(`UPDATE view_versions SET cursor = 0`);

  it("gets back the sessions and the agents' turns a rebuild cut short lost", async () => {
    fill();
    await catchUp(launch());
    old();
    views.db.exec(`DELETE FROM sessions WHERE id IN ('a2', 'a3'); DELETE FROM turns WHERE agent_id = 'a3'; UPDATE turns SET doc = json_set(doc, '$.files', json('[{"path":"kept.ts","change":"M"}]')) WHERE agent_id = 'a1'`);
    const next = launch();
    expect(due(next)).toEqual([true, true]);
    await catchUp(next);
    expect(have(next)).toEqual(ALL);
    // A turn that was there is left alone: the files git saw change aren't in the log.
    expect(next.activity.turns("a1")[0]!.files).toMatchObject([{ path: "kept.ts" }]);
    expect(due(launch())).toEqual([false, false]);
  });

  it("is looked at once and left alone when nothing is missing", async () => {
    fill();
    await catchUp(launch());
    old();
    views.db.exec(`UPDATE sessions SET title = 'as it was'`);
    const next = launch();
    await catchUp(next);
    expect(next.sessions.list({}).map((s) => s.title)).toEqual(["as it was", "as it was", "as it was"]);
    expect(due(launch())).toEqual([false, false]);
  });
});
