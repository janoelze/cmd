// The menu bar comes from the command list (main/menu-template.ts): every command is in it
// exactly once, shown or hidden, on macOS and elsewhere, and a window's own shortcut doesn't
// register with the menu (the window runs it).
import { describe, expect, it } from "vitest";
import type { MenuItemConstructorOptions } from "electron";
import { contextTemplate, menuSlots, menuTemplate } from "../src/main/menu-template.ts";
import { COMMANDS, DEFAULT_KEYBINDINGS, norm, platformDefaults, type CommandSpec } from "../src/shared/commands.ts";

const flat = (items: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] => items.flatMap((i) => [i, ...(Array.isArray(i.submenu) ? flat(i.submenu) : [])]);

describe("the menu bar", () => {
  for (const mac of [true, false]) {
    it(`places every command exactly once (${mac ? "macOS" : "Windows/Linux"})`, () => {
      const items = flat(menuTemplate(() => {}, DEFAULT_KEYBINDINGS, { mac, appName: "cmd" }));
      const ids = items.flatMap((i) => (i.id ? [i.id] : []));
      for (const c of COMMANDS) expect(ids.filter((id) => id === c.id), c.id).toHaveLength(1);
      expect(ids.length).toBe(COMMANDS.length);
    });
  }

  it("has no Widgets menu: Magic is in File, a made window's commands in View, browsing in the app menu (docs/63)", () => {
    const mac = platformDefaults(true);
    const menus = menuTemplate(() => {}, mac, { mac: true, appName: "cmd" });
    expect(menus.map((m) => m.label ?? m.role)).not.toContain("Widgets");
    const shown = (label: string) => flat(menus.find((m) => m.label === label)!.submenu as MenuItemConstructorOptions[]).filter((i) => i.type !== "separator" && i.visible !== false).map((i) => i.label);
    expect(shown("File").slice(0, 2)).toEqual(["New…", "Make a Window with Magic…"]);
    expect(shown("File")).toContain("New App Window…");
    expect(shown("View")).toEqual(expect.arrayContaining(["Refresh Window", "Change with Magic…", "Stop Magic"]));
    expect(shown("cmd")).toEqual(expect.arrayContaining(["Settings…", "Browse Plugins…", "Browse Themes…"]));
    const items = flat(menus);
    // Old ids stay for keybindings.json, hidden; ⇧⌘L is no longer bound.
    expect(items.find((i) => i.id === "widget.library")).toMatchObject({ visible: false });
    expect(items.find((i) => i.id === "widget.remove")).toMatchObject({ label: "Close Window", visible: false });
    expect(Object.values(mac).flat()).not.toContain("Shift+Cmd+L");
  });

  it("has a group for every command's slot", () => {
    const slots = new Set(menuSlots(true));
    expect((COMMANDS as readonly CommandSpec[]).filter((c) => !slots.has(c.menu)).map((c) => c.id)).toEqual([]);
  });

  it("leaves a window's own shortcuts to the window", () => {
    const items = flat(menuTemplate(() => {}, DEFAULT_KEYBINDINGS, { mac: true, appName: "cmd" }));
    for (const c of (COMMANDS as readonly CommandSpec[]).filter((c) => c.scope === "window")) {
      expect(items.find((i) => i.id === c.id)?.registerAccelerator, c.id).toBe(false);
    }
  });

  it("keeps the app's own Reload off every command's shortcut (⌘R refreshes the selected window)", () => {
    const mac = platformDefaults(true);
    const items = flat(menuTemplate(() => {}, mac, { mac: true, appName: "cmd" }));
    const dev = items.find((i) => i.label === "Developer")!.submenu as MenuItemConstructorOptions[];
    const keys = new Set(Object.values(mac).flat().map(norm));
    // A role without an accelerator takes Electron's default (reload: ⌘R).
    for (const i of dev) expect(i.accelerator && !keys.has(norm(i.accelerator)), String(i.role)).toBe(true);
    expect(mac["view.magicRefresh"]).toEqual(["Cmd+R"]);
    const view = flat((menuTemplate(() => {}, mac, { mac: true, appName: "cmd" }).find((m) => m.label === "View")!.submenu as MenuItemConstructorOptions[]));
    expect(view.find((i) => i.id === "view.magicRefresh")).toMatchObject({ label: "Refresh Window", accelerator: "Cmd+R" });
  });

  it("lists the open workspaces under ⌃1–9 and the closed ones in File → Open Recent", () => {
    const opened: string[] = [];
    const lists = { workspaces: ["Home", "cmd"], recent: [{ path: "/src/blog", label: "blog" }] };
    const items = flat(menuTemplate(() => {}, DEFAULT_KEYBINDINGS, { mac: true, appName: "cmd", lists, openRecent: (p) => opened.push(p) }));
    expect(items.find((i) => i.id === "workspace.select2")).toMatchObject({ label: "cmd", type: "checkbox" });
    expect(items.find((i) => i.id === "workspace.select2")?.visible).not.toBe(false);
    expect(items.find((i) => i.id === "workspace.select3")).toMatchObject({ visible: false, acceleratorWorksWhenHidden: true });
    const recent = items.find((i) => i.label === "Open Recent")!;
    const blog = (recent.submenu as MenuItemConstructorOptions[])[0]!;
    blog.click!(undefined as never, undefined, undefined as never);
    expect(opened).toEqual(["/src/blog"]);
    const none = flat(menuTemplate(() => {}, DEFAULT_KEYBINDINGS, { mac: true, appName: "cmd" })).find((i) => i.label === "Open Recent")!;
    expect(none.submenu).toEqual([{ label: "No Recent Workspaces", enabled: false }]);
  });

  it("lists plugins' commands in a Plugins menu, only when there are some, keybindings.json's keys first", () => {
    const none = menuTemplate(() => {}, DEFAULT_KEYBINDINGS, { mac: true, appName: "cmd" });
    expect(none.find((m) => m.label === "Plugins")).toBeUndefined();
    const sent: string[] = [];
    const plugins = [
      { id: "plugin:jan.pomodoro.start" as const, label: "Start Pomodoro", plugin: "jan.pomodoro", keys: ["Alt+Cmd+P"] },
      // Its default is an app command's (⌘T): it doesn't get it.
      { id: "plugin:jan.pomodoro.stop" as const, label: "Stop Pomodoro", plugin: "jan.pomodoro", keys: ["Cmd+T"], checkable: true },
      { id: "plugin:test.hello.greet" as const, label: "Say Hello", plugin: "test.hello", keys: ["Alt+Cmd+P"] },
    ];
    const bindings = { ...DEFAULT_KEYBINDINGS, "plugin:test.hello.greet": ["Ctrl+Cmd+H"] };
    const menu = menuTemplate((id) => sent.push(id), bindings, { mac: true, appName: "cmd", lists: { workspaces: [], recent: [], plugins } }).find((m) => m.label === "Plugins")!;
    const items = menu.submenu as MenuItemConstructorOptions[];
    expect(items.map((i) => i.type === "separator" ? "-" : [i.label, i.accelerator, i.type])).toEqual([
      ["Start Pomodoro", "Alt+Cmd+P", undefined],
      ["Stop Pomodoro", undefined, "checkbox"],
      "-",
      ["Say Hello", "Ctrl+Cmd+H", undefined],
    ]);
    items[0]!.click!(undefined as never, undefined, undefined as never);
    expect(sent).toEqual(["plugin:jan.pomodoro.start"]);
  });

  it("shows a context-menu entry's shortcut when it is a command, without taking the key", () => {
    const [cmdItem, plain] = contextTemplate([{ id: "0", label: "Copy Session ID", accelerator: "Alt+Cmd+C" }, { id: "1", label: "Paste" }], () => {});
    expect(cmdItem).toMatchObject({ accelerator: "Alt+Cmd+C", registerAccelerator: false });
    expect(plain!.accelerator).toBeUndefined();
  });
});
