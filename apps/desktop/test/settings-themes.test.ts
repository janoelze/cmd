// @vitest-environment happy-dom
// Settings → Appearance's themes over stand-ins for the core (settings/themes/fixtures.ts): the
// built-in ones, yours (in use, to use, broken, blocked), the community's as cards, Install with no
// confirmation, Use for Dark or Light, Uninstall, offline and empty indexes, the community search,
// and every row marked for a cmd://theme link (entryProps).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { BUILTIN_THEME_IDS } from "@cmd/protocol";
import { ThemesArea, type ThemesAreaProps } from "../src/renderer/src/settings/themes/ThemesArea.tsx";
import { useThemeStore, type ThemesApi } from "../src/renderer/src/settings/themes/themes.ts";
import { fakeThemesApi, themeRegistry, themesOffline, userThemes } from "../src/renderer/src/settings/themes/fixtures.ts";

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

/** The sections in order: Built In, Installed, Browse Community. */
const section = (el: Element, i: number) => el.querySelectorAll("section.ui-form-section")[i]!;
const installed = (el: Element) => [...section(el, 1).querySelectorAll(".ui-row")];
const rows = (el: Element) => installed(el).map((r) => r.textContent ?? "");
const cards = (el: Element) => [...el.querySelectorAll(".themes-card")];
const titles = (el: Element) => cards(el).map((c) => c.querySelector(".themes-card-title")!.textContent);
const button = (scope: ParentNode, label: string) => [...scope.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
/** Types into a controlled field as a person would (React reads the native value). */
const typeInto = (input: HTMLInputElement, text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const settle = (ms = 0) => act(() => new Promise((r) => setTimeout(r, ms)));

it("lists your themes with a preview, which is in use, and why one can't be used", async () => {
  const el = await mount({ client: fakeThemesApi({ installed: [userThemes.harbor, userThemes.paper, userThemes.broken, userThemes.blocked] }), chosen: { dark: "mira.harbor", light: "light" } });
  const r = rows(el);
  expect(r[0]).toMatch(/Harbor.*Dark.*In Use/);
  expect(r[1]).toMatch(/Paper.*Light.*Use for Light/);
  expect(r[2]).toMatch(/my-theme.*Can't Use.*colors\.bg: must be a colour/);
  expect(r[3]).toMatch(/Flash.*Blocked.*It flashes/);
  expect(button(installed(el)[3]!, "Use for Dark")).toBeUndefined();
  expect(section(el, 1).querySelectorAll(".ui-theme-preview")).toHaveLength(3); // the broken one has none
  expect(installed(el)[0]!.getAttribute("data-entry")).toBe("mira.harbor");
  expect(el.textContent).toContain("No community themes yet");
});

it("lists every built-in theme with Use for its appearance, or In Use", async () => {
  const onUse = vi.fn();
  const el = await mount({ client: fakeThemesApi(), chosen: { dark: "nord", light: "light" }, onUse });
  const r = [...section(el, 0).querySelectorAll(".ui-row")];
  expect(r.map((x) => x.getAttribute("data-entry"))).toEqual([...BUILTIN_THEME_IDS]);
  const nord = r.find((x) => x.getAttribute("data-entry") === "nord")!;
  expect(nord.textContent).toMatch(/Nord.*Dark.*In Use/);
  await act(async () => button(r.find((x) => x.getAttribute("data-entry") === "github-light")!, "Use for Light")!.click());
  expect(onUse).toHaveBeenCalledWith("light", "github-light");
});

it("uses a theme for its appearance", async () => {
  const onUse = vi.fn();
  const el = await mount({ client: fakeThemesApi({ installed: [userThemes.paper] }), onUse });
  await act(async () => button(section(el, 1), "Use for Light")!.click());
  expect(onUse).toHaveBeenCalledWith("light", "ola.paper");
});

it("shows the community's themes as cards: install with one press, then use it; a blocked one can't be installed", async () => {
  const api = fakeThemesApi({ installed: [userThemes.harbor], registry: themeRegistry(), installMs: 0 });
  const install = vi.spyOn(api, "install");
  const onInstalled = vi.fn();
  const el = await mount({ client: api, onInstalled });
  const c = cards(el);
  expect(titles(el)).toEqual(["Harbor", "Paper", "Ember", "Sunrise Over the Harbour at Low Tide", "Flash"]);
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
  expect(el.textContent).toContain("Couldn't check for new themes, so these are the ones listed 3 days ago.");
  expect(cards(el)).toHaveLength(5);
});

it("filters the community's themes by its search field", async () => {
  const el = await mount({ client: fakeThemesApi({ installed: [userThemes.harbor], registry: themeRegistry() }) });
  const field = section(el, 2).querySelector("input")!;
  expect(field.placeholder).toBe("Search community themes");
  expect(titles(el)).toHaveLength(5);
  await typeInto(field, "light");
  expect(titles(el)).toEqual(["Paper", "Sunrise Over the Harbour at Low Tide"]);
  expect(rows(el)).toHaveLength(1); // yours aren't filtered
});

it("marks every card for a cmd://theme link, makes its Install the primary button, and says when nobody shared that theme", async () => {
  const el = await mount({ client: fakeThemesApi({ registry: themeRegistry() }), focus: "jan.low-tide" });
  expect(cards(el).map((c) => c.getAttribute("data-entry"))).toEqual(["mira.harbor", "ola.paper", "kai.ember", "jan.low-tide", "evil.flash"]);
  expect(button(cards(el)[3]!, "Install")!.getAttribute("data-variant")).toBe("primary");
  act(() => root!.unmount());
  root = null;
  const el2 = await mount({ client: fakeThemesApi({ registry: themeRegistry() }), focus: "nobody.nothing" });
  expect(el2.textContent).toContain("There's no community theme “nobody.nothing”.");
  act(() => root!.unmount());
  root = null;
  const el3 = await mount({ client: fakeThemesApi({ registry: themeRegistry() }), focus: "nord" });
  expect(el3.textContent).not.toContain("There's no community theme");
});
