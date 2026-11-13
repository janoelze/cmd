// Plugins' shared contract (protocol plugins.ts): the manifest parser, the API range
// check, the community index parser, the namespaced ids and the generated icons.
import { describe, expect, it } from "vitest";
import {
  blockedBy,
  generatedIcon,
  generatedIconUrl,
  isLocalIndex,
  isVersionRange,
  parsePluginCommandId,
  parsePluginKind,
  parsePluginManifest,
  parsePluginSettingKey,
  parseRegistryIndex,
  pluginCommandId,
  pluginKind,
  pluginSettingKey,
  resolveSettings,
  satisfiesApi,
  wantsNewerApi,
  SETTINGS_SCHEMA,
} from "../src/index.ts";

const manifest = (cmd: Record<string, unknown> = {}, top: Record<string, unknown> = {}) => ({
  name: "pomodoro",
  version: "1.0.0",
  description: "A pomodoro timer.",
  engines: { cmd: "^1.0.0" },
  ...top,
  cmd: { id: "jan.pomodoro", title: "Pomodoro", ...cmd },
});
const errorsOf = (json: unknown) => {
  const r = parsePluginManifest(json);
  return r.ok ? [] : r.errors;
};

describe("parsePluginManifest", () => {
  it("reads the spec's example, with defaults filled in", () => {
    const r = parsePluginManifest(
      manifest({
        icon: "timer",
        main: "dist/main.js",
        view: "dist/view.js",
        styles: "dist/view.css",
        permissions: ["network", "terminals", "agents", "files", "shell"],
        contributes: {
          windows: [{ name: "timer", title: "Pomodoro", icon: "timer", role: "widget", description: "Work in 25 minute blocks.", opens: { extensions: ["pomo"] } }],
          commands: [{ name: "start", title: "Start Pomodoro", keys: "CmdOrCtrl+Alt+P" }],
          settings: [{ key: "minutes", title: "Block length", type: "number", default: 25, min: 1, description: "Minutes per block." }],
          themes: [{ name: "tomato", title: "Tomato", path: "themes/tomato.json" }],
        },
      }),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({ id: "jan.pomodoro", name: "pomodoro", version: "1.0.0", title: "Pomodoro", api: "^1.0.0", icon: { type: "name", name: "timer" }, main: "dist/main.js" });
    expect(r.value.contributes.windows[0]).toMatchObject({ name: "timer", role: "widget", opens: { extensions: ["pomo"] } });
    expect(r.value.contributes.commands[0]!.keys).toEqual(["CmdOrCtrl+Alt+P"]);
    expect(r.value.contributes.settings[0]).toMatchObject({ key: "minutes", type: "number", default: 25, min: 1 });
  });

  it("needs only a name, version, engines and the cmd block's id and title", () => {
    const r = parsePluginManifest(manifest());
    expect(r.ok && r.value).toMatchObject({ permissions: [], contributes: { windows: [], commands: [], settings: [], themes: [] }, icon: { type: "generated" } });
  });

  it("says every problem at once, each with where it is", () => {
    const errors = errorsOf({ name: "Bad Name", version: "1.0", cmd: { id: "Pomodoro", title: "", main: "../x.js", permissions: ["root"], colour: "red" } });
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^name: .*npm package name/),
        expect.stringMatching(/^version: .*1\.0\.0/),
        expect.stringMatching(/^engines\.cmd: is required/),
        expect.stringMatching(/^cmd\.id: .*<publisher>\.<name>/),
        expect.stringMatching(/^cmd\.title: must be a non-empty string/),
        expect.stringMatching(/^cmd\.main: must be a path inside/),
        expect.stringMatching(/^cmd\.permissions\[0\]: "root" isn't one of/),
        expect.stringMatching(/^cmd\.colour: isn't a field cmd knows/),
      ]),
    );
  });

  it("refuses what isn't JSON object or has no cmd block", () => {
    expect(errorsOf(null)).toEqual(["package.json must be a JSON object"]);
    expect(errorsOf({ name: "x", version: "1.0.0", engines: { cmd: "^1.0.0" } })).toEqual([expect.stringMatching(/^cmd: is required/)]);
  });

  it("checks engines.cmd is a range", () => {
    expect(errorsOf(manifest({}, { engines: { cmd: "latest" } }))).toEqual([expect.stringMatching(/^engines\.cmd: "latest" isn't a version range/)]);
  });

  it("checks contributions: names, duplicates, settings' defaults, a view for windows", () => {
    const errors = errorsOf(
      manifest({
        contributes: {
          windows: [{ name: "Timer", title: "T" }],
          commands: [
            { name: "go", title: "Go" },
            { name: "go", title: "Again" },
          ],
          settings: [
            { key: "n", title: "N", type: "number", default: "5", description: "d" },
            { key: "mode", title: "M", type: "enum", options: ["a", "b"], default: "c", description: "d" },
            { key: "x", title: "X", type: "color", default: "", description: "d" },
          ],
          themes: [{ name: "t", title: "T", path: "/abs.json" }],
          menus: [],
        },
      }),
    );
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^cmd\.contributes\.windows\[0\]\.name: "Timer" must be lowercase/),
        expect.stringMatching(/^cmd\.contributes\.commands\[1\]: "go" is listed twice/),
        expect.stringMatching(/^cmd\.contributes\.settings\[0\]\.default: must be a number/),
        expect.stringMatching(/^cmd\.contributes\.settings\[1\]\.default: must be one of options/),
        expect.stringMatching(/^cmd\.contributes\.settings\[2\]\.type: /),
        expect.stringMatching(/^cmd\.contributes\.themes\[0\]\.path: /),
        expect.stringMatching(/^cmd\.contributes\.menus: isn't a field/),
      ]),
    );
    expect(errorsOf(manifest({ contributes: { windows: [{ name: "timer", title: "T" }] } }))).toEqual([expect.stringMatching(/^cmd\.view: is required when/)]);
  });

  it("reads icons: a Phosphor name, an image in the package, or generated; a window inherits the plugin's", () => {
    const icon = (v: unknown) => {
      const r = parsePluginManifest(manifest({ icon: v }));
      return r.ok ? r.value.icon : r.errors;
    };
    expect(icon("timer")).toEqual({ type: "name", name: "timer" });
    expect(icon("assets/icon.svg")).toEqual({ type: "file", path: "assets/icon.svg" });
    expect(icon("icon.png")).toEqual({ type: "file", path: "icon.png" });
    expect(icon(undefined)).toEqual({ type: "generated" });
    for (const bad of ["no-such-icon", "../icon.svg", ".hidden/icon.svg", "icon.gif", "https://x.dev/i.svg", "/icon.svg"]) expect(icon(bad), bad).toEqual([expect.stringMatching(/^cmd\.icon: /)]);
    const r = parsePluginManifest(manifest({ icon: "icon.svg", view: "view.js", contributes: { windows: [{ name: "a", title: "A" }, { name: "b", title: "B", icon: "timer" }] } }));
    expect(r.ok && r.value.contributes.windows.map((w) => w.icon)).toEqual([{ type: "file", path: "icon.svg" }, { type: "name", name: "timer" }]);
  });
});

