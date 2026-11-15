// New… (⌘N, docs/63 5.1): the four windows, then cmd's others, included plugins' and other
// plugins' (with the plugin's name), each alphabetical; then the ones you made by last use;
// typed text opens a URL or path, or makes a window with Magic.

import { describe, expect, it, vi } from "vitest";
import type { WidgetEntry } from "@cmd/protocol";

vi.mock("../src/renderer/src/lib/actions.ts", () => ({ openPath: vi.fn() }));
const { magicItem, NEW_GROUPS, newItems, openableTarget, openItems } = await import("../src/renderer/src/shell/newItems.ts");
const { platformDefaults } = await import("../src/shared/commands.ts");

const MAC = platformDefaults(true);
const entry = (ref: string, title: string, source: "yours" | "builtin" | "plugin", o: { plugin?: string; usedAt?: number } = {}): WidgetEntry =>
  ({ ref, source, kind: source === "yours" ? "magic" : ref.slice(5), title, icon: "sparkle", windows: [], ...o }) as WidgetEntry;

describe("New… items", () => {
  const library = [
    entry("plugin:hello/panel", "Hello Panel", "plugin", { plugin: "test.hello" }),
    entry("type:timer", "Timer", "builtin", { plugin: "timer" }),
    entry("magic:a", "Tokyo weather", "yours", { usedAt: 1 }),
    entry("type:youtube", "YouTube", "builtin"),
    entry("type:nowplaying", "Now Playing", "builtin", { plugin: "nowplaying" }),
    entry("type:diff", "Live Diff", "builtin"),
    entry("plugin:abc/x", "Abacus", "plugin", { plugin: "abc" }),
    entry("magic:b", "Open MRs", "yours", { usedAt: 2 }),
  ].map((e) => (e.ref.startsWith("plugin:") ? { ...e, ref: `type:${e.ref}` } : e));
  const titles = (id: string) => ({ "test.hello": "Hello" })[id];
  const items = newItems(library, MAC, () => {}, () => {}, titles);

  it("lists the four windows, cmd's others, included plugins', other plugins', then yours by last use", () => {
    expect(NEW_GROUPS).toEqual(["Open", "Windows", "Made by you", ""]);
    expect(items.map((i) => [i.group, i.label])).toEqual([
      ["Windows", "Terminal"], ["Windows", "Browser"], ["Windows", "Files"], ["Windows", "Text Editor"],
      ["Windows", "Live Diff"], ["Windows", "YouTube"],
      ["Windows", "Now Playing"], ["Windows", "Timer"],
      ["Windows", "Abacus"], ["Windows", "Hello Panel"],
      ["Made by you", "Open MRs"], ["Made by you", "Tokyo weather"],
    ]);
    expect(items[0]).toMatchObject({ label: "Terminal", hint: "⌘T" });
  });

  it("names a community or linked plugin's window by its plugin, and no other", () => {
    const hint = (label: string) => items.find((i) => i.label === label)!.hint;
    expect(hint("Hello Panel")).toBe("Hello");
    // Its plugin isn't listed (yet): its id.
    expect(hint("Abacus")).toBe("abc");
    for (const l of ["Live Diff", "Timer", "Now Playing", "Open MRs"]) expect(hint(l), l).toBeUndefined();
  });

  it("keeps each entry on its row, for the row's own actions", () => {
    expect(items.find((i) => i.label === "Tokyo weather")!.entry).toMatchObject({ ref: "magic:a", source: "yours" });
  });

  it("runs a window's own command and adds the others by their ref", () => {
    const run = vi.fn();
    const add = vi.fn();
    const xs = newItems(library, MAC, run, add);
    xs[1]!.run();
    xs.find((i) => i.label === "Live Diff")!.run();
    expect(run).toHaveBeenCalledWith("file.newBrowser");
    expect(add).toHaveBeenCalledWith("type:diff");
  });

  it("opens typed URLs and paths, and makes a window of anything else with Magic", () => {
    expect(openItems("example.com", "Open")[0]).toMatchObject({ label: "Open example.com", hint: "url" });
    expect(openItems("~/src", "Open")[0]).toMatchObject({ hint: "path" });
    expect(openItems("my open MRs", "Open")).toEqual([]);
    expect(magicItem("", MAC, () => {})[0]).toMatchObject({ group: "", label: "Make a Window with Magic", hint: "⇧⌘M" });
    const make = vi.fn();
    const [m] = magicItem("my open MRs", MAC, make);
    expect(m).toMatchObject({ group: "", label: "Make “my open MRs” with Magic" });
    m!.run();
    expect(make).toHaveBeenCalledWith("my open MRs");
    expect(magicItem("https://example.com", MAC, () => {})).toEqual([]);
    expect(openableTarget("localhost:3000")).toEqual({ kind: "url", value: "localhost:3000" });
  });
});
