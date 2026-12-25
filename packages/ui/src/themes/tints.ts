// Window tints: the colours a person can give a window (its title bar), eight names that mean the
// same in every theme, each made from that theme's own colours. A theme's terminal colours can't be
// used by their slot (Rosé Pine's cyan is pink, Dracula's blue purple), so a tint takes the hue of
// the theme colour nearest its name's, or the name's own where the theme has none, with one
// lightness for the appearance and one chroma for the theme: a set that belongs together, muted in
// a muted theme and vivid in a vivid one. themeVars sets them as --tint-<name>; a theme's `vars` win.

import type { Theme } from "./types.ts";

/** The tints, in the order they are offered, by their name's hue (OKLCH degrees). */
const HUES = { red: 22, orange: 56, yellow: 96, green: 145, teal: 195, blue: 255, purple: 300, pink: 342 } as const;

export type TintName = keyof typeof HUES;
export const TINTS = Object.keys(HUES) as TintName[];
export const isTint = (v: unknown): v is TintName => typeof v === "string" && Object.hasOwn(HUES, v);

/** How far a theme's colour may be from a name's hue and still stand for it: near enough that neighbours stay apart (tints.test.ts). */
const REACH = 8;
/** Below this chroma a colour is a grey: its hue says nothing. */
const GREY = 0.035;
/** Deep on dark, so a title bar can take a lot of it and be colourful rather than bright, its text still readable. */
const LIGHTNESS = { dark: 0.58, light: 0.74 } as const;
const CHROMA = { min: 0.13, max: 0.19 } as const;

type Triple = [number, number, number];
const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** #rrggbb as OKLCH: lightness, chroma, hue in degrees. */
export function hexToOklch(hex: string): Triple {
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255)) as Triple;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}

function oklchToRgb([L, C, h]: Triple): Triple {
  const A = C * Math.cos((h * Math.PI) / 180);
  const B = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(fromLinear) as Triple;
}

/** As #rrggbb, with as much of the chroma as sRGB can show at that lightness and hue. */
function oklchToHex([L, C, h]: Triple): string {
  let c = C;
  let rgb = oklchToRgb([L, c, h]);
  while (c > 0 && rgb.some((v) => !(v >= -0.001 && v <= 1.001))) rgb = oklchToRgb([L, (c = Math.max(0, c - 0.005)), h]);
  return `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("")}`;
}

const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/** A theme's tints, name → #rrggbb. */
export function themeTints(t: Theme): Record<TintName, string> {
  const p = t.terminal;
  const c = t.colors;
  const base = [p.red, p.green, p.yellow, p.blue, p.magenta, p.cyan].map(hexToOklch);
  const more = [p.brightRed, p.brightGreen, p.brightYellow, p.brightBlue, p.brightMagenta, p.brightCyan, c.accent, c.link, c.stateNeeds, c.stateDone, ...Object.values(t.syntax ?? {})].map(hexToOklch);
  const hues = [...base, ...more].filter((x) => x[1] >= GREY).map((x) => x[2]);
  const chroma = base.map((x) => x[1]).sort((a, b) => a - b);
  const C = Math.min(CHROMA.max, Math.max(CHROMA.min, (chroma[2]! + chroma[3]!) / 2));
  const tint = (name: TintName) => {
    const want = HUES[name];
    const near = hues.reduce<number | null>((best, h) => (apart(h, want) <= REACH && (best === null || apart(h, want) < apart(best, want)) ? h : best), null);
    return t.vars?.[`tint-${name}`] ?? oklchToHex([LIGHTNESS[t.appearance], C, near ?? want]);
  };
  return Object.fromEntries(TINTS.map((n) => [n, tint(n)])) as Record<TintName, string>;
}
