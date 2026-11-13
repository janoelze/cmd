// The plugin API's ratchet (scripts/api-report/report.ts): packages/api/api-report.md is the
// surface of packages/api/src, every member says when it came (@since), and the classifier
// tells additions (a minor bump) from everything else (a major), checked on small surfaces.
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extract, virtualProgram } from "../../../scripts/api-report/extract.ts";
import { analyse, classify, explain, format, parse, required, sinceProblems, unionParts, type Surface } from "../../../scripts/api-report/report.ts";

const root = path.join(import.meta.dirname, "../../..");

describe("api-report.md", () => {
  const a = analyse(root);

  it("is the surface of packages/api/src (else: bump API_VERSION as it says, run pnpm api-report)", () => {
    expect(a.text === a.reportedText, explain(a)).toBe(true);
  });

  it("reads back as the surface it was written from", () => {
    expect(format(parse(a.text))).toBe(a.text);
  });

  it("every export and member has a @since no newer than API_VERSION, new ones API_VERSION's", () => {
    expect(a.since, `@since (packages/api/src):\n${a.since.join("\n")}`).toEqual([]);
  });
});

/** The surface of a small API: `index.ts` is the entry (each member on a line of its own: a JSDoc after `{` on the same line isn't the member's). */
const surface = (src: string, version = "1.0.0", open: string[] = []): Surface => {
  const program = virtualProgram({ "/api/index.ts": src.replace(/([{;]) \/\*\*/g, "$1\n/**") });
  return { version, entries: extract(program, [{ entry: "@x/api", file: "/api/index.ts" }], { sealed: ["Context"], open }) };
};

// cmd makes Context and Agent (out); a plugin makes Provider and passes Options (in).
const BASE = `
/** @since 1.0.0 */ export interface Agent { /** @since 1.0.0 */ id: string; /** @since 1.0.0 */ state: "idle" | "working" }
/** @since 1.0.0 */ export interface Options { /** @since 1.0.0 */ kind: "a" | "b"; /** @since 1.0.0 */ cwd?: string }
/** @since 1.0.0 */ export interface Context { /** @since 1.0.0 */ list(): Agent[]; /** @since 1.0.0 */ start(options: Options): Agent; /** @since 1.0.0 */ send(id: string, o: { submit?: boolean }): void }
/** @since 1.0.0 */ export interface Provider { /** @since 1.0.0 */ create(input: string): string; /** @since 1.0.0 */ update?(s: string): string }
/** @since 1.0.0 */ export function register(p: Provider): void {}
/** @since 1.0.0 */ export function definePlugin(p: { activate(cmd: Context): void }) { return p; }
`;
const diff = (next: string) => classify(surface(BASE), surface(next));
const levels = (next: string) => {
  const d = diff(next);
  return { level: d.level, changes: d.changes.map((c) => `${c.level} ${c.where.replace("@x/api: ", "")}`) };
};

describe("the classifier", () => {
  it("finds who makes each type", () => {
    const items = Object.fromEntries(surface(BASE).entries[0]!.items.map((i) => [i.key, i.pol]));
    expect(items).toMatchObject({ Agent: "out", Context: "out", Options: "in", Provider: "in" });
  });

  it("nothing changed: none", () => expect(diff(BASE)).toEqual({ level: "none", changes: [] }));

  it("a new export: minor", () => {
    expect(levels(`${BASE}\n/** @since 1.1.0 */ export type Id = string;`)).toEqual({ level: "minor", changes: ["minor Id"] });
  });

  it("an optional member, on a type either side makes: minor", () => {
    expect(levels(BASE.replace("cwd?: string", "cwd?: string; /** @since 1.1.0 */ name?: string"))).toEqual({ level: "minor", changes: ["minor Options.name"] });
    expect(levels(BASE.replace("update?(s: string): string", "update?(s: string): string; /** @since 1.1.0 */ remove?(): void")).level).toBe("minor");
    expect(levels(BASE.replace("send(id: string, o: { submit?: boolean })", "send(id: string, o: { submit?: boolean; at?: number })"))).toEqual({ level: "minor", changes: ["minor Context.send.(o).at"] });
  });

  it("a required member on a type cmd makes: minor", () => {
    expect(levels(BASE.replace("id: string;", "id: string; /** @since 1.1.0 */ cwd: string;"))).toEqual({ level: "minor", changes: ["minor Agent.cwd"] });
  });

  it("a required member on a type a plugin makes or passes in: major", () => {
    expect(levels(BASE.replace("cwd?: string", "cwd?: string; /** @since 1.1.0 */ name: string"))).toEqual({ level: "major", changes: ["major Options.name"] });
    expect(levels(BASE.replace("create(input: string): string;", "create(input: string): string; /** @since 1.1.0 */ dispose(): void;")).level).toBe("major");
  });

  it("a member removed: major", () => {
    expect(levels(BASE.replace("/** @since 1.0.0 */ cwd?: string", ""))).toEqual({ level: "major", changes: ["major Options.cwd"] });
  });

  it("an export removed: major (its members with it, as one change)", () => {
    expect(levels(BASE.replace("/** @since 1.0.0 */ export function register(p: Provider): void {}", ""))).toEqual({ level: "major", changes: ["major register"] });
  });

  it("a type changed: major", () => {
    expect(levels(BASE.replace("id: string;", "id: number;"))).toEqual({ level: "major", changes: ["major Agent.id"] });
    expect(levels(BASE.replace("create(input: string)", "create(input: string, more: number)")).level).toBe("major");
  });

  it("an export renamed: major (the old name is gone, the new one an addition)", () => {
    expect(levels(BASE.replace("export function register(", "export function registerProvider("))).toEqual({ level: "major", changes: ["major register", "minor registerProvider"] });
  });

  it("a union widened where plugins pass values in: minor; where cmd hands them out: major", () => {
    expect(levels(BASE.replace(`kind: "a" | "b"`, `kind: "a" | "b" | "c"`))).toEqual({ level: "minor", changes: ["minor Options.kind"] });
    expect(levels(BASE.replace(`state: "idle" | "working"`, `state: "idle" | "working" | "done"`))).toEqual({ level: "major", changes: ["major Agent.state"] });
  });

  it("a union narrowed: major; reordered: none", () => {
    expect(levels(BASE.replace(`kind: "a" | "b"`, `kind: "a"`)).level).toBe("major");
    expect(diff(BASE.replace(`kind: "a" | "b"`, `kind: "b" | "a"`)).level).toBe("none");
  });

  it("optional made required: major; required made optional where plugins pass it: minor", () => {
    expect(levels(BASE.replace("cwd?: string", "cwd: string")).level).toBe("major");
    expect(levels(BASE.replace(`kind: "a" | "b"`, `kind?: "a" | "b"`)).level).toBe("minor");
    expect(levels(BASE.replace("id: string;", "id?: string;")).level).toBe("major");
  });

  it("a new event in a map whose names plugins pass in and get back: major, unless its names are open", () => {
    // As AppEvents: payloads cmd makes, names (keyof) a plugin passes to on() and reads from a list.
    const events = (more = "") => `
/** @since 1.0.0 */ export interface Agent { /** @since 1.0.0 */ id: string }
/** @since 1.0.0 */ export interface Events { /** @since 1.0.0 */ "agent.started": { agent: Agent }; ${more} }
/** @since 1.0.0 */ export type EventType = keyof Events;
/** @since 1.0.0 */ export const EVENTS: readonly EventType[] = ["agent.started"];
/** @since 1.0.0 */ export interface Context { /** @since 1.0.0 */ on<E extends EventType>(type: E, fn: (e: Events[E]) => void): void }`;
    const added = events(`/** @since 1.1.0 */ "agent.stopped": { agent: Agent };`);
    expect(classify(surface(events()), surface(added)).changes.map((c) => `${c.level} ${c.where.replace("@x/api: ", "")}`)).toEqual(["major Events.\"agent.stopped\""]);
    const open = classify(surface(events(), "1.0.0", ["Events"]), surface(added, "1.1.0", ["Events"]));
    expect(open.changes.map((c) => `${c.level} ${c.where.replace("@x/api: ", "")}`)).toEqual(["minor Events.\"agent.stopped\""]);
    // Removing one still breaks plugins that follow it.
    expect(classify(surface(added, "1.1.0", ["Events"]), surface(events(), "1.1.0", ["Events"])).level).toBe("major");
  });

  it("reads unions at their top level only", () => {
    expect(unionParts(`"a" | (B | C) | { x: "|" } | (() => D) | E<F | G>`)).toEqual([`"a"`, "(B | C)", `{ x: "|" }`, "(() => D)", "E<F | G>"]);
  });

  it("needs a minor for additions, a major for anything else", () => {
    expect([required("none", "1.2.3"), required("minor", "1.2.3"), required("major", "1.2.3")]).toEqual(["1.2.3", "1.3.0", "2.0.0"]);
  });
});

describe("@since", () => {
  it("is required on exports and their members", () => {
    expect(sinceProblems(surface(BASE.replace("/** @since 1.0.0 */ id: string;", "id: string;")), null)).toEqual(["@x/api: Agent.id: no @since (add `@since 1.0.0` to its JSDoc)"]);
  });

  it("is no newer than API_VERSION", () => {
    expect(sinceProblems(surface(BASE.replace("/** @since 1.0.0 */ id: string;", "/** @since 1.2.0 */ id: string;")), null)).toEqual(["@x/api: Agent.id: @since 1.2.0 is newer than API_VERSION 1.0.0"]);
  });

  it("is API_VERSION on what is new, and stays put on what isn't", () => {
    const old = surface(BASE);
    expect(sinceProblems(surface(BASE.replace("cwd?: string", "cwd?: string; /** @since 1.0.0 */ name?: string"), "1.1.0"), old)).toEqual(["@x/api: Options.name is new: give it `@since 1.1.0`"]);
    expect(sinceProblems(surface(BASE.replace("cwd?: string", "cwd?: string; /** @since 1.1.0 */ name?: string"), "1.1.0"), old)).toEqual([]);
    expect(sinceProblems(surface(BASE.replace("/** @since 1.0.0 */ id: string;", "/** @since 1.1.0 */ id: string;"), "1.1.0"), old)).toEqual(["@x/api: Agent.id: @since changed from 1.0.0 to 1.1.0 (a member keeps the version it came in)"]);
  });
});
