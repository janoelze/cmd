// @vitest-environment happy-dom
// Settings → Plugins' plugins over stand-ins for the core (settings/plugins/fixtures.ts): included
// and installed plugins in every state, the community index with what can't be installed and why,
// the install confirmation and its outcome, updates, uninstall, offline and empty indexes, and a
// link's plugin brought into view.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { PluginsArea, type PluginsAreaProps } from "../src/renderer/src/settings/plugins/PluginsArea.tsx";
import { addsLine, usePlugins, type PluginsApi } from "../src/renderer/src/settings/plugins/plugins.ts";
import { ago } from "../src/renderer/src/settings/catalog.ts";
import { fakeApi, offline, plugins, registry } from "../src/renderer/src/settings/plugins/fixtures.ts";
import { focusAsk, useFocusEntry, type FocusAsk } from "../src/renderer/src/settings/useFocusEntry.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

function Area({ client, ask, ...p }: { client: PluginsApi; ask?: FocusAsk } & Partial<PluginsAreaProps>) {
  const state = usePlugins(client);
  useFocusEntry(ask);
  return h(PluginsArea, { state, api: "1.0.0", confirm: async () => true, menu: () => {}, ...p });
}

async function mount(props: { client: PluginsApi; ask?: FocusAsk } & Partial<PluginsAreaProps>) {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  await act(async () => root!.render(h(Area, props)));
  await act(async () => {});
  return el;
}

