// Open With: the menu entries for opening a file in another window type that can show it
// (window.openers: an HTML file in the Text Editor rather than the Browser), in the macOS
// default app, and for making one of them the default for its extension (open.handlers).

import { cmd } from "./bridge.ts";
import { selectPane } from "./actions.ts";
import type { MenuEntry } from "./context.ts";

/** "Open With ▸" for a file, or only "Open with Default App" when no other window type can show it. */
export async function openWithEntries(path: string, workspaceId: string): Promise<MenuEntry[]> {
  const defaultApp = () => cmd.openPath(path, { from: "user" });
  const o = cmd.has("window.openers") ? await cmd.call("window.openers", { target: path }).catch(() => null) : null;
  if (!o || o.openers.length < 2) return [{ label: "Open with Default App", run: defaultApp }];
  const ext = o.ext;
  const open = (kind: string) =>
    void cmd.call("window.openTarget", { target: path, workspaceId, kind }).then((w) => {
      if (w) selectPane(w.id);
    });
  const always = (kind: string | null) => (ext ? void cmd.call("window.setOpener", { ext, kind }) : undefined);
  const first = o.openers[0]!.kind;
  return [
    {
      label: "Open With",
      submenu: [
        ...o.openers.map((t) => ({ label: t.kind === first ? `${t.title} (default)` : t.title, run: () => open(t.kind) })),
        "-",
        { label: "Default App", run: defaultApp },
        ...(ext
          ? [
              "-" as const,
              {
                label: `Always Open .${ext} Files With`,
                submenu: [
                  ...o.openers.map((t) => ({ label: t.title, checked: t.kind === first, run: () => always(t.kind) })),
                  ...(o.override ? ["-" as const, { label: "Restore Default", run: () => always(null) }] : []),
                ],
              },
            ]
          : []),
      ],
    },
  ];
}
