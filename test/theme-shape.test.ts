// A theme's shape is declared twice, as neither package may import the other (test/imports.test.ts):
// `Theme` in @cmd/ui (what the app draws with) and `ThemeData` in protocol (what parseTheme checks
// and the core lists). tsc keeps the two types the same (this file is typechecked); the tests keep
// protocol's lists of the built-in ids and of the tokens a theme may set in step with @cmd/ui's,
// and check that every built-in theme is one parseTheme takes.
import { describe, expect, it } from "vitest";
import type { Theme, ThemeColors, TerminalColors, SyntaxColors } from "../packages/ui/src/themes/types.ts";
import { BUILTIN_THEME_IDS, parseTheme, THEME_VARS, type ThemeData, type ThemeSyntaxColors, type ThemeTerminalColors, type ThemeUiColors } from "../packages/protocol/src/index.ts";
import { TOKENS } from "../packages/ui/src/tokens.gen.ts";
import { allThemes } from "../packages/ui/src/themes/registry.ts";
import "../packages/ui/src/themes/builtin.ts";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const same = <A, B>(ok: Equal<A, B>) => ok;
same<ThemeData, Omit<Theme, never>>(true);
same<ThemeUiColors, ThemeColors>(true);
same<ThemeTerminalColors, TerminalColors>(true);
same<ThemeSyntaxColors, SyntaxColors>(true);

describe("the theme shape in protocol and @cmd/ui", () => {
  it("knows the same built-in themes, in the same order", () => {
    expect(allThemes().map((t) => t.id)).toEqual([...BUILTIN_THEME_IDS]);
  });

  it("lets a theme set only tokens @cmd/ui has", () => {
    const tokens = new Set(TOKENS.map((t) => t.name.replace(/^--/, "")));
    expect(Object.keys(THEME_VARS).filter((k) => !tokens.has(k))).toEqual([]);
  });

  it("takes every built-in theme as a theme file (vars, colours and all)", () => {
    for (const t of allThemes()) {
      const r = parseTheme(JSON.parse(JSON.stringify(t)));
      expect(r.ok ? [] : r.errors, t.id).toEqual([]);
    }
  });
});
