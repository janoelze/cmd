// @vitest-environment happy-dom
// The command palette's tabs (shell/Palette.tsx): what is typed is searched without a prefix, each
// tab lists its groups, ⇥ moves on and reports the tab (App remembers it), and it opens on the one given.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { Palette, type PaletteItem, type PaletteTab } from "../src/renderer/src/shell/Palette.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView ??= () => {};
Element.prototype.animate ??= (() => ({ cancel() {}, finished: Promise.resolve() })) as unknown as Element["animate"];
Element.prototype.getAnimations ??= () => [];
globalThis.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia;

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

const noop = () => {};
const TABS: PaletteTab[] = [{ id: "commands", label: "Commands" }, { id: "files", label: "Files", groups: ["Files"] }, { id: "sessions", label: "Sessions", groups: ["Past sessions"] }];
const items: PaletteItem[] = [{ id: "find", group: "Commands", label: "Find Next", run: noop }];
const found: PaletteItem[] = [
  { id: "f-1", group: "Files", label: "find.ts", run: noop },
  { id: "h-1", group: "Past sessions", label: "Find bar", run: noop },
];

async function mount(props: Partial<Parameters<typeof Palette>[0]>) {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  const search = vi.fn(async () => found);
  await act(async () => root!.render(h(Palette, { items, onClose: noop, tabs: TABS, search, ...props })));
  return search;
}
const settle = () => act(() => new Promise((r) => setTimeout(r, 200)));
const input = () => document.querySelector<HTMLInputElement>(".palette-input")!;
const shown = () => document.querySelector(".palette-tabs [aria-selected=true]")?.textContent;
const rows = () => [...document.querySelectorAll("[role=option]")].map((o) => o.getAttribute("aria-label"));
const key = (k: string, shiftKey = false) => act(() => void input().dispatchEvent(new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true })));

it("searches what is typed, no prefix, and ⇥ moves through the tabs, reporting each", async () => {
  const onTab = vi.fn();
  const search = await mount({ initialQuery: "find", onTab });
  await settle();
  expect(search).toHaveBeenCalledWith("find", expect.any(Function));
  expect(shown()).toMatch(/^Commands/);
  expect(rows()).toEqual(["Find Next"]);
  await key("Tab");
  expect(shown()).toMatch(/^Files/);
  expect(rows()).toEqual(["find.ts"]);
  await key("Tab", true);
  await key("Tab", true);
  expect(shown()).toMatch(/^Sessions/);
  expect(rows()).toEqual(["Find bar"]);
  expect(onTab.mock.calls.map((c) => c[0])).toEqual(["files", "commands", "sessions"]);
});

it("opens on the tab it is given", async () => {
  await mount({ initialQuery: "find", initialTab: "sessions" });
  await settle();
  expect(shown()).toMatch(/^Sessions/);
});

it("shows the palette's own items for its prefixes, whichever tab was picked, and doesn't search them", async () => {
  const search = await mount({ initialQuery: ">find", initialTab: "files" });
  await settle();
  expect(shown()).toMatch(/^Commands/);
  expect(rows()).toEqual(["Find Next"]);
  expect(search).not.toHaveBeenCalled();
});

it("unpicked, keeps showing the tab it shows while that has rows, as results arrive for another", async () => {
  // Files comes first but answers later: Commands shows meanwhile, and stays.
  const tabs: PaletteTab[] = [TABS[1]!, TABS[0]!, TABS[2]!];
  await mount({ tabs, initialQuery: "find" });
  expect(shown()).toMatch(/^Commands/);
  await settle();
  expect(shown()).toMatch(/^Commands/);
  expect(rows()).toEqual(["Find Next"]);
});
