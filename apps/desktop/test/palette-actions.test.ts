// @vitest-environment happy-dom
// A palette row's actions (shell/Palette.tsx, New…'s made windows): ⌃↵ on the highlighted row,
// a right-click or its ⋯ opens them in a menu; choosing one runs it and leaves the palette open.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { Palette, type PaletteItem } from "../src/renderer/src/shell/Palette.tsx";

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

async function mount(items: PaletteItem[], onClose = () => {}) {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  await act(async () => root!.render(h(Palette, { items, onClose, groups: ["Windows", "Made by you"] })));
  return el;
}

const menuItems = () => [...document.querySelectorAll("[role=menuitem]")].map((m) => m.getAttribute("aria-label"));
const settle = () => act(() => new Promise((r) => setTimeout(r, 20)));

function fixture() {
  const rename = vi.fn();
  const run = vi.fn();
  const items: PaletteItem[] = [
    { id: "type:timer", group: "Windows", label: "Timer", run },
    { id: "magic:w1", group: "Made by you", label: "Weather", run, actions: [{ label: "Rename…", onSelect: rename }, null, { label: "Delete…", danger: true, onSelect: () => {} }] },
  ];
  return { items, rename, run };
}

it("opens the highlighted row's actions with ⌃↵, runs the one chosen and stays open", async () => {
  const { items, rename, run } = fixture();
  const onClose = vi.fn();
  const el = await mount(items, onClose);
  const input = el.querySelector("input")!;
  const key = (k: string, o: KeyboardEventInit = {}) => act(() => void input.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, ...o })));
  // The first row has no actions: nothing opens.
  await key("Enter", { ctrlKey: true });
  await settle();
  expect(menuItems()).toEqual([]);
  await key("ArrowDown");
  expect(el.querySelectorAll(".palette-more")).toHaveLength(1);
  await key("Enter", { ctrlKey: true });
  await settle();
  expect(menuItems()).toEqual(["Rename…", "Delete…"]);
  await act(async () => (document.querySelector("[role=menuitem]") as HTMLElement).click());
  expect(rename).toHaveBeenCalledOnce();
  expect(run).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(input);
});

it("opens them on a right-click or the ⋯, without running the row", async () => {
  const { items, run } = fixture();
  const el = await mount(items);
  const row = el.querySelectorAll("[role=option]")[1]!;
  await act(async () => void row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
  await settle();
  expect(menuItems()).toEqual(["Rename…", "Delete…"]);
  expect(row.getAttribute("aria-selected")).toBe("true");
  await act(async () => void document.querySelector(".ui-menu-list")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  await settle();
  await act(async () => (el.querySelector(".palette-more") as HTMLElement).click());
  await settle();
  expect(menuItems()).toEqual(["Rename…", "Delete…"]);
  expect(run).not.toHaveBeenCalled();
});
