// Window tints (themes/tints.ts) in every built-in theme: eight colours that can be told apart on a
// title bar, each the colour its name says, with text that stays readable on them.
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { hexToOklch } from "../src/themes/tints.ts";
import { allThemes, isTint, themeTints, themeVars, TINTS } from "../src/themes/registry.ts";
import { TOKENS } from "../src/tokens.gen.ts";
import "../src/themes/builtin.ts";

type Lab = [number, number, number];
const lab = (hex: string): Lab => {
  const [L, C, h] = hexToOklch(hex);
  return [L, C * Math.cos((h * Math.PI) / 180), C * Math.sin((h * Math.PI) / 180)];
};
const mix = (a: Lab, b: Lab, share: number) => a.map((v, i) => v * share + b[i]! * (1 - share)) as Lab;
/** Relative luminance (WCAG) of an OKLab colour. */
const luminance = ([L, A, B]: Lab) => {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return 0.2126 * (4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) + 0.7152 * (-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) + 0.0722 * (-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
};
const contrast = (a: Lab, b: Lab) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

// What the stylesheet does with a tint (components.css, .ui-window-bar[data-tint]).
const css = fs.readFileSync(new URL("../src/components.css", import.meta.url), "utf8");
const SHARE = parseFloat(TOKENS.find((t) => t.name === "--window-tint-mix")!.value) / 100;
const share = (re: RegExp) => Number(re.exec(css)![1]) / 100;
const TEXT = share(/--bar-text: color-mix\(in oklab, var\(--text\) (\d+)%, var\(--window-tint-pole\)\)/);
const DIM = share(/--text-dim: color-mix\(in oklab, var\(--bar-text\) (\d+)%, var\(--bar-bg\)\)/);
const POLE = { dark: lab("#ffffff"), light: lab("#000000") };

const bars = allThemes().map((t) => {
  const own = t.vars?.["window-bar-bg"];
  const bar = own ? lab(own) : mix(lab(t.colors.well), lab(t.colors.bg), 0.5);
  const tints = themeTints(t);
  return { t, bar, tints, tinted: TINTS.map((n) => [n, mix(lab(tints[n]), bar, SHARE)] as const) };
});

describe("window tints", () => {
  it("have a rule each in the stylesheet", () => {
    for (const n of TINTS) expect(css).toContain(`.ui-window-bar[data-tint="${n}"] { --bar-tint: var(--tint-${n}); }`);
  });

  it("can be told apart, and from a title bar without one, in every theme", () => {
    for (const { t, bar, tinted } of bars)
      tinted.forEach(([a, x], i) => {
        for (const [b, y] of [["none", bar] as const, ...tinted.slice(i + 1)]) expect(Math.hypot(...x.map((v, k) => v - y[k]!)), `${t.id}: ${a} and ${b}`).toBeGreaterThan(0.025);
      });
  });

  it("keep the title bar's text readable, the dim kind too", () => {
    for (const { t, tinted } of bars) {
      const text = mix(lab(t.colors.text), POLE[t.appearance], TEXT);
      for (const [n, bg] of tinted) expect(contrast(mix(text, bg, DIM), bg), `${t.id}: ${n}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("go by the colour, not the terminal's slot: Rosé Pine's cyan is pink, its teal still teal", () => {
    const hue = (hex: string) => hexToOklch(hex)[2];
    for (const { t, tints } of bars) {
      expect(hue(tints.teal), t.id).toBeGreaterThan(175);
      expect(hue(tints.teal), t.id).toBeLessThan(215);
    }
  });

  it("are the theme's to set", () => {
    const t = { ...allThemes()[0]!, vars: { "tint-red": "#aa0000" } };
    expect(themeTints(t).red).toBe("#aa0000");
    expect(themeVars(t)["--tint-red"]).toBe("#aa0000");
    expect(["red", "constructor", "", 3].map(isTint)).toEqual([true, false, false, false]);
  });
});
