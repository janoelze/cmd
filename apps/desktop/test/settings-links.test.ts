// Settings opened at a page and an entry from outside its window (main/links.ts): the renderers'
// openSettingsPage(page, focus) ("settings-window") and cmd:// links, held until the app is ready.
// A link opens Settings on Plugins or Appearance with the entry to bring into view, never an app window.
import { beforeEach, describe, expect, it, vi } from "vitest";

const ipc = new Map<string, (...a: unknown[]) => void>();
const appOn = new Map<string, (...a: unknown[]) => void>();
let ready!: () => void;
const app = {
  on: (ev: string, fn: (...a: unknown[]) => void) => void appOn.set(ev, fn),
  whenReady: () => new Promise<void>((r) => (ready = r)),
  focus: vi.fn(),
  isDefaultProtocolClient: () => true,
  setAsDefaultProtocolClient: vi.fn(),
};
vi.mock("electron", () => ({ app, ipcMain: { on: (ch: string, fn: (...a: unknown[]) => void) => void ipc.set(ch, fn) } }));
const { settingsAsk, startLinks } = await import("../src/main/links.ts");

const settle = async () => {
  ready();
  await new Promise((r) => setTimeout(r, 5));
};

describe("settingsAsk", () => {
  it("keeps only strings", () => {
    expect(settingsAsk("plugins", "jan.pomodoro")).toEqual({ page: "plugins", focus: "jan.pomodoro" });
    expect(settingsAsk("remote/pair", undefined)).toEqual({ page: "remote/pair" });
    expect(settingsAsk(undefined, undefined)).toEqual({});
    expect(settingsAsk(42, { id: "x" })).toEqual({});
  });
});

describe("startLinks", () => {
  beforeEach(() => (ipc.clear(), appOn.clear(), app.focus.mockClear()));

  it("openSettingsPage asks main for the page and entry", async () => {
    const open = vi.fn();
    startLinks({ register: false, openSettings: open, links: true });
    ipc.get("settings-window")!({}, "plugins", "jan.pomodoro");
    ipc.get("settings-window")!({}, "remote");
    expect(open.mock.calls).toEqual([[{ page: "plugins", focus: "jan.pomodoro" }], [{ page: "remote" }]]);
    await settle();
  });

  it("a link opens Settings on the plugin's or theme's entry once the app is ready", async () => {
    const open = vi.fn();
    startLinks({ register: false, openSettings: open, links: true });
    const preventDefault = vi.fn();
    appOn.get("open-url")!({ preventDefault }, "cmd://plugin/jan.pomodoro");
    expect(open).not.toHaveBeenCalled();
    await settle();
    expect(open).toHaveBeenCalledWith({ page: "plugins", focus: "jan.pomodoro" });
    appOn.get("open-url")!({ preventDefault }, "cmd://theme/sunrise?install=1");
    appOn.get("second-instance")!({}, ["cmd", "--flag", "cmd://plugin/jan.timer"]);
    appOn.get("open-url")!({ preventDefault }, "cmd://widget/jan.x");
    expect(open.mock.calls.slice(1)).toEqual([[{ page: "appearance", focus: "sunrise" }], [{ page: "plugins", focus: "jan.timer" }]]);
    expect(app.focus).toHaveBeenCalledTimes(3);
  });

  it("the Workbench takes no links, but still opens Settings when asked", async () => {
    const open = vi.fn();
    startLinks({ register: false, openSettings: open, links: false });
    appOn.get("open-url")!({ preventDefault() {} }, "cmd://plugin/jan.pomodoro");
    await settle();
    expect(open).not.toHaveBeenCalled();
    ipc.get("settings-window")!({}, "appearance");
    expect(open).toHaveBeenCalledWith({ page: "appearance" });
  });
});