describe("satisfiesApi", () => {
  const cases: [string, string, boolean][] = [
    ["^1.0.0", "1.0.0", true],
    ["^1.0.0", "1.4.2", true],
    ["^1.2.0", "1.1.9", false],
    ["^1.0.0", "2.0.0", false],
    ["^0.2.0", "0.2.5", true],
    ["^0.2.0", "0.3.0", false],
    ["^0.0.3", "0.0.4", false],
    ["1.0.0", "1.0.0", true],
    ["1.0.0", "1.0.1", false],
    [" ^1.2.0 ", "1.3.0", true],
  ];
  it.each(cases)("%s with %s: %s", (range, version, want) => expect(satisfiesApi(range, version)).toBe(want));

  it("never satisfies what doesn't parse", () => {
    // Only "^x.y.z" and an exact "x.y.z": npm's other forms aren't ranges here.
    for (const r of ["", "latest", "^1.0.0-beta", "1.x.3", "||", "^1.0.0 ||", "<*", "1.0.0.0", "~1.2.0", ">=1.0.0 <2.0.0", "1.x", "1.2", "*", "^1.0.0 || ^2.0.0", "v1.0.0", "=1.0.0"]) {
      expect(isVersionRange(r), r).toBe(false);
      expect(satisfiesApi(r, "1.0.0"), r).toBe(false);
    }
    expect(satisfiesApi("^1.0.0", "1.0")).toBe(false);
  });
});

