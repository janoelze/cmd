// @vitest-environment happy-dom
// Settings → Appearance's themes over stand-ins for the core (settings/themes/fixtures.ts): one
// gallery per appearance (built in and yours: in use, broken, blocked), pressing a card to use it,
// the community's cards with Install and no confirmation, Uninstall, offline and empty indexes, the
// community search, and every card marked for a cmd://theme link (entryProps), which turns the
// gallery to that theme's appearance.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { BUILTIN_THEME_IDS } from "@cmd/protocol";
import { ThemesArea, type ThemesAreaProps } from "../src/renderer/src/settings/themes/ThemesArea.tsx";
import { useThemeStore, type ThemesApi } from "../src/renderer/src/settings/themes/themes.ts";
import { fakeThemesApi, themeEntries, themeRegistry, themesOffline, userThemes } from "../src/renderer/src/settings/themes/fixtures.ts";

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
  return h(ThemesArea, { state, chosen: { dark: "dark", light: "light" }, onUse: () => {}, confirm: async () => true, menu: () => {}, ...p });
}

async function mount(props: { client: ThemesApi } & Partial<ThemesAreaProps>) {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  await act(async () => root!.render(h(Area, props)));
  await act(async () => {});
  return el;
}

/** The gallery: one section, its cards yours, the built-in ones, then the community's. */
const section = (el: Element) => el.querySelector("section.ui-form-section")!;
const gallery = (el: Element) => [...section(el).querySelectorAll(".ui-theme-card")];
const listed = new Set(themeEntries.map((e) => e.id));
/** The community's cards: the index's themes you don't have (with Install, or Unavailable). */
const community = (el: Element) => gallery(el).filter((c) => listed.has(c.getAttribute("data-entry")!) && !c.textContent!.includes("Installed") && !c.querySelector("[aria-label=More]"));
const ids = (cards: Element[]) => cards.map((c) => c.getAttribute("data-entry"));
const titles = (cards: Element[]) => cards.map((c) => c.querySelector(".ui-theme-card-name")!.textContent);
const card = (el: Element, id: string) => el.querySelector<HTMLElement>(`.ui-theme-card[data-entry="${id}"]`)!;
const pick = (c: Element) => c.querySelector<HTMLButtonElement>(".ui-theme-card-pick");
const button = (scope: ParentNode, label: string) => [...scope.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
/** Types into a controlled field as a person would (React reads the native value). */
const typeInto = (input: HTMLInputElement, text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const settle = (ms = 0) => act(() => new Promise((r) => setTimeout(r, ms)));
const showLight = (el: Element) => act(async () => button(section(el).querySelector(".ui-form-section-head")!, "Light")!.click());

it("shows yours, then the built-in themes, of one appearance: which is in use, and why one can't be used", async () => {
  const el = await mount({ client: fakeThemesApi({ installed: [userThemes.harbor, userThemes.paper, userThemes.broken, userThemes.blocked] }), chosen: { dark: "mira.harbor", light: "light" }, appearance: "dark" });
  const dark = gallery(el);
  // Yours first (the broken one, with no appearance, in both), then the built-in dark ones; nothing from the community yet.
  expect(ids(dark)).toEqual(["mira.harbor", "my-theme", "evil.flash", ...BUILTIN_THEME_IDS.filter((id) => !/light|latte|lotus|dawn|day/.test(id))]);
  expect(dark[0]!.textContent).toMatch(/Harbor.*Installed/);
  expect(dark[0]!.hasAttribute("data-selected")).toBe(true);
  expect(pick(dark[0]!)!.getAttribute("aria-checked")).toBe("true");
  expect(dark[1]!.textContent).toMatch(/my-theme.*Can't Use.*colors\.bg: must be a colour/);
  expect(dark[2]!.textContent).toMatch(/Flash.*Blocked.*It flashes/);
  expect(pick(dark[1]!)).toBeNull(); // neither can be chosen
  expect(pick(dark[2]!)).toBeNull();
  expect(dark[1]!.querySelector(".ui-theme-preview")).toBeNull(); // the broken one has no preview
  expect(el.textContent).toContain("No community themes yet. Share yours");
  await showLight(el);
  expect(ids(gallery(el)).slice(0, 2)).toEqual(["ola.paper", "my-theme"]);
  expect(card(el, "light").hasAttribute("data-selected")).toBe(true);
});

it("uses a card's theme for its appearance when pressed", async () => {
  const onUse = vi.fn();
  const el = await mount({ client: fakeThemesApi({ installed: [userThemes.paper] }), chosen: { dark: "nord", light: "light" }, appearance: "dark", onUse });
  expect(card(el, "nord").hasAttribute("data-selected")).toBe(true);
  await act(async () => pick(card(el, "dracula"))!.click());
  expect(onUse).toHaveBeenCalledWith("dark", "dracula");
  await showLight(el);
  await act(async () => pick(card(el, "ola.paper"))!.click());
  expect(onUse).toHaveBeenCalledWith("light", "ola.paper");
});

it("turns the gallery to the appearance chosen above", async () => {
  const el = await mount({ client: fakeThemesApi(), appearance: "dark" });
  expect(card(el, "nord")).toBeTruthy();
  act(() => root!.render(h(Area, { client: fakeThemesApi(), appearance: "light" })));
  await settle();
  expect(el.querySelector('[data-entry="nord"]')).toBeNull();
  expect(card(el, "github-light")).toBeTruthy();
});

it("ends the gallery with the community's themes of its appearance: install with one press, then it's yours; a blocked one can't be installed", async () => {
  const api = fakeThemesApi({ installed: [userThemes.harbor], registry: themeRegistry(), installMs: 0 });
  const install = vi.spyOn(api, "install");
  const onInstalled = vi.fn();
  const el = await mount({ client: api, onInstalled, appearance: "dark" });
  expect(titles(community(el))).toEqual(["Ember", "Flash"]); // Harbor is yours already
  expect(ids(gallery(el)).slice(-2)).toEqual(["kai.ember", "evil.flash"]); // after the built-in ones
  expect(community(el)[0]!.textContent).toMatch(/Ember.*Kai/);
  expect(community(el)[0]!.querySelector(".ui-theme-swatch")!.getAttribute("title")).toMatch(/^Warm browns/); // the description is its tooltip
  expect(community(el)[1]!.textContent).toMatch(/Flash.*Unavailable.*It flashes/);
  expect(button(community(el)[1]!, "Install")).toBeUndefined();
  await act(async () => button(community(el)[0]!, "Install")!.click());
  await settle(10);
  expect(install).toHaveBeenCalledWith({ id: "kai.ember" });
  expect(onInstalled).toHaveBeenCalledWith("Ember");
  expect(ids(gallery(el)).slice(0, 2)).toEqual(["mira.harbor", "kai.ember"]); // now one of yours
  expect(titles(community(el))).toEqual(["Flash"]);
  await showLight(el);
  expect(titles(community(el))).toEqual(["Paper", "Sunrise Over the Harbour at Low Tide"]);
});

it("says why an install failed on its card", async () => {
  const el = await mount({ client: fakeThemesApi({ registry: themeRegistry(), installMs: 0, installError: "The download of Ember doesn't match the community index, so it wasn't installed." }), appearance: "dark" });
  await act(async () => button(card(el, "kai.ember"), "Install")!.click());
  await settle(10);
  expect(card(el, "kai.ember").textContent).toContain("doesn't match the community index");
});

it("uninstalls after asking, and says when it is the theme in use", async () => {
  const api = fakeThemesApi({ installed: [userThemes.harbor] });
  const confirm = vi.fn(async () => true);
  let items: { label: string; run: () => void }[] = [];
  const el = await mount({ client: api, confirm, appearance: "dark", chosen: { dark: "mira.harbor", light: "light" }, menu: (i) => void (items = i.filter((x) => x !== "-") as typeof items) });
  await act(async () => el.querySelector<HTMLButtonElement>("button[aria-label=More]")!.click());
  expect(items.map((i) => i.label)).toEqual(["Show in Finder", "Uninstall…"]);
  await act(async () => items.find((i) => i.label === "Uninstall…")!.run());
  await settle(250);
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ message: "Uninstall Harbor?", detail: expect.stringContaining("goes back to the Dark theme") }));
  expect(el.querySelector('[data-entry="mira.harbor"]')).toBeNull();
});

