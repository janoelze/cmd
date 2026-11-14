// Themes as data (themes.ts): the strict parser, hostile values included; the preview; the
// community index's themes and theme blocks.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { blockedBy, parseRegistryIndex, parseTheme, parseThemeFile, PREVIEW_COLORS, THEME_ID, THEME_MAX_BYTES, themePreview } from "../src/index.ts";

const SUNRISE = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../../../apps/desktop/test/fixtures/themes/test.sunrise.json"), "utf8")) as Record<string, any>;
const errorsOf = (json: unknown) => {
  const r = parseTheme(json);
  return r.ok ? [] : r.errors;
};

describe("parseTheme", () => {
  it("reads a complete theme as @cmd/ui draws it", () => {
    const r = parseTheme({ ...SUNRISE, syntax: { keyword: "#a1508f" }, vars: { "on-accent": "#ffffff", "window-dim": "0.5" } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({ id: "test.sunrise", title: "Sunrise", appearance: "light", syntax: { keyword: "#a1508f" }, vars: { "on-accent": "#ffffff", "window-dim": "0.5" } });
    expect(r.value.colors.accent).toBe("#e07a2f");
    expect(r.value.terminal.brightWhite).toBe("#fffaf2");
  });

  it("takes ids with and without a publisher, nothing else", () => {
    for (const id of ["sunrise", "jan.sunrise", "jan-o.sun-rise-2"]) expect(THEME_ID.test(id), id).toBe(true);
    for (const id of ["Sunrise", "a.b.c", "-x", "x-", "plugin:x/y", "../x", "a b", "", "a..b"]) expect(THEME_ID.test(id), id).toBe(false);
    expect(errorsOf({ ...SUNRISE, id: "../../etc/passwd" })).toEqual([expect.stringMatching(/^id: /)]);
  });

  it("says every problem at once, each with where it is", () => {
    const errors = errorsOf({ ...SUNRISE, appearance: "dim", title: "", colors: { ...SUNRISE.colors, bg: undefined }, terminal: { ...SUNRISE.terminal, red: 3 }, plugin: "x" });
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^appearance: must be "dark" or "light"/),
        expect.stringMatching(/^title: /),
        "colors.bg: is required",
        expect.stringMatching(/^terminal\.red: must be a colour/),
        expect.stringMatching(/^plugin: isn't a field cmd knows/),
      ]),
    );
  });

  it("lets no hostile value through: only #rrggbb(aa) colours, no CSS, no URLs, vars only from the list", () => {
    for (const bad of ["red", "#fff", "#12345", "rgb(0 0 0)", "url(https://evil.example/x.png)", "#000000; background: url(x)", "var(--x)", "#00000g", "expression(alert(1))", " #000000", "#000000\n"])
      expect(errorsOf({ ...SUNRISE, colors: { ...SUNRISE.colors, bg: bad } }), bad).toEqual([expect.stringMatching(/^colors\.bg: must be a colour/)]);
    expect(errorsOf({ ...SUNRISE, vars: { "font-ui": "Comic Sans" } })).toEqual([expect.stringMatching(/^vars\.font-ui: isn't a token a theme can set/)]);
    expect(errorsOf({ ...SUNRISE, vars: { "--on-accent": "#000000" } })).toEqual([expect.stringMatching(/^vars\.--on-accent: isn't a token/)]);
    expect(errorsOf({ ...SUNRISE, vars: { "on-accent": "url(x)" } })).toEqual([expect.stringMatching(/^vars\.on-accent: must be a colour/)]);
    expect(errorsOf({ ...SUNRISE, vars: { "window-dim": "2" } })).toEqual([expect.stringMatching(/^vars\.window-dim: must be a number from 0 to 1/)]);
    expect(errorsOf({ ...SUNRISE, vars: { "window-dim": "calc(1)" } })).toHaveLength(1);
    expect(errorsOf({ ...SUNRISE, vars: { __proto__: "#000000" } as never })).toEqual([]);
    expect(errorsOf({ ...SUNRISE, vars: JSON.parse('{"__proto__": "#000000", "constructor": "#000000"}') })).toEqual([expect.stringMatching(/^vars\.__proto__: /), expect.stringMatching(/^vars\.constructor: /)]);
    expect(errorsOf({ ...SUNRISE, title: "Sun\u0000rise" })).toEqual([expect.stringMatching(/^title: /)]);
    expect(errorsOf({ ...SUNRISE, title: "x".repeat(81) })).toEqual([expect.stringMatching(/^title: /)]);
    expect(errorsOf({ ...SUNRISE, colors: [] })).toEqual([expect.stringMatching(/^colors: must be an object/)]);
    expect(errorsOf(null)).toEqual(["a theme must be a JSON object"]);
    expect(errorsOf([SUNRISE])).toEqual(["a theme must be a JSON object"]);
  });

  it("returns only what it checked", () => {
    const r = parseTheme({ ...SUNRISE, $schema: "https://x/schema.json" });
    expect(r.ok && Object.keys(r.value).sort()).toEqual(["appearance", "colors", "id", "terminal", "title"]);
  });

  it("reads a file's bytes with a size cap", () => {
    expect(parseThemeFile(JSON.stringify(SUNRISE)).ok).toBe(true);
    expect(parseThemeFile("{")).toEqual({ ok: false, errors: ["it isn't valid JSON"] });
    expect(parseThemeFile(new Uint8Array([0xff, 0xfe, 0x7b]))).toEqual({ ok: false, errors: ["it isn't valid JSON"] });
    const big = JSON.stringify({ ...SUNRISE, title: "x" }) + " ".repeat(THEME_MAX_BYTES);
    expect(parseThemeFile(big)).toEqual({ ok: false, errors: [expect.stringMatching(/over 256 KB/)] });
  });
});

describe("themePreview", () => {
  it("is the terminal's background, foreground, the accent and eight colours in a fixed order", () => {
    const r = parseTheme(SUNRISE);
    if (!r.ok) throw new Error(r.errors.join());
    expect(PREVIEW_COLORS).toEqual(["red", "green", "yellow", "blue", "magenta", "cyan", "brightBlack", "white"]);
    expect(themePreview(r.value)).toEqual({ background: "#fffdf9", foreground: "#3b2a1a", accent: "#e07a2f", colors: ["#c2452d", "#5f8f3e", "#b7811c", "#3f6fb0", "#a1508f", "#2f8a8a", "#86705a", "#efe3d2"] });
    expect(themePreview({ ...r.value, terminal: { ...r.value.terminal, background: "#000000" } }).background).toBe("#000000");
  });
});

describe("the index's themes", () => {
  const entry = (o: object = {}) => ({
    id: "jan.sunrise",
    title: "Sunrise",
    author: "Jan",
    description: "A warm light theme.",
    appearance: "light",
    repo: "https://github.com/jan/sunrise",
    version: "1.0.0",
    asset: "https://github.com/jan/sunrise/releases/download/v1.0.0/jan.sunrise.json",
    sha256: "a".repeat(64),
    preview: { background: "#fffdf9", foreground: "#3b2a1a", accent: "#e07a2f", colors: ["#c2452d", "#5f8f3e"] },
    ...o,
  });

  it("reads themes beside plugins, and theme blocks", () => {
    const r = parseRegistryIndex({ version: 1, plugins: [], themes: [entry()], blocked: [{ kind: "theme", id: "bad.theme", reason: "Unreadable." }, { id: "jan.sunrise", reason: "A plugin of the same name." }] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.problems).toEqual([]);
    expect(r.index.themes[0]).toMatchObject({ id: "jan.sunrise", appearance: "light", preview: { accent: "#e07a2f" } });
    expect(blockedBy(r.index, "bad.theme", null, "theme")?.reason).toBe("Unreadable.");
    expect(blockedBy(r.index, "bad.theme", "1.0.0")).toBeNull(); // a plugin's block isn't a theme's, and back
    expect(blockedBy(r.index, "jan.sunrise", "1.0.0", "theme")).toBeNull();
    expect(blockedBy(r.index, "jan.sunrise", "1.0.0")?.reason).toBe("A plugin of the same name.");
  });

  it("blocks some versions of a theme from installing, and only a block of every version reaches an installed file", () => {
    const r = parseRegistryIndex({ version: 1, plugins: [], blocked: [{ kind: "theme", id: "jan.sunrise", versions: "1.0.0", reason: "Broken." }] });
    if (!r.ok) throw new Error();
    expect(r.index.themes).toEqual([]);
    expect(blockedBy(r.index, "jan.sunrise", "1.0.0", "theme")?.reason).toBe("Broken.");
    expect(blockedBy(r.index, "jan.sunrise", null, "theme")).toBeNull();
  });

  it("leaves out a bad theme entry and names its problems", () => {
    const r = parseRegistryIndex({
      version: 1,
      plugins: [],
      themes: [
        entry({ id: "Jan Sunrise", preview: { background: "url(x)", foreground: "#3b2a1a", accent: "#e07a2f", colors: Array(9).fill("#000000") }, asset: "http://example.com/x.json", extra: 1 }),
        entry({ id: "nord" }),
        entry({ asset: "https://example.com/x.tgz" }),
        entry(),
        entry(),
      ],
      blocked: [{ kind: "skin", id: "x", reason: "r" }, { kind: "theme", id: "Not An Id", reason: "r" }],
    });
    if (!r.ok) throw new Error();
    expect(r.index.themes.map((t) => t.id)).toEqual(["jan.sunrise"]);
    expect(r.index.blocked).toEqual([]);
    expect(r.problems).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^themes\[0\]\.id: /),
        expect.stringMatching(/^themes\[0\]\.preview\.background: /),
        expect.stringMatching(/^themes\[0\]\.preview\.colors: must be at most 8/),
        expect.stringMatching(/^themes\[0\]\.asset: /),
        expect.stringMatching(/^themes\[0\]\.extra: isn't a field/),
        `themes[1].id: "nord" is the id of a theme that comes with cmd`,
        expect.stringMatching(/^themes\[2\]\.asset: /),
        `themes[4]: "jan.sunrise" is listed twice`,
        expect.stringMatching(/^blocked\[0\]\.kind: /),
        "blocked[1]: needs the id of a theme",
      ]),
    );
  });

  it("refuses an index whose themes aren't a list", () => {
    expect(parseRegistryIndex({ version: 1, plugins: [], themes: {} })).toEqual({ ok: false, errors: ["themes: must be an array"] });
  });
});
