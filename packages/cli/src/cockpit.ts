// `cmd cockpit …`: the Cockpit (docs/64) from a shell over the cockpit.* methods (protocol
// cockpit.ts): show or hide its window (no arguments), send it a message (with files attached), read the conversation, stop
// it, start a new one or go back to a past one, list or edit the direction it keeps, and list or stop its monitors.

import path from "node:path";
import type { CockpitItem, DirectionEntry, DirectionKind } from "@cmd/protocol";
import type { Connection } from "@cmd/protocol/node";

type Client = Connection["client"];

export const COCKPIT_HELP = `  cockpit                             show or hide the Cockpit (⇧⌘C in cmd)
  cockpit [say] TEXT [--attach FILE…] tell the Cockpit something (files go as their paths)
  cockpit log [--json]                the conversation so far
  cockpit stop | new                  stop its turn; start a new conversation
  cockpit history | open ID           past conversations; go back to one
  cockpit direction [--all] [--json]  the direction it keeps (--all: ended ones too)
  cockpit direction add TEXT [--kind strategic|tactical] [--until DATE|done]
  cockpit direction edit ID TEXT | end ID | delete ID
  cockpit monitors [--json]           what it watches, when each fires next, and the wake-up budget
  cockpit unwatch ID                  stop a monitor`;

const fail = (m: string) => (console.error(`cmd: ${m}`), 2);

/** A message, with the files given by --attach as absolute paths. */
async function say(client: Client, text: string, opt: Record<string, unknown>): Promise<number> {
  const attach = (Array.isArray(opt.attach) ? opt.attach : typeof opt.attach === "string" ? [opt.attach] : []).map((p) => path.resolve(String(p)));
  if (!text && !attach.length) return fail("say what you'd like done");
  await client.call("cockpit.send", { text, attachments: attach });
  return 0;
}

const line = (e: DirectionEntry) => `${e.id.padEnd(6)} ${e.kind.padEnd(9)} ${(e.about ?? "everything").padEnd(24)} ${e.text}${e.endedAt ? "  (ended)" : ""}`;

const itemLine = (i: CockpitItem): string => {
  switch (i.kind) {
    case "user":
      return `you: ${i.text}${i.attachments?.length ? ` [${i.attachments.map((a) => a.name).join(", ")}]` : ""}`;
    case "text":
      return i.text;
    case "tool":
      return `  ${i.state === "done" ? "✓" : i.state === "waiting" ? "?" : i.state === "running" ? "…" : "✗"} ${i.workspace ? `${i.workspace} › ` : ""}${i.why}`;
    case "direction":
      return `  ✓ ${i.change === "ended" ? "Direction ended" : "Noted as direction"}: ${i.entry.text}`;
    case "decision":
      return `  ⇢ ${i.text}${i.direction ? ` (${i.extrapolated ? "extrapolated from" : "per"} “${i.direction.text}”)` : ""}${i.overruled ? " [overruled]" : ""}`;
    case "event":
    case "monitor-fire":
      return `  · ${i.text}`;
    case "error":
      return `  ! ${i.text}`;
  }
};

export async function cockpitCommand(client: Client, pos: string[], opt: Record<string, unknown>): Promise<number> {
  const [sub, ...rest] = pos;
  const json = !!opt.json;
  switch (sub) {
    case undefined:
      // Files alone go as a message; otherwise the window is the app's to show or hide.
      if (opt.attach) return say(client, "", opt);
      await client.call("cockpit.toggle", {});
      return 0;
    case "say":
      return say(client, rest.join(" ").trim(), opt);
    case "log": {
      const c = await client.call("cockpit.get", {});
      if (json) return console.log(JSON.stringify(c, null, 2)), 0;
      console.log(c.items.map(itemLine).join("\n") || "Nothing said yet.");
      if (c.busy) console.log("  (working…)");
      return 0;
    }
    case "stop":
      await client.call("cockpit.stop", {});
      return 0;
    case "new":
      await client.call("cockpit.reset", {});
      return 0;
    case "monitors": {
      const m = await client.call("cockpit.monitors", {});
      if (json) return console.log(JSON.stringify(m, null, 2)), 0;
      const hm = (t: number) => new Date(t).toTimeString().slice(0, 5);
      for (const x of m.monitors) console.log(`${x.id.padEnd(5)} ${(x.next ? `at ${hm(x.next)}` : "on event").padEnd(9)} ${x.label}\n${"".padEnd(16)}→ ${x.note}`);
      if (!m.monitors.length) console.log("No monitors.");
      console.log(`\nWake-ups this hour: ${m.wakeups.used} of ${m.wakeups.limit} · tokens today: ${m.tokens.used.toLocaleString("en-US")} of ${m.tokens.limit.toLocaleString("en-US")}${m.hold ? ` · on hold until ${hm(m.hold.until)} (${m.waiting} waiting)` : ""}`);
      return 0;
    }
    case "unwatch":
      if (!rest[0]) return fail("unwatch which monitor? (cmd cockpit monitors)");
      await client.call("cockpit.unwatch", { id: rest[0] });
      return 0;
    case "history": {
      const past = await client.call("cockpit.history", {});
      if (json) return console.log(JSON.stringify(past, null, 2)), 0;
      for (const p of past) console.log(`${p.id}  ${new Date(p.at).toISOString().slice(0, 16).replace("T", " ")}  ${p.title}`);
      return 0;
    }
    case "open":
      if (!rest[0]) return fail("open which conversation? (cmd cockpit history)");
      await client.call("cockpit.open", { id: rest[0] });
      return 0;
    case "direction": {
      const [what, id, ...words] = rest;
      const kind = typeof opt.kind === "string" ? (opt.kind as DirectionKind) : undefined;
      const until = typeof opt.until === "string" ? (opt.until === "done" ? "done" : Date.parse(opt.until)) : undefined;
      if (typeof until === "number" && !Number.isFinite(until)) return fail("--until is done or a date (2026-12-01T18:00)");
      if (what === "add") {
        const e = await client.call("cockpit.setDirection", { text: [id, ...words].join(" "), kind, until });
        return console.log(line(e!)), 0;
      }
      if (what === "edit" || what === "end" || what === "delete") {
        if (!id) return fail(`direction ${what} which entry? (dir1…)`);
        const e = await client.call("cockpit.setDirection", what === "delete" ? { id, delete: true } : what === "end" ? { id, end: true } : { id, text: words.join(" "), kind, until });
        if (e) console.log(line(e));
        return 0;
      }
      if (what) return fail(`unknown: cockpit direction ${what}`);
      const all = await client.call("cockpit.direction", { ended: !!opt.all });
      if (json) return console.log(JSON.stringify(all, null, 2)), 0;
      console.log(all.map(line).join("\n") || "No direction yet.");
      return 0;
    }
    default:
      // `cmd cockpit "skip flaky tests for now"`: anything else is a message.
      return say(client, pos.join(" ").trim(), opt);
  }
}