describe("names", () => {
  it("namespace a plugin's kinds, commands and settings, and read them back", () => {
    expect(pluginKind("jan.pomodoro", "timer")).toBe("plugin:jan.pomodoro/timer");
    expect(parsePluginKind("plugin:jan.pomodoro/timer")).toEqual({ plugin: "jan.pomodoro", name: "timer" });
    expect(parsePluginKind("browser")).toBeNull();
    expect(pluginCommandId("jan.pomodoro", "start-break")).toBe("plugin:jan.pomodoro.start-break");
    expect(parsePluginCommandId("plugin:jan.pomodoro.start-break")).toEqual({ plugin: "jan.pomodoro", name: "start-break" });
    expect(parsePluginCommandId("quick:deploy")).toBeNull();
    expect(pluginSettingKey("jan.pomodoro", "break.length")).toBe("plugins.jan.pomodoro.break.length");
    expect(parsePluginSettingKey("plugins.jan.pomodoro.break.length")).toEqual({ plugin: "jan.pomodoro", key: "break.length" });
    expect(parsePluginSettingKey("plugins.enabled")).toBeNull();
  });

  it("keep cmd's own plugins.* settings, and leave plugins' keys to them", () => {
    expect(Object.hasOwn(SETTINGS_SCHEMA, "plugins.enabled")).toBe(true);
    // Safe mode doesn't stop the plugins that come with cmd: the setting says so.
    expect(SETTINGS_SCHEMA["plugins.enabled"].description).toMatch(/come with cmd keep running/);
    const r = resolveSettings({ "plugins.enabled": false, "plugins.jan.pomodoro.minutes": 30 });
    expect(r.settings["plugins.enabled"]).toBe(false);
    expect(r.unknown).toEqual([]);
    expect(r.errors).toEqual([]);
  });
});

