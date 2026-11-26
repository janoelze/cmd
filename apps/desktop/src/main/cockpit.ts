// The Cockpit's window (docs/64): one floating panel above every app and every Space,
// loading cockpit.html with the app's preload. Toggled, never closed: closing hides it,
// showing it again is instant and puts the cursor in its composer. Its frame is kept in
// <state dir>/cockpit.json. Toggled by ⇧⌘C (the cockpit.toggle command, which the menu
// sends here), the top bar's button, `cmd cockpit` (the core's cockpit.toggle event) and
// the cockpit.hotkey setting, a system-wide shortcut registered while it's set. App
// windows hear whether it's shown (the top bar's button is pressed then).

import path from "node:path";
import fs from "node:fs";
import { app, autoUpdater, BrowserWindow, globalShortcut, ipcMain, screen } from "electron";
import { cmdHome, connect, logger } from "@cmd/protocol/node";
import { SETTINGS_TITLEBAR_HEIGHT, trafficLights } from "../shared/chrome.ts";
import { savedAppearance, themeQuery } from "./appearance.ts";

const here = import.meta.dirname; // apps/desktop/out/main
const log = logger("cockpit");
const file = () => path.join(cmdHome(), "cockpit.json");
/** Where pasted pictures go: the Cockpit passes attachments on as paths. */
const attachments = () => path.join(cmdHome(), "cockpit", "attachments");

interface Frame {
  x?: number;
  y?: number;
  width: number;
  height: number;
}
const DEFAULT: Frame = { width: 920, height: 620 };

let win: BrowserWindow | null = null;
let quitting = false;
app.on("before-quit", () => (quitting = true));
autoUpdater.on("before-quit-for-update", () => (quitting = true));
app.on("will-quit", () => globalShortcut.unregisterAll());

/** The Cockpit's window, while it exists: not an app window (utility.ts's isUtility counts it). */
export const isCockpit = (w: BrowserWindow | null | undefined) => !!w && w === win;
const shown = () => !!win && !win.isDestroyed() && win.isVisible();

/** The saved frame, if still on a screen; else the size, centred. */
function savedFrame(): Frame {
  try {
    const f = JSON.parse(fs.readFileSync(file(), "utf8")) as Frame;
    if (!(f.width > 0 && f.height > 0)) return DEFAULT;
    const visible = f.x !== undefined && f.y !== undefined && screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return f.x! < a.x + a.width && f.x! + f.width > a.x && f.y! < a.y + a.height && f.y! + 40 > a.y;
    });
    return visible ? f : { width: f.width, height: f.height };
  } catch {
    return DEFAULT;
  }
}

let saveTimer: NodeJS.Timeout | undefined;
function saveFrame(): void {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!win || win.isDestroyed()) return;
    try {
      fs.mkdirSync(cmdHome(), { recursive: true });
      fs.writeFileSync(file(), JSON.stringify(win.getBounds()));
    } catch {}
  }, 300);
}

/** Every app page hears whether the Cockpit is shown. */
function tell(): void {
  const on = shown();
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send("cockpit-shown", on);
}