/** The plugins' rows (each carries its id for links), in page order: included, installed, community. */
const rows = (el: Element) => [...el.querySelectorAll("[data-entry]")].map((r) => (r.textContent ?? "").replace(/[\uE000-\uF8FF]/g, ""));
const row = (el: Element, i = 0) => el.querySelectorAll("[data-entry]")[i]!;
const section = (el: Element, title: string) => [...el.querySelectorAll(".ui-form-section")].find((s) => s.querySelector(".ui-form-section-title")?.textContent === title)!;
/** A button by its label (an icon's glyph, a private-use character, left out). */
const button = (scope: ParentNode, label: string) => [...scope.querySelectorAll("button")].find((b) => b.textContent?.replace(/[\uE000-\uF8FF]/g, "").trim() === label)!;
/** Types into a controlled field as a person would (React reads the native value). */
const typeInto = (input: HTMLInputElement, text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const settle = (ms = 0) => act(() => new Promise((r) => setTimeout(r, ms)));

it("lists included plugins with a switch only, and installed ones with why they don't run", async () => {
  const el = await mount({ client: fakeApi({ installed: [plugins.timer, plugins.broken, plugins.old, plugins.blocked, plugins.off], registry: registry({ entries: [], blocked: [] }) }) });
  const r = rows(el);
  expect(section(el, "Included").querySelectorAll("[data-entry]")).toHaveLength(1);
  expect(r[0]).toBe("Timer1 window");
  // Included: a switch, no menu, no Uninstall.
  expect(row(el).querySelector("[role=switch]")!.getAttribute("aria-label")).toBe("Turn off Timer");
  expect(row(el).querySelectorAll("button:not([role=switch])")).toHaveLength(0);
  expect(r[1]).toMatch(/Weather.*Linked.*Failed.*activate\(\) threw/);
  expect(r[2]).toMatch(/Git Log.*Made for an older cmd.*\^0\.9\.0/);
  expect(r[3]).toMatch(/Helper.*Blocked/);
  expect(el.querySelectorAll("[data-entry][data-dim]")).toHaveLength(1); // the one turned off
  // A blocked plugin can't be turned on: it has no switch, the rest have one.
  expect(row(el, 3).querySelector("[role=switch]")).toBeNull();
  expect(el.querySelectorAll("[role=switch]")).toHaveLength(4);
  expect(el.textContent).toContain("No community plugins yet");
});

it("says what goes under Installed when nothing is", async () => {
  const el = await mount({ client: fakeApi({ installed: [plugins.timer, plugins.nowplaying] }) });
  expect(section(el, "Installed").textContent).toBe("InstalledNo plugins installedBrowse the community below.");
});

it("turns a plugin off and on", async () => {
  const api = fakeApi({ installed: [plugins.pomodoro] });
  const spy = vi.spyOn(api, "setEnabled");
  const el = await mount({ client: api });
  await act(async () => el.querySelector<HTMLButtonElement>("[role=switch]")!.click());
  await settle();
  expect(spy).toHaveBeenCalledWith("jan.pomodoro", false);
  expect(el.querySelector("[role=switch]")!.getAttribute("aria-checked")).toBe("false");
});

it("shows the index: installable, installed, needing another cmd, blocked", async () => {
  const el = await mount({ client: fakeApi({ installed: [plugins.pomodoro], registry: registry() }) });
  const community = rows(el).slice(1);
  expect(community[0]).toMatch(/Pomodoro.*Jan Oelze · 1\.2\.0.*Installed/);
  expect(community[1]).toMatch(/Linear Issues.*Network.*Secrets.*Agents.*Install$/);
  expect(community[2]).toContain("1 command");
  expect(community[3]).toContain("Needs a newer cmd");
  expect(community[4]).toMatch(/Helper.*Unavailable.*sent the files/);
  expect(el.textContent).toContain("Updated 2 h ago");
});

it("asks before installing, says what plugins can do, and installs", async () => {
  const onInstalled = vi.fn();
  const api = fakeApi({ registry: registry(), installMs: 0 });
  const install = vi.spyOn(api, "install");
  const el = await mount({ client: api, onInstalled });
  const linear = el.querySelector("[data-entry='mira.linear']")!;
  await act(async () => button(linear, "Install").click());
  const dialog = document.querySelector(".plugin-install")!;
  expect(dialog.textContent).toContain("Install Linear Issues?");
  expect(dialog.textContent).toContain("Connects to the internet.");
  expect(dialog.textContent).toContain("Keeps keys and tokens you give it.");
  expect(dialog.textContent).toContain("Install only plugins you trust.");
  expect(install).not.toHaveBeenCalled();
  await act(async () => button(dialog, "Install").click());
  await settle(10);
  expect(install).toHaveBeenCalledWith({ id: "mira.linear" });
  expect(onInstalled).toHaveBeenCalledWith("Linear Issues");
  expect(rows(el)[0]).toContain("Linear Issues");
});

it("keeps the confirmation open with the store's words when the install fails", async () => {
  const el = await mount({ client: fakeApi({ registry: registry(), installMs: 0, installError: "The download of Pomodoro doesn't match the community index, so it wasn't installed." }), initialInstall: { id: "jan.pomodoro", press: true } });
  await settle(10);
  const dialog = document.querySelector(".plugin-install")!;
  expect(dialog.textContent).toContain("doesn't match the community index");
  expect(button(dialog, "Try Again")).toBeTruthy();
  expect(rows(el)).toHaveLength(5); // nothing installed: the index's five
});

it("asks again before an update that asks for more, and doesn't update when told no", async () => {
  const confirm = vi.fn(async () => false);
  const api = fakeApi({ installed: [{ ...plugins.pomodoro, update: { version: "1.2.0", permissions: ["network", "shell"] } }], registry: registry() });
  const el = await mount({ client: api, confirm });
  await act(async () => button(row(el), "Update to 1.2.0").click());
  await settle(450);
  expect(confirm).toHaveBeenCalledWith({ message: "Pomodoro 1.2.0 asks for more", detail: "It says it connects to the internet, runs programs and commands on your Mac.", confirm: "Update" });
  expect(rows(el)[0]).toContain("Update to 1.2.0");
});

it("updates and uninstalls (after asking)", async () => {
  const confirm = vi.fn(async () => true);
  const api = fakeApi({ installed: [{ ...plugins.pomodoro, update: { version: "1.2.0", permissions: [] } }], registry: registry() });
  const el = await mount({ client: api, confirm });
  await act(async () => button(row(el), "Update to 1.2.0").click());
  await settle(450);
  // Nothing more asked for: no confirmation.
  expect(confirm).not.toHaveBeenCalled();
  expect(rows(el)[0]).toContain("1.2.0");
  expect(rows(el)[0]).not.toContain("Update to");
  // Uninstall from a blocked plugin's own button.
  root!.unmount();
  const el2 = await mount({ client: fakeApi({ installed: [plugins.blocked] }), confirm });
  await act(async () => button(row(el2), "Uninstall").click());
  await settle(250);
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ message: "Uninstall Helper?" }));
  expect(el2.textContent).toContain("No plugins installed");
});