describe("generatedIcon", () => {
  it("is the same for the same id: an SVG of plain colours", () => {
    const svg = generatedIcon("jan.pomodoro");
    expect(generatedIcon("jan.pomodoro")).toBe(svg);
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 64 64">.*<\/svg>$/);
    expect(svg).not.toContain("var(");
    expect(svg).toMatch(/<rect x=/);
    expect(generatedIconUrl("jan.pomodoro")).toBe(`data:image/svg+xml,${encodeURIComponent(svg)}`);
  });

  it("differs between ids, as a rule", () => {
    const ids = Array.from({ length: 200 }, (_, i) => `pub${i}.plugin-${i * 7}`);
    expect(new Set(ids.map(generatedIcon)).size).toBeGreaterThan(190);
    const hues = new Set(ids.map((id) => /hsl\((\d+)/.exec(generatedIcon(id))![1]));
    expect(hues.size).toBe(12);
  });

  it("is symmetric", () => {
    for (const id of ["a.b", "jan.pomodoro", "cmd.timer"]) {
      const xs = [...generatedIcon(id).matchAll(/<rect x="(\d+)" y="(\d+)"/g)].map((m) => `${m[1]},${m[2]}`);
      for (const c of xs) {
        const [x, y] = c.split(",").map(Number) as [number, number];
        expect(xs, `${id} ${c}`).toContain(`${12 + (4 - (x - 12) / 8) * 8},${y}`);
      }
    }
  });
});

const entry = (o: Record<string, unknown> = {}) => ({
  id: "jan.pomodoro",
  title: "Pomodoro",
  description: "A pomodoro timer.",
  author: "Jan",
  repo: "https://github.com/jan/pomodoro",
  version: "1.2.0",
  api: "^1.0.0",
  asset: "https://github.com/jan/pomodoro/releases/download/v1.2.0/pomodoro-1.2.0.tgz",
  sha256: "a".repeat(64),
  permissions: ["network"],
  contributes: { windows: [{ title: "Pomodoro", role: "widget" }], commands: ["Start Pomodoro"] },
  ...o,
});

describe("parseRegistryIndex", () => {
  it("reads entries and blocks", () => {
    const r = parseRegistryIndex({ version: 1, plugins: [entry()], blocked: [{ id: "bad.actor", reason: "Took your keys." }, { id: "jan.pomodoro", versions: "1.0.5", reason: "Crashed cmd." }] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.problems).toEqual([]);
    expect(r.index.plugins[0]).toMatchObject({ id: "jan.pomodoro", icon: { type: "generated" }, contributes: { windows: [{ title: "Pomodoro", role: "widget" }], commands: ["Start Pomodoro"], settings: [], themes: [] } });
    expect(blockedBy(r.index, "jan.pomodoro", "1.0.5")?.reason).toBe("Crashed cmd.");
    expect(blockedBy(r.index, "jan.pomodoro", "1.2.0")).toBeNull();
    expect(blockedBy(r.index, "bad.actor", "9.9.9")?.reason).toBe("Took your keys.");
  });

  it("reads an entry's icon: a Phosphor name or an https image", () => {
    const icons = (icon: unknown) => {
      const r = parseRegistryIndex({ version: 1, plugins: [entry({ icon })] });
      return r.ok ? (r.index.plugins[0]?.icon ?? r.problems) : r.errors;
    };
    expect(icons("timer")).toEqual({ type: "name", name: "timer" });
    expect(icons("https://raw.example.com/jan/pomodoro/icon.svg")).toEqual({ type: "file", path: "icon.svg", url: "https://raw.example.com/jan/pomodoro/icon.svg" });
    expect(icons("icon.svg")).toEqual([expect.stringMatching(/^plugins\[0\]\.icon: /)]);
  });

  it("leaves out an entry of cmd's own publisher: cmd.* comes with cmd", () => {
    const r = parseRegistryIndex({ version: 1, plugins: [entry({ id: "cmd.timer" }), entry()] });
    expect(r.ok && r.index.plugins.map((p) => p.id)).toEqual(["jan.pomodoro"]);
    expect(r.ok && r.problems).toEqual([expect.stringMatching(/^plugins\[0\]\.id: "cmd\.timer": the publisher "cmd" is kept/)]);
  });

  it("leaves a broken entry out and says why, keeping the rest", () => {
    const r = parseRegistryIndex({ version: 1, plugins: [entry({ sha256: "xyz", asset: "http://evil.example/p.tgz" }), entry({ id: "jan.other" }), entry({ id: "jan.other" })] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.index.plugins.map((p) => p.id)).toEqual(["jan.other"]);
    expect(r.problems).toEqual(
      expect.arrayContaining([expect.stringMatching(/^plugins\[0\]\.asset: /), expect.stringMatching(/^plugins\[0\]\.sha256: /), expect.stringMatching(/^plugins\[2\]: "jan\.other" is listed twice/)]),
    );
  });

  it("allows assets on this Mac (http to it, file:) only in an index on this Mac", () => {
    for (const asset of ["http://localhost:8080/p.tgz", "http://127.0.0.1/p.tgz", "file:///tmp/p.tgz"]) {
      const local = parseRegistryIndex({ version: 1, plugins: [entry({ asset })] }, { local: true });
      expect(local.ok && local.problems, asset).toEqual([]);
      const remote = parseRegistryIndex({ version: 1, plugins: [entry({ asset })] });
      expect(remote.ok && remote.problems, asset).toEqual([expect.stringMatching(/^plugins\[0\]\.asset: must be an https URL/)]);
    }
    const far = parseRegistryIndex({ version: 1, plugins: [entry({ asset: "http://evil.example/p.tgz" })] }, { local: true });
    expect(far.ok && far.problems).toHaveLength(1);
    expect(isLocalIndex("file:///tmp/index.json") && isLocalIndex("http://localhost:4000/index.json") && !isLocalIndex("https://example.com/index.json")).toBe(true);
  });

  it("lists each window's title and role", () => {
    const bad = parseRegistryIndex({ version: 1, plugins: [entry({ contributes: { windows: ["Pomodoro"] } })] });
    expect(bad.ok && bad.problems).toEqual([expect.stringMatching(/^plugins\[0\]\.contributes\.windows: must be a list of/)]);
  });

  it("refuses an index it can't read at all", () => {
    expect(parseRegistryIndex([]).ok).toBe(false);
    expect(parseRegistryIndex({ version: 2, plugins: [] })).toEqual({ ok: false, errors: [expect.stringMatching(/^version: 2 isn't/)] });
    expect(parseRegistryIndex({ version: 1 })).toEqual({ ok: false, errors: ["plugins: must be an array"] });
  });
});

describe("wantsNewerApi", () => {
  const cases: [string, string, boolean][] = [
    ["^2.0.0", "1.0.0", true],
    ["^1.4.0", "1.0.0", true],
    ["1.1.0", "1.0.0", true],
    ["^0.9.0", "1.0.0", false],
    ["^1.0.0", "1.0.0", false],
    ["latest", "1.0.0", false],
  ];
  it.each(cases)("%s with %s: %s", (range, version, want) => expect(wantsNewerApi(range, version)).toBe(want));
});