function create(): BrowserWindow {
  const w = new BrowserWindow({
    ...savedFrame(),
    title: "Cockpit",
    minWidth: 360,
    minHeight: 320,
    show: false,
    // A panel: it floats over other apps' windows, full-screen ones too, without a Dock or ⌘` entry of its own.
    ...(process.platform === "darwin" ? { type: "panel", titleBarStyle: "hiddenInset" as const, trafficLightPosition: trafficLights(SETTINGS_TITLEBAR_HEIGHT) } : {}),
    alwaysOnTop: true,
    fullscreenable: false,
    minimizable: false,
    maximizable: false,
    backgroundColor: savedAppearance().background,
    webPreferences: {
      preload: path.join(here, "../preload/index.cjs"),
      sandbox: false,
      contextIsolation: true,
    },
  });
  w.setAlwaysOnTop(true, "floating");
  w.excludedFromShownWindowsMenu = true;
  // On every Space; skipTransformProcessType: without it macOS hides the Dock icon for a moment on each call.
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  w.on("close", (e) => {
    if (quitting) return;
    e.preventDefault();
    w.hide();
  });
  w.on("closed", () => win === w && (win = null));
  w.on("show", tell);
  w.on("hide", tell);
  w.on("move", saveFrame);
  w.on("resize", saveFrame);
  const search = `?${new URLSearchParams(themeQuery())}`;
  if (process.env.ELECTRON_RENDERER_URL) void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}/cockpit.html${search}`);
  else void w.loadFile(path.join(here, "../renderer/cockpit.html"), { search });
  return w;
}

/** Show it in front, the cursor in its composer. */
export function showCockpit(): void {
  if (!win || win.isDestroyed()) {
    const w = (win = create());
    w.once("ready-to-show", () => showCockpit());
    return;
  }
  win.show();
  win.focus();
  win.webContents.send("cockpit-focus");
}

export function hideCockpit(): void {
  if (shown()) win!.hide();
}

/** In front: hide it. Shown behind something, or hidden: bring it forward. */
export function toggleCockpit(): void {
  if (shown() && win!.isFocused()) hideCockpit();
  else showCockpit();
}

let hotkey = "";
/** The system-wide shortcut (cockpit.hotkey): the one set now, the old one let go. */
function setHotkey(next: string): void {
  next = next.trim();
  if (next === hotkey) return;
  if (hotkey) globalShortcut.unregister(hotkey);
  hotkey = next;
  if (!next) return;
  try {
    if (!globalShortcut.register(next, toggleCockpit)) log.warn(`cockpit.hotkey ${next}: another app has it`);
  } catch (err) {
    log.warn(`cockpit.hotkey ${next}: not a shortcut (${(err as Error).message})`);
  }
}

/** Follow the core: `cmd cockpit` and the hotkey setting. Reconnects with the core. */
function followCore(socketPath: string): void {
  const attach = async () => {
    try {
      const conn = await connect(socketPath);
      conn.client.onEvent((e) => {
        if (e.type === "cockpit.toggle") toggleCockpit();
        else if (e.type === "settings.updated") setHotkey(e.snapshot.settings["cockpit.hotkey"] ?? "");
      });
      await conn.client.call("events.subscribe", { types: ["cockpit.toggle", "settings.updated"] });
      setHotkey((await conn.client.call("settings.get", {})).settings["cockpit.hotkey"] ?? "");
      void conn.closed.then(() => setTimeout(attach, 250));
    } catch {
      setTimeout(attach, 250);
    }
  };
  void attach();
}

/** A pasted picture's bytes, saved under the state dir: its path (the Cockpit sends paths). */
async function saveAttachment(data: Uint8Array, name: string): Promise<string> {
  const dir = attachments();
  await fs.promises.mkdir(dir, { recursive: true });
  const safe = path.basename(name).replace(/[^\w.-]+/g, "-").slice(-80) || "pasted.png";
  const file = path.join(dir, `${Date.now().toString(36)}-${safe}`);
  await fs.promises.writeFile(file, data);
  return file;
}

/**
 * The Cockpit's IPC and its link to the core. `enabled` false (the Workbench alone): nothing
 * opens it. showWorkspace: the app window of a workspace forward, a window selected there.
 */
export function startCockpit(o: { socketPath: string; enabled: boolean; showWorkspace: (workspaceId: string, select?: string) => void }): void {
  ipcMain.on("cockpit-toggle", () => o.enabled && toggleCockpit());
  ipcMain.on("cockpit-hide", () => hideCockpit());
  ipcMain.handle("cockpit-shown", () => shown());
  // A click in its status column: that workspace's app window forward, the Cockpit stays where it is.
  ipcMain.on("cockpit-show-workspace", (_e, workspaceId: unknown, select: unknown) => {
    if (typeof workspaceId !== "string") return;
    app.focus({ steal: true });
    o.showWorkspace(workspaceId, typeof select === "string" ? select : undefined);
  });
  ipcMain.handle("cockpit-attachment", (_e, data: unknown, name: unknown) => {
    if (!(data instanceof Uint8Array) || typeof name !== "string") throw new Error("bad cockpit-attachment");
    return saveAttachment(data, name);
  });
  if (o.enabled) followCore(o.socketPath);
}