it("says when it's offline, keeping what the index last listed, and when plugins are off", async () => {
  const el = await mount({ client: fakeApi({ enabled: false, installed: [{ ...plugins.pomodoro, state: "disabled" }], registry: offline() }) });
  expect(section(el, "Installed").textContent).toContain("Off while Use plugins is off");
  expect(el.textContent).toContain("Couldn't reach the community plugins.This is the list from 3 days ago.");
  expect(rows(el)).toHaveLength(6); // Pomodoro, then the index's five
  expect(button(el, "Try Again")).toBeTruthy();
  act(() => root!.unmount());
  const el2 = await mount({ client: fakeApi({ registry: { url: "", entries: [], blocked: [], fetchedAt: null, error: "offline" } }) });
  expect(el2.textContent).toContain("Couldn't reach the community plugins.Check your connection and try again.");
  expect(el2.querySelector("input[type=search], .ui-search input")).toBeNull(); // nothing to search
});

it("checks the community for updates", async () => {
  const api = fakeApi({ registry: registry() });
  const read = vi.spyOn(api, "registry");
  const el = await mount({ client: api });
  expect(el.textContent).toContain("Updated 2 h ago");
  await act(async () => button(el, "Check for Updates").click());
  await settle();
  expect(read).toHaveBeenLastCalledWith(true);
});

it("filters by the search", async () => {
  const el = await mount({ client: fakeApi({ registry: registry() }) });
  await typeInto(section(el, "Browse Community").querySelector("input")!, "standup");
  expect(rows(el).map((r) => r.split(/[A-Z][a-z]+ ·/)[0])).toHaveLength(1);
  expect(el.textContent).toContain("Standup Notes");
});

it("words what plugins add and how long ago", () => {
  expect(addsLine({ windows: [{ role: "window" }], commands: [1, 2], settings: [] })).toBe("1 window, 2 commands");
  expect(ago(1000, 1000 + 90 * 60 * 1000)).toBe("2 h ago");
  expect(ago(0, 30 * 60 * 60 * 1000)).toBe("yesterday");
});

it("brings a link's plugin into view with Install focused, one press from its confirmation", async () => {
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.animate ??= (() => ({})) as unknown as Element["animate"];
  globalThis.matchMedia ??= (() => ({ matches: false })) as unknown as typeof matchMedia;
  const el = await mount({ client: fakeApi({ installed: [plugins.timer], registry: registry() }), focus: "mira.linear", ask: focusAsk("mira.linear") });
  await settle();
  expect(document.activeElement?.textContent).toBe("Install");
  expect(document.activeElement?.closest("[data-entry]")?.getAttribute("data-entry")).toBe("mira.linear");
  expect(document.querySelector(".plugin-install")).toBeNull(); // nothing asked or installed yet
  // Every plugin's row can be landed on: included, installed and the community's.
  expect([...el.querySelectorAll("[data-entry]")].map((r) => r.getAttribute("data-entry"))).toEqual(["cmd.timer", "jan.pomodoro", "mira.linear", "ola.standup", "kai.deploy", "evil.helper"]);
  act(() => root!.unmount());
  root = null;
  const el2 = await mount({ client: fakeApi({ registry: registry() }), focus: "nobody.nothing" });
  expect(el2.textContent).toContain("The community has no plugin “nobody.nothing”.");
});
