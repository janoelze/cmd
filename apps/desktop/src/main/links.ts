// The Library opened from outside an app window: Settings' Get More Themes… ("open-library") and
// cmd:// links (shared/links.ts). The release app registers the scheme (electron-builder's
// `protocols` puts it in Info.plist; setAsDefaultProtocolClient asks macOS to send it here) and
// opens the Library on the linked plugin or theme, in the front app window. A dev build ("cmd dev") never registers it, so
// it doesn't take links from the installed app. macOS hands a link over with open-url (also at a
// cold launch, before the app is ready: held until it is); Windows and Linux start the app with it
// in argv, or hand it to the running one through second-instance. Only the kind and a valid id are
// passed on; nothing is installed until the person presses Install in the Library.

import { app, BrowserWindow, ipcMain } from "electron";
import { logger } from "@cmd/protocol/node";
import { LINK_SCHEME, linkInArgs, parseCmdLink, type CmdLink } from "../shared/links.ts";

const log = logger("links");

export interface LinksOptions {
  /** The release app, packaged: the only one that registers the scheme. */
  register: boolean;
  /** The app windows (none: the Workbench, where links do nothing). */
  appWindows: () => BrowserWindow[];
  isUtility: (w: BrowserWindow | null) => boolean;
  /** An app window when there is none; null: none may open. */
  reopen: () => BrowserWindow | null;
}

const AREAS = ["widgets", "plugins", "themes"];

/** Show the Library at an area and entry in the front app window (made if there is none). */
export function openLibrary(o: Pick<LinksOptions, "appWindows" | "isUtility" | "reopen">, area: string, focus?: string): void {
  if (!AREAS.includes(area)) return;
  const focused = BrowserWindow.getFocusedWindow();
  const win = (focused && !o.isUtility(focused) ? focused : null) ?? o.appWindows()[0] ?? o.reopen();
  if (!win) return;
  const send = () => win.webContents.send("library", area, focus);
  // A window still loading (a cold launch from a link) gets it once its page listens.
  if (win.webContents.isLoading()) win.webContents.once("did-finish-load", send);
  else send();
  if (win.isMinimized()) win.restore();
  win.show();
  app.focus({ steal: true });
}

/** Listen for links and "open-library"; call before app.whenReady (open-url fires early on a cold launch). */
export function startLinks(o: LinksOptions): void {
  ipcMain.on("open-library", (_e, area: unknown, focus: unknown) => typeof area === "string" && openLibrary(o, area, typeof focus === "string" ? focus : undefined));
  const open = (l: CmdLink) => openLibrary(o, l.area, l.id);
  let ready = false;
  const held: CmdLink[] = [];
  const take = (raw: string) => {
    const link = parseCmdLink(raw);
    if (!link) return log.info("ignored a link that isn't cmd://plugin/<id> or cmd://theme/<id>", { url: raw.slice(0, 120) });
    if (ready) open(link);
    else held.push(link);
  };
  app.on("open-url", (e, url) => {
    e.preventDefault();
    take(url);
  });
  app.on("second-instance", (_e, argv) => {
    const link = linkInArgs(argv);
    if (link) take(`${LINK_SCHEME}://${link.area === "plugins" ? "plugin" : "theme"}/${link.id}`);
  });
  const atLaunch = linkInArgs(process.argv);
  if (atLaunch) held.push(atLaunch);
  // After the ready handlers' first turn, in which app.ts restores the app's windows: a link at launch opens in one of them.
  void app.whenReady().then(() =>
    setTimeout(() => {
      if (o.register && !app.isDefaultProtocolClient(LINK_SCHEME)) app.setAsDefaultProtocolClient(LINK_SCHEME);
      ready = true;
      for (const l of held.splice(0)) open(l);
    }, 0),
  );
}
