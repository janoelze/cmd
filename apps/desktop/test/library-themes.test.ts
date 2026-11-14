// @vitest-environment happy-dom
// The Library's Themes area over stand-ins for the core (shell/library/fixtures.ts): your themes
// (in use, to use, broken, blocked), the community's as cards, Install with no confirmation,
// Use for Dark or Light, Uninstall, offline and empty indexes, and a cmd://theme link's entry in view.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ThemesArea, type ThemesAreaProps } from "../src/renderer/src/shell/library/ThemesArea.tsx";
import { useThemeStore, type ThemesApi } from "../src/renderer/src/shell/library/themes.ts";
import { fakeThemesApi, themeRegistry, themesOffline, userThemes } from "../src/renderer/src/shell/library/fixtures.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView ??= () => {};

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

function Area({ client, ...p }: { client: ThemesApi } & Partial<ThemesAreaProps>) {
  const state = useThemeStore(client);
  return h(ThemesArea, { state, query: "", chosen: { dark: "dark", light: "light" }, onUse: () => {}, confirm: async () => true, menu: () => {}, ...p });
}

async function mount(props: { client: ThemesApi } & Partial<ThemesAreaProps>) {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  await act(async () => root!.render(h(Area, props)));
  await act(async () => {});
  return el;
}

const rows = (el: Element) => [...el.querySelectorAll(".lib-row")].map((r) => r.textContent ?? "");
const cards = (el: Element) => [...el.querySelectorAll(".lib-theme-card")];
const button = (scope: ParentNode, label: string) => [...scope.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
const settle = (ms = 0) => act(() => new Promise((r) => setTimeout(r, ms)));

it("lists your themes with a preview, which is in use, and why one can't be used", async () => {
  const el = await mount({ client: fakeThemesApi({ installed: [userThemes.harbor, userThemes.paper, userThemes.broken, userThemes.blocked] }), chosen: { dark: "mira.harbor", light: "light" } });
  const r = rows(el);
  expect(r[0]).toMatch(/Harbor.*Dark.*In Use/);
  expect(r[1]).toMatch(/Paper.*Light.*Use for Light/);
  expect(r[2]).toMatch(/my-theme.*Can't Use.*colors\.bg: must be a colour/);
  expect(r[3]).toMatch(/Flash.*Blocked.*It flashes/);
  expect(button(el.querySelectorAll(".lib-row")[3]!, "Use for Dark")).toBeUndefined();
  expect(el.querySelectorAll(".lib-row .ui-theme-preview")).toHaveLength(3); // the broken one has none
  expect(el.querySelector(".lib-row .ui-theme-preview-swatches")!.children).toHaveLength(8);
  expect(el.textContent).toContain("The themes that come with cmd are in Settings → Appearance.");
  expect(el.textContent).toContain("No community themes yet");
});

it("uses a theme for its appearance", async () => {
  const onUse = vi.fn();
  const el = await mount({ client: fakeThemesApi({ installed: [userThemes.paper] }), onUse });
  await act(async () => button(el, "Use for Light")!.click());
  expect(onUse).toHaveBeenCalledWith("light", "ola.paper");
});

it("shows the community's themes as cards: install with one press, then use it; a blocked one can't be installed", async () => {
  const api = fakeThemesApi({ installed: [userThemes.harbor], registry: themeRegistry(), installMs: 0 });
  const install = vi.spyOn(api, "install");
  const onInstalled = vi.fn();
  const el = await mount({ client: api, onInstalled });
  const c = cards(el);
  expect(c.map((x) => x.querySelector(".lib-theme-card-title")!.textContent)).toEqual(["Harbor", "Paper", "Ember", "Sunrise Over the Harbour at Low Tide", "Flash"]);
  expect(c[0]!.textContent).toMatch(/Mira · 1\.0\.0.*Use for Dark/);
  expect(c[4]!.textContent).toMatch(/Unavailable: It flashes.*Unavailable$/);
  expect(button(c[4]!, "Install")).toBeUndefined();
  await act(async () => button(c[2]!, "Install")!.click());
  await settle(10);
  expect(install).toHaveBeenCalledWith({ id: "kai.ember" });
  expect(onInstalled).toHaveBeenCalledWith("Ember");
  expect(button(cards(el)[2]!, "Use for Dark")).toBeTruthy();
  expect(rows(el).some((r) => r.includes("Ember"))).toBe(true);
});

it("says why an install failed on its card", async () => {
  const el = await mount({ client: fakeThemesApi({ registry: themeRegistry(), installMs: 0, installError: "The download of Ember doesn't match the community index, so it wasn't installed." }) });
  await act(async () => button(cards(el)[2]!, "Install")!.click());
  await settle(10);
  expect(cards(el)[2]!.textContent).toContain("doesn't match the community index");
});

it("uninstalls after asking, and says when it is the theme in use", async () => {
  const api = fakeThemesApi({ installed: [userThemes.harbor] });
  const confirm = vi.fn(async () => true);
  let items: { label: string; run: () => void }[] = [];
  const el = await mount({ client: api, confirm, chosen: { dark: "mira.harbor", light: "light" }, menu: (i) => void (items = i.filter((x) => x !== "-") as typeof items) });
  await act(async () => el.querySelector<HTMLButtonElement>("button[aria-label=More]")!.click());
  await act(async () => items.find((i) => i.label === "Uninstall…")!.run());
  await settle(250);
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ message: "Uninstall Harbor?", detail: expect.stringContaining("goes back to the Dark theme") }));
  expect(rows(el)).toEqual([]);
  expect(el.textContent).toContain("Themes you install show here.");
});

it("says when it's offline, keeping what the index last listed", async () => {
  const el = await mount({ client: fakeThemesApi({ registry: themesOffline() }) });
  expect(el.textContent).toContain("Couldn't reach the community index, so this is what it listed 3 days ago.");
  expect(cards(el)).toHaveLength(5);
});

it("filters by the search", async () => {
  const el = await mount({ client: fakeThemesApi({ installed: [userThemes.harbor], registry: themeRegistry() }), query: "light" });
  expect(cards(el).map((c) => c.querySelector(".lib-theme-card-title")!.textContent)).toEqual(["Paper", "Sunrise Over the Harbour at Low Tide"]);
  expect(rows(el)).toEqual([]);
});

it("brings a link's theme into view with Install focused, and says when the index has no such theme", async () => {
  const el = await mount({ client: fakeThemesApi({ registry: themeRegistry() }), focus: "jan.low-tide" });
  const card = el.querySelector(".lib-theme-card[data-focus]")!;
  expect(card.querySelector(".lib-theme-card-title")!.textContent).toBe("Sunrise Over the Harbour at Low Tide");
  expect(document.activeElement?.textContent).toBe("Install");
  expect(el.querySelectorAll(".lib-theme-card[data-focus]")).toHaveLength(1);
  act(() => root!.unmount());
  root = null;
  const el2 = await mount({ client: fakeThemesApi({ registry: themeRegistry() }), focus: "nobody.nothing" });
  expect(el2.textContent).toContain("The community index has no theme “nobody.nothing”.");
});
