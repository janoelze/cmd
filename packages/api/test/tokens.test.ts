// The stable tokens (@cmd/api/tokens) are real tokens of the kit: each is generated
// from packages/ui/tokens (read from the generated file, not imported: the API doesn't
// reach into the kit's folder).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TOKENS, token } from "../src/tokens.ts";

const gen = fs.readFileSync(path.join(import.meta.dirname, "../../ui/src/tokens.gen.ts"), "utf8");
const kit = new Set([...gen.matchAll(/"name": "(--[a-z0-9-]+)"/g)].map((m) => m[1]!));

describe("stable tokens", () => {
  it("read the kit's tokens", () => expect(kit.size).toBeGreaterThan(100));

  it("are each a token of the kit", () => {
    const missing = Object.keys(TOKENS).filter((t) => !kit.has(t));
    expect(missing, "not in packages/ui/tokens: add the token there, or keep it out of the API").toEqual([]);
  });

  it("each say when to use them", () => {
    for (const [name, use] of Object.entries(TOKENS)) expect(use.length, name).toBeGreaterThan(1);
  });

  it("token() is var()", () => expect(token("--accent")).toBe("var(--accent)"));
});
