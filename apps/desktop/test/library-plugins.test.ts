// @vitest-environment happy-dom
// The Library's Plugins area over stand-ins for the core (shell/library/fixtures.ts): installed
// plugins in every state, the community index with what can't be installed and why, the install
// confirmation and its outcome, updates, uninstall, offline and empty indexes.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { PluginsArea, type PluginsAreaProps } from "../src/renderer/src/shell/library/PluginsArea.tsx";
import { addsLine, ago, usePlugins, type PluginsApi } from "../src/renderer/src/shell/library/plugins.ts";
import { fakeApi, offline, plugins, registry } from "../src/renderer/src/shell/library/fixtures.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

function Area({ client, ...p }: { client: PluginsApi } & Partial<PluginsAreaProps>) {
  const state = usePlugins(client);
  return h(PluginsArea, { state, query: "", api: "1.0.0", confirm: async () => true, menu: () => {}, ...p });
}

async function mount(props: { client: PluginsApi } & Partial<PluginsAreaProps>) {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  await act(async () => root!.render(h(Area, props)));
  await act(async () => {});
  return el;
}

const rows = (el: Element) => [...el.querySelectorAll(".lib-row")].map((r) => r.textContent ?? "");
const button = (scope: ParentNode, label: string) => [...scope.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!;
const settle = (ms = 0) => act(() => new Promise((r) => setTimeout(r, ms)));

it("lists installed plugins with where they come from and why they don't run", async () => {
  const el = await mount({ client: fakeApi({ installed: [plugins.notes, plugins.broken, plugins.old, plugins.blocked, plugins.off], registry: registry({ entries: [], blocked: [] }) }) });
  const r = rows(el);
  expect(r[0]).toContain("Scratch Notes");
  expect(r[0]).toContain("Built-in");
  expect(r[1]).toMatch(/Weather.*Linked.*Failed.*activate\(\) threw/);
  expect(r[2]).toMatch(/Git Log.*Made for an older cmd.*\^0\.9\.0/);
  expect(r[3]).toMatch(/Helper.*Blocked/);
  expect(el.querySelectorAll(".lib-row[data-dim]")).toHaveLength(1); // the one turned off
  // A blocked plugin can't be turned on: it has no switch, the rest have one.
  expect(el.querySelectorAll(".lib-row")[3]!.querySelector("[role=switch]")).toBeNull();
  expect(el.querySelectorAll("[role=switch]")).toHaveLength(4);
  expect(el.textContent).toContain("No community plugins yet");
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
  const linear = [...el.querySelectorAll(".lib-row")].find((r) => r.textContent?.includes("Linear Issues"))!;
  await act(async () => button(linear, "Install").click());
  const dialog = document.querySelector(".lib-install")!;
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
  const dialog = document.querySelector(".lib-install")!;
  expect(dialog.textContent).toContain("doesn't match the community index");
  expect(button(dialog, "Try Again")).toBeTruthy();
  expect(rows(el)).toHaveLength(5); // nothing installed: the index's five
});

it("asks again before an update that asks for more, and doesn't update when told no", async () => {
  const confirm = vi.fn(async () => false);
  const api = fakeApi({ installed: [{ ...plugins.pomodoro, update: { version: "1.2.0", permissions: ["network", "shell"] } }], registry: registry() });
  const el = await mount({ client: api, confirm });
  await act(async () => button(el.querySelector(".lib-row")!, "Update to 1.2.0").click());
  await settle(450);
  expect(confirm).toHaveBeenCalledWith({ message: "Pomodoro 1.2.0 asks for more", detail: "It says it connects to the internet, runs programs and commands on your Mac.", confirm: "Update" });
  expect(rows(el)[0]).toContain("Update to 1.2.0");
});

it("updates and uninstalls (after asking)", async () => {
  const confirm = vi.fn(async () => true);
  const api = fakeApi({ installed: [{ ...plugins.pomodoro, update: { version: "1.2.0", permissions: [] } }], registry: registry() });
  const el = await mount({ client: api, confirm });
  await act(async () => button(el.querySelector(".lib-row")!, "Update to 1.2.0").click());
  await settle(450);
  // Nothing more asked for: no confirmation.
  expect(confirm).not.toHaveBeenCalled();
  expect(rows(el)[0]).toContain("1.2.0");
  expect(rows(el)[0]).not.toContain("Update to");
  // Uninstall from a blocked plugin's own button.
  root!.unmount();
  const el2 = await mount({ client: fakeApi({ installed: [plugins.blocked] }), confirm });
  await act(async () => button(el2.querySelector(".lib-row")!, "Uninstall").click());
  await settle(250);
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ message: "Uninstall Helper?" }));
  expect(el2.textContent).toContain("Plugins you install show here");
});

it("says when it's offline, keeping what the index last listed, and when plugins are off", async () => {
  const el = await mount({ client: fakeApi({ enabled: false, registry: offline() }) });
  expect(el.textContent).toContain("Plugins are off");
  expect(el.textContent).toContain("Couldn't reach the community index, so this is what it listed 3 days ago.");
  expect(rows(el)).toHaveLength(5);
  expect(button(el, "Try Again")).toBeTruthy();
});

it("filters by the search", async () => {
  const el = await mount({ client: fakeApi({ registry: registry() }), query: "standup" });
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
  const el = await mount({ client: fakeApi({ registry: registry() }), focus: "mira.linear" });
  const row = el.querySelector(".lib-row[data-focus]")!;
  expect(row.textContent).toContain("Linear Issues");
  expect(document.activeElement?.textContent).toBe("Install");
  expect(el.querySelector(".lib-install")).toBeNull(); // nothing asked or installed yet
  act(() => root!.unmount());
  root = null;
  const el2 = await mount({ client: fakeApi({ registry: registry() }), focus: "nobody.nothing" });
  expect(el2.textContent).toContain("The community index has no plugin “nobody.nothing”.");
});
