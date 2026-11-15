// Settings opened at a page and an entry on it from outside the Settings window: the renderers'
// openSettings and openSettingsPage ("settings-window") and cmd:// links (shared/links.ts), which
// open Settings → Plugins or Settings → Appearance on the linked plugin or theme. The release app
// registers the scheme (electron-builder's `protocols` puts it in Info.plist;
// setAsDefaultProtocolClient asks macOS to send it here). A dev build ("cmd dev") never registers
// it, so it doesn't take links from the installed app. macOS hands a link over with open-url (also
// at a cold launch, before the app is ready: held until it is); Windows and Linux start the app
// with it in argv, or hand it to the running one through second-instance. Only the page and a
// valid id are passed on; nothing is installed until the person presses Install.

import { app, ipcMain } from "electron";
import { logger } from "@cmd/protocol/node";
import { LINK_SCHEME, linkInArgs, parseCmdLink, type CmdLink } from "../shared/links.ts";

const log = logger("links");

/** A Settings page ("plugins", "remote/pair") and an entry on it to bring into view (a plugin's or theme's id). */
export interface SettingsAsk {
  page?: string;
  focus?: string;
}

export interface LinksOptions {
  /** The release app, packaged: the only one that registers the scheme. */
  register: boolean;
  /** Show the Settings window (made if there is none) at a page and entry. */
  openSettings: (ask: SettingsAsk) => void;
  /** False in the Workbench, where links do nothing. */
  links: boolean;
}

/** What a "settings-window" message asks for, from untrusted arguments: only strings pass. */
export function settingsAsk(page: unknown, focus: unknown): SettingsAsk {
  return { ...(typeof page === "string" && page ? { page } : {}), ...(typeof focus === "string" && focus ? { focus } : {}) };
}

/** Listen for "settings-window" and links; call before app.whenReady (open-url fires early on a cold launch). */
export function startLinks(o: LinksOptions): void {
  ipcMain.on("settings-window", (_e, page: unknown, focus: unknown) => o.openSettings(settingsAsk(page, focus)));
  const open = (l: CmdLink) => {
    if (!o.links) return;
    o.openSettings({ page: l.page, focus: l.focus });
    app.focus({ steal: true });
  };
  let ready = false;
  const held: CmdLink[] = [];
  const take = (link: CmdLink | null, raw: string) => {
    if (!link) return log.info("ignored a link that isn't cmd://plugin/<id> or cmd://theme/<id>", { url: raw.slice(0, 120) });
    if (ready) open(link);
    else held.push(link);
  };
  app.on("open-url", (e, url) => {
    e.preventDefault();
    take(parseCmdLink(url), url);
  });
  app.on("second-instance", (_e, argv) => {
    const raw = argv.find((a) => a.startsWith(`${LINK_SCHEME}://`));
    if (raw) take(parseCmdLink(raw), raw);
  });
  const atLaunch = linkInArgs(process.argv);
  if (atLaunch) held.push(atLaunch);
  // After the ready handlers' first turn, in which app.ts restores the app's windows.
  void app.whenReady().then(() =>
    setTimeout(() => {
      if (o.register && !app.isDefaultProtocolClient(LINK_SCHEME)) app.setAsDefaultProtocolClient(LINK_SCHEME);
      ready = true;
      for (const l of held.splice(0)) open(l);
    }, 0),
  );
}
