// The plugin API's ratchet (scripts/api-report/report.ts): packages/api/api-report.md is the
// surface of packages/api/src, every member says when it came (@since), and the rule holds on
// small surfaces: a report that changes needs a higher API_VERSION, one that loses or changes
// a line a new major.
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extract, virtualProgram } from "../../../scripts/api-report/extract.ts";
import { allowed, analyse, compare, explain, format, parse, sinceProblems, type Surface } from "../../../scripts/api-report/report.ts";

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
const surface = (src: string, version = "1.0.0"): Surface => {
  const program = virtualProgram({ "/api/index.ts": src.replace(/([{;]) \/\*\*/g, "$1\n/**") });
  return { version, entries: extract(program, [{ entry: "@x/api", file: "/api/index.ts" }]) };
};

const BASE = `
/** @since 1.0.0 */ export interface Agent { /** @since 1.0.0 */ id: string; /** @since 1.0.0 */ state: "idle" | "working" }
/** @since 1.0.0 */ export interface Context { /** @since 1.0.0 */ list(): Agent[]; /** @since 1.0.0 */ send(id: string, o: { submit?: boolean }): void }
/** @since 1.0.0 */ export function register(p: Context): void {}
`;
const diff = (next: string) => {
  const d = compare(surface(BASE), surface(next));
  return { level: d.level, changes: d.changes.map((c) => `${c.level} ${c.where.replace("@x/api: ", "")}`) };
};

describe("the rule", () => {
  it("nothing changed: none", () => expect(diff(BASE)).toEqual({ level: "none", changes: [] }));

  it("only lines added (an export, a member, a member of an inline type): added", () => {
    expect(diff(`${BASE}\n/** @since 1.1.0 */ export type Id = string;`)).toEqual({ level: "added", changes: ["added Id"] });
    expect(diff(BASE.replace("id: string;", "id: string; /** @since 1.1.0 */ cwd: string;"))).toEqual({ level: "added", changes: ["added Agent.cwd"] });
    expect(diff(BASE.replace("o: { submit?: boolean }", "o: { submit?: boolean; at?: number }"))).toEqual({ level: "added", changes: ["added Context.send.(o).at"] });
  });

  it("a line removed or changed: changed", () => {
    expect(diff(BASE.replace(" /** @since 1.0.0 */ id: string;", ""))).toEqual({ level: "changed", changes: ["changed Agent.id"] });
    expect(diff(BASE.replace("id: string;", "id: number;"))).toEqual({ level: "changed", changes: ["changed Agent.id"] });
    expect(diff(BASE.replace(`"idle" | "working"`, `"idle" | "working" | "done"`)).level).toBe("changed");
    expect(diff(BASE.replace("export function register(", "export function registerContext(")).changes).toEqual(["added registerContext", "changed register"]);
  });

  it("additions need a higher API_VERSION, anything else a new major", () => {
    expect([allowed("none", "1.2.3", "1.2.3"), allowed("added", "1.2.3", "1.2.3"), allowed("added", "1.2.3", "1.2.4"), allowed("added", "1.2.3", "1.3.0")]).toEqual([true, false, true, true]);
    expect([allowed("changed", "1.2.3", "1.9.0"), allowed("changed", "1.2.3", "2.0.0"), allowed("none", "1.2.3", "1.2.2")]).toEqual([false, true, false]);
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
    expect(sinceProblems(surface(BASE.replace("id: string;", "id: string; /** @since 1.0.0 */ name?: string;"), "1.1.0"), old)).toEqual(["@x/api: Agent.name is new: give it `@since 1.1.0`"]);
    expect(sinceProblems(surface(BASE.replace("id: string;", "id: string; /** @since 1.1.0 */ name?: string;"), "1.1.0"), old)).toEqual([]);
    expect(sinceProblems(surface(BASE.replace("/** @since 1.0.0 */ id: string;", "/** @since 1.1.0 */ id: string;"), "1.1.0"), old)).toEqual(["@x/api: Agent.id: @since changed from 1.0.0 to 1.1.0 (a member keeps the version it came in)"]);
  });
});
