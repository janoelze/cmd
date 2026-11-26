// A list tree's rails (ListRow rails): treeRails from a flat list and childRails from a
// parent's rows agree, and a working row tints the rail on the way to it.
import { describe, expect, it } from "vitest";
import { childRails, treeRails, type ListRails } from "../src/list.tsx";

// host ─┬─ w1 (working) ── w1a (working)
//       ├─ w2
//       └─ w3
// term
const ROWS = [
  { depth: 0 },
  { depth: 1, live: true },
  { depth: 2, live: true },
  { depth: 1 },
  { depth: 1 },
  { depth: 0 },
];

describe("treeRails", () => {
  const r = treeRails(ROWS);
  it("joins each child to its parent's rail and runs the rail on to its last sibling", () => {
    expect(r[0]).toEqual({ pass: [], join: undefined, next: null, stem: "live" });
    expect(r[1]).toEqual({ pass: [], join: "live", next: "line", stem: "live" });
    expect(r[2]).toEqual({ pass: ["line"], join: "live", next: null, stem: null });
    expect(r[3]).toEqual({ pass: [], join: "line", next: "line", stem: null });
    expect(r[4]).toEqual({ pass: [], join: "line", next: null, stem: null });
    expect(r[5]).toEqual({ pass: [], join: undefined, next: null, stem: null });
  });

  it("tints a passing rail when a later sibling works", () => {
    const t = treeRails([{ depth: 0 }, { depth: 1 }, { depth: 2 }, { depth: 1, live: true }]);
    expect(t[1]!.next).toBe("live");
    expect(t[2]!.pass).toEqual(["live"]);
  });
});

describe("childRails", () => {
  it("gives a parent's children what treeRails gives them", () => {
    const flat = treeRails(ROWS);
    const host: ListRails = { pass: [], stem: "live" };
    const kids = childRails(host, [true, false, false]);
    expect(kids.map(({ pass, join, next }) => ({ pass, join, next }))).toEqual([1, 3, 4].map((i) => ({ pass: flat[i]!.pass, join: flat[i]!.join, next: flat[i]!.next })));
    const grand = childRails({ ...kids[0]!, stem: "live" }, [true]);
    expect(grand[0]).toEqual({ pass: flat[2]!.pass, join: "live", next: null });
  });
});
