// cmd-plugin://<id>/<path>: the files of a plugin's folder (its view half's ES module, its
// stylesheet, theme JSON, icons) for the app's own pages. Where a plugin's folder is comes from
// the core (plugins.list), never from the page: a path that leaves the folder, names a dot-file
// or a type a page has no use for is refused. cmd-plugin://host/<name>.js: the shim modules that
// hand a plugin's bundle the app's own React and @cmd/api modules; the renderer writes them
// (renderer/src/plugins/host.ts) and the import map in renderer/index.html points bare imports
// ("react", "@cmd/api/ui") here. Registered on the default session only: browser windows' pages
// (their own session) can't reach it.

import { ipcMain, protocol } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import type { PluginInfo } from "@cmd/protocol";
import { connect, logger, type Connection } from "@cmd/protocol/node";

const log = logger("plugins");

/** The scheme, as registerSchemesAsPrivileged takes it (before the app is ready): modules and fetch need CORS. */
export const PLUGIN_SCHEME = { scheme: "cmd-plugin", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } };

/** What a plugin's folder may serve, by extension. */
const TYPES: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};

/**
 * A file inside `root` from a URL's path: decoded, every segment a plain name (no "..", no dot-files,
 * no empty segments), of a type in TYPES. Null for anything else. (The symlink check is serve's.)
 */
export function pluginFile(root: string, urlPath: string): string | null {
  let rel: string;
  try {
    rel = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const parts = rel.replace(/^\//, "").split("/");
  if (!parts.length || parts.some((p) => !p || p.startsWith(".") || p.includes("\\") || p.includes("\0"))) return null;
  if (!TYPES[path.extname(parts.at(-1)!).toLowerCase()]) return null;
  return path.join(root, ...parts);
}

const shims = new Map<string, string>();
// The renderer writes the shim modules before it imports a plugin (they re-export from its own
// modules, so only it knows their names).
ipcMain.handle("plugin-host-shims", (_e, modules: unknown) => {
  if (!modules || typeof modules !== "object") return;
  for (const [name, source] of Object.entries(modules as Record<string, unknown>)) if (/^[a-z0-9-]+\.js$/.test(name) && typeof source === "string") shims.set(name, source);
});

const headers = (type: string) => ({ "content-type": type, "access-control-allow-origin": "*", "cache-control": "no-cache" });
const refuse = (status: number, text: string) => new Response(text, { status, headers: { "content-type": "text/plain", "access-control-allow-origin": "*" } });

/**
 * Plugins' folders by id, from `ask` (the core's plugins.list), asked at most once a second. An id
 * the list in hand lacks is asked about once more before it counts as unknown: a plugin installed
 * or linked a moment ago loads its view at once, and the answer isn't a 404 from an old list.
 */
export function pluginFolders(ask: () => Promise<Map<string, string> | null>, now = Date.now): (id: string) => Promise<string | undefined> {
  let folders = new Map<string, string>();
  let fetchedAt = -Infinity;
  let asking: Promise<Map<string, string>> | null = null;
  const fetch = () =>
    (asking ??= ask()
      .then((m) => {
        if (m) (folders = m), (fetchedAt = now());
        return folders;
      })
      .finally(() => (asking = null)));
  return async (id) => {
    const fresh = now() - fetchedAt < 1000;
    const known = (fresh ? folders : await fetch()).get(id);
    if (known || !fresh) return known;
    return (await fetch()).get(id);
  };
}

/**
 * Serve cmd-plugin:// (call in app.whenReady); the core is asked where each plugin's folder is, over a
 * connection of its own for that question only (pluginFolders): built-in plugins' views load at
 * every launch, and a connection kept open would outlive a core restart as one client too few.
 */
export function servePlugins(socketPath: string): void {
  const folderOf = pluginFolders(async () => {
    const conn: Connection = await connect(socketPath);
    try {
      if (!conn.client.has("plugins.list")) return null;
      const r = await conn.client.call("plugins.list", {});
      return new Map(r.plugins.map((p: PluginInfo) => [p.id, p.path]));
    } finally {
      conn.close();
    }
  });
  protocol.handle("cmd-plugin", async (req) => {
    const url = new URL(req.url);
    if (url.hostname === "host") {
      const source = shims.get(url.pathname.slice(1));
      return source === undefined ? refuse(404, "no such host module") : new Response(source, { headers: headers(TYPES[".js"]!) });
    }
    let root: string | undefined;
    try {
      root = await folderOf(url.hostname);
    } catch (err) {
      log.warn(`plugins.list failed: ${(err as Error).message}`);
    }
    if (!root) return refuse(404, "no such plugin");
    const file = pluginFile(root, url.pathname);
    if (!file) return refuse(403, "not a file a plugin serves");
    try {
      // Inside its folder once links are followed too.
      const [real, top] = await Promise.all([fs.realpath(file), fs.realpath(root)]);
      if (real !== top && !real.startsWith(top + path.sep)) return refuse(403, "outside the plugin's folder");
      return new Response(await fs.readFile(real), { headers: headers(TYPES[path.extname(file).toLowerCase()]!) });
    } catch {
      return refuse(404, "not found");
    }
  });
}