it("says when it's offline, keeping what the index last listed", async () => {
  const el = await mount({ client: fakeThemesApi({ registry: themesOffline() }), appearance: "dark" });
  expect(el.textContent).toContain("Couldn't reach the community themes.");
  expect(el.textContent).toContain("These are the ones listed 3 days ago.");
  expect(button(section(el), "Try Again")).toBeTruthy();
  expect(community(el)).toHaveLength(3);
});

it("searches every theme of both appearances with its field", async () => {
  const el = await mount({ client: fakeThemesApi({ installed: [userThemes.harbor], registry: themeRegistry() }), appearance: "dark" });
  const field = section(el).querySelector("input")!;
  expect(field.placeholder).toBe("Search themes");
  await typeInto(field, "light");
  expect(ids(gallery(el))).toEqual([...BUILTIN_THEME_IDS.filter((id) => /light|latte|lotus|dawn|day/.test(id)), "ola.paper", "jan.low-tide"]);
  expect(card(el, "ola.paper").textContent).toContain("Light"); // a search says which appearance
  await typeInto(field, "harbor");
  expect(ids(gallery(el))).toEqual(["mira.harbor"]); // yours too
  await typeInto(field, "nothing like it");
  expect(el.textContent).toContain("No theme matches “nothing like it”");
});

it("marks every card for a cmd://theme link, turns to its appearance, makes its Install the primary button, and says when nobody shared that theme", async () => {
  const el = await mount({ client: fakeThemesApi({ registry: themeRegistry() }), focus: "jan.low-tide", appearance: "dark" });
  expect(ids(community(el))).toEqual(["ola.paper", "jan.low-tide"]);
  expect(button(card(el, "jan.low-tide"), "Install")!.getAttribute("data-variant")).toBe("primary");
  act(() => root!.unmount());
  root = null;
  const el2 = await mount({ client: fakeThemesApi({ registry: themeRegistry() }), focus: "nobody.nothing" });
  expect(el2.textContent).toContain("The community has no theme “nobody.nothing”.");
  act(() => root!.unmount());
  root = null;
  const el3 = await mount({ client: fakeThemesApi({ registry: themeRegistry() }), focus: "nord", appearance: "light" });
  expect(el3.textContent).not.toContain("has no theme");
  expect(card(el3, "nord")).toBeTruthy();
});
