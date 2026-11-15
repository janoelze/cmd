// The Library (docs/16-widgets.md): a sheet in three areas, Widgets, Plugins and Themes, with one
// search field. Widgets: cards, yours (by last use), those plugins add (labelled with their plugin) and
// built-in ones, with a New Widget button (Magic). A click puts a widget on the board of this
// workspace; each card's menu adds, and for yours renames, duplicates, shows the folder and
// deletes. Each card has an avatar: an icon (a plugin's own image when it has one), else the
// widget's initial, in a colour of its own from its name (as projects' chips in the sidebar).
// Plugins: what is installed and what the community index offers (settings/plugins/PluginsArea.tsx).
// Themes: yours and the community's (library/ThemesArea.tsx). A cmd:// link opens it on Plugins
// or Themes with the linked entry in view (`focus`); installing is still the person's press.

import { Button, Callout, Dialog, EmptyState, IconButton, Presence, SearchField, SectionHeading, Tabs, TextField, iconNode, iconOr, toast } from "@cmd/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PluginInfo, WidgetEntry } from "@cmd/protocol";
import { cmd } from "../lib/bridge.ts";
import { addWidget, newMagic } from "../lib/actions.ts";
import { showContextMenu } from "../lib/context.ts";
import { setLibrary, useStoreValue } from "../lib/store.ts";
import { projectHue } from "../lib/model.ts";
import { PluginsArea } from "../settings/plugins/PluginsArea.tsx";
import { livePluginsApi, usePlugins, type PluginsApi } from "../settings/plugins/plugins.ts";
import { matchesQuery } from "../settings/catalog.ts";
import { ThemesArea } from "../settings/themes/ThemesArea.tsx";
import { liveThemesApi, useThemeStore, type ThemesApi } from "../settings/themes/themes.ts";
import "./library.css";

/** "Weather · Lisbon" → "W": the first letter or digit. */
const initial = (title: string) => (/[\p{L}\p{N}]/u.exec(title)?.[0] ?? "✦").toUpperCase();

export type LibraryArea = "widgets" | "plugins" | "themes";

export interface WidgetLibraryProps {
  open?: boolean;
  onClose: () => void;
  /** The area it opens on. */
  area?: LibraryArea;
  /** Stories and tests: stand-ins for the core's plugins.* methods. */
  pluginsApi?: PluginsApi;
  /** Stories and tests: stand-ins for the core's themes.* methods. */
  themesApi?: ThemesApi;
  /** An entry to bring into view in its area (a cmd:// link): a plugin's or theme's id. */
  focus?: string;
  /** Stories: widgets to show instead of the store's. */
  widgets?: WidgetEntry[];
  /** Stories: a search already typed. */
  initialQuery?: string;
  /** Stories: the install confirmation open for an index entry (PluginsArea). */
  initialInstall?: { id: string; press?: boolean };
}

export function WidgetLibrary({ open = true, onClose, area: startArea = "widgets", pluginsApi = livePluginsApi, themesApi = liveThemesApi, focus, widgets, initialQuery = "", initialInstall }: WidgetLibraryProps) {
  const stored = useStoreValue((s) => s.library);
  const library = widgets ?? stored;
  const workspaceId = useStoreValue((s) => s.workspaceId);
  const [area, setArea] = useState<LibraryArea>(startArea);
  const [query, setQuery] = useState(initialQuery);
  const [renaming, setRenaming] = useState<WidgetEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [api, setApi] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const plugins = usePlugins(pluginsApi);
  const themes = useThemeStore(themesApi);
  const darkTheme = useStoreValue((s) => s.settings.settings["theme.dark"]);
  const lightTheme = useStoreValue((s) => s.settings.settings["theme.light"]);
  // A link opens the Library again on another area or entry.
  useEffect(() => setArea(startArea), [startArea, focus]);
  // Fresh on open (widget.library events keep it current while it's open).
  useEffect(() => void (widgets || cmd.call("widget.list", {}).then(setLibrary, () => {})), [widgets]);
  useEffect(() => void pluginsApi.list().then((l) => setApi(l.api), () => {}), [pluginsApi]);

  const titles = useMemo(() => new Map((plugins.plugins ?? []).map((p: PluginInfo) => [p.id, p.title])), [plugins.plugins]);
  const pluginTitle = (e: WidgetEntry) => (e.plugin ? (titles.get(e.plugin) ?? e.plugin) : "a plugin");
  const shown = useMemo(() => library.filter((e) => matchesQuery([e.title, e.description, e.request, e.plugin && titles.get(e.plugin)], query)), [library, query, titles]);
  const yours = shown.filter((e) => e.source === "yours");
  const dev = (e: WidgetEntry) => !!e.tags?.includes("developer");
  const fromPlugins = shown.filter((e) => e.source === "plugin");
  const builtin = shown.filter((e) => e.source === "builtin" && !dev(e));
  // Shown only with Settings → Magic Widgets → Developer widgets on (the core leaves them out otherwise).
  const developer = shown.filter((e) => e.source === "builtin" && dev(e));
  const updates = (plugins.plugins ?? []).filter((p) => p.update).length;

  const fail = (err: unknown) => setError((err as Error).message);
  const add = async (e: WidgetEntry) => {
    try {
      await addWidget(e.ref, workspaceId);
      onClose();
    } catch (err) {
      fail(err);
    }
  };
  const make = () => {
    onClose();
    void newMagic();
  };
  const remove = async (e: WidgetEntry) => {
    const open = e.windows.length;
    const ok = await cmd.confirm({
      message: `Delete “${e.title}”?`,
      detail: `Its files and every version of it are deleted.${open ? ` ${open === 1 ? "The window showing it closes" : `The ${open} windows showing it close`}.` : ""} This can't be undone.`,
      confirm: "Delete",
    });
    if (!ok) return;
    try {
      // The core keeps widgets that are on a workspace: take them off first.
      for (const id of e.windows) await cmd.call("window.close", { id });
      await cmd.call("widget.delete", { ref: e.ref });
    } catch (err) {
      fail(err);
    }
  };
  const menu = (e: WidgetEntry) =>
    void showContextMenu(
      e.source !== "yours"
        ? [{ label: "Add to Workspace", run: () => void add(e) }, ...(e.source === "plugin" ? ["-" as const, { label: "Show Plugin", run: () => (setArea("plugins"), setQuery(pluginTitle(e))) }] : [])]
        : [
            { label: "Add to Workspace", run: () => void add(e) },
            "-",
            { label: "Rename…", run: () => setRenaming(e) },
            { label: "Duplicate Widget", run: () => void cmd.call("widget.duplicate", { ref: e.ref }).catch(fail) },
            { label: "Show in Finder", run: () => e.dir && cmd.revealPath(e.dir), enabled: !!e.dir },
            "-",
            { label: "Delete…", run: () => void remove(e) },
          ],
    );

  const avatar = (e: WidgetEntry) =>
    e.iconUrl ? (
      <span className="wl-avatar" data-image>
        <img src={e.iconUrl} alt="" draggable={false} />
      </span>
    ) : (
      <span className="wl-avatar" data-source={e.source} style={{ ["--hue" as string]: projectHue(e.plugin ?? e.title) }}>
        {e.source === "yours" ? <span className="wl-initial">{initial(e.title)}</span> : iconNode(iconOr(e.icon, e.source === "plugin" ? "puzzle-piece" : "sparkle"), 20)}
      </span>
    );

  const card = (e: WidgetEntry) => (
    <div key={e.ref} className="wl-card" role="button" tabIndex={0} onClick={() => void add(e)} onKeyDown={(k) => k.key === "Enter" && void add(e)} onContextMenu={(ev) => (ev.preventDefault(), menu(e))}>
      {avatar(e)}
      <span className="wl-head">
        <span className="wl-title">
          <span className="wl-name">{e.title}</span>
        </span>
        <span className="wl-source">{e.source === "builtin" ? "Built-in" : e.source === "plugin" ? `From ${pluginTitle(e)}` : "Made with Magic"}</span>
      </span>
      {(e.description || e.request) && <span className="wl-desc">{e.description || e.request}</span>}
      <IconButton className="wl-more" icon="dots-three" size="sm" label="More" onClick={(ev) => (ev.stopPropagation(), menu(e))} />
    </div>
  );

  const widgetsArea = (
    <>
      {(yours.length > 0 || !query) && (
        <section className="wl-section">
          <SectionHeading>Your Widgets</SectionHeading>
          {yours.length > 0 ? <div className="wl-grid">{yours.map(card)}</div> : <EmptyState compact>Widgets you make with Magic are kept here.</EmptyState>}
        </section>
      )}
      {fromPlugins.length > 0 && (
        <section className="wl-section">
          <SectionHeading>From Plugins</SectionHeading>
          <div className="wl-grid">{fromPlugins.map(card)}</div>
        </section>
      )}
      {builtin.length > 0 && (
        <section className="wl-section">
          <SectionHeading>Built-in</SectionHeading>
          <div className="wl-grid">{builtin.map(card)}</div>
        </section>
      )}
      {developer.length > 0 && (
        <section className="wl-section">
          <SectionHeading>Developer</SectionHeading>
          <div className="wl-grid">{developer.map(card)}</div>
        </section>
      )}
      {query && !shown.length && <EmptyState compact>Nothing matches “{query}”. New Widget makes one.</EmptyState>}
    </>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      window={{ icon: "squares-four", name: "Library" }}
      width={720}
      height={640}
      position="center"
      className="widget-library"
      divided
      toolbar={
        <>
          <Tabs
            value={area}
            onChange={setArea}
            label="Library"
            items={[
              { id: "widgets", label: "Widgets", icon: "squares-four" },
              { id: "plugins", label: "Plugins", icon: "puzzle-piece", ...(updates ? { badge: updates, tone: "accent" as const } : {}) },
              { id: "themes", label: "Themes", icon: "palette" },
            ]}
          />
          <SearchField
            fill
            ref={input}
            size="lg"
            value={query}
            placeholder={area === "widgets" ? "Search widgets" : area === "plugins" ? "Search plugins" : "Search themes"}
            onChange={setQuery}
            autoFocus
            onKeyDown={(k) => {
              if (area === "widgets" && k.key === "Enter" && shown[0]) void add(yours[0] ?? shown[0]);
            }}
          />
        </>
      }
      aside={area === "widgets" ? "Right-click a widget to rename, duplicate or delete it" : area === "plugins" ? "Plugins run with cmd's full access to your Mac" : "Themes are colours only: nothing in them runs"}
      actions={
        area === "widgets" ? (
          <Button variant="primary" icon="sparkle" onClick={make}>
            New Widget
          </Button>
        ) : area === "plugins" ? (
          <Button icon="arrow-clockwise" busy={plugins.reading} onClick={plugins.refresh}>
            Check for Updates
          </Button>
        ) : (
          <Button icon="arrow-clockwise" busy={themes.reading} onClick={themes.refresh}>
            Check for New Themes
          </Button>
        )
      }
    >
      {error && (
        <Callout tone="danger" onDismiss={() => setError(null)}>
          {error}
        </Callout>
      )}
      {area === "widgets" ? (
        widgetsArea
      ) : area === "themes" ? (
        <ThemesArea
          state={themes}
          query={query}
          chosen={{ dark: darkTheme, light: lightTheme }}
          onUse={(appearance, id) => void cmd.call("settings.set", { key: `theme.${appearance}`, value: id }).catch(fail)}
          confirm={(o) => cmd.confirm(o)}
          menu={(items) => void showContextMenu(items)}
          reveal={(p) => cmd.revealPath(p)}
          openAppearance={() => cmd.openSettings("appearance")}
          onInstalled={(title) => toast(`${title} installed`, { tone: "success" })}
          focus={focus}
          initialInstall={initialInstall?.press ? initialInstall : undefined}
        />
      ) : (
        <PluginsArea
          state={plugins}
          query={query}
          api={api}
          confirm={(o) => cmd.confirm(o)}
          menu={(items) => void showContextMenu(items)}
          openUrl={(url) => cmd.openPath(url, { from: "user" })}
          reveal={(p) => cmd.revealPath(p)}
          onInstalled={(title) => toast(`${title} installed`, { tone: "success" })}
          initialInstall={initialInstall}
          focus={focus}
        />
      )}
      <Presence when={renaming}>{(entry, open) => <RenameDialog open={open} entry={entry} onDone={() => setRenaming(null)} onError={fail} />}</Presence>
    </Dialog>
  );
}

function RenameDialog({ open, entry, onDone, onError }: { open: boolean; entry: WidgetEntry; onDone: () => void; onError: (e: unknown) => void }) {
  const [title, setTitle] = useState(entry.title);
  const save = () => {
    if (title.trim() && title.trim() !== entry.title) void cmd.call("widget.rename", { ref: entry.ref, title }).catch(onError);
    onDone();
  };
  return (
    <Dialog
      open={open}
      onClose={onDone}
      title="Rename Widget"
      width={360}
      position="center"
      actions={
        <>
          <Button onClick={onDone}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={!title.trim()}>
            Rename
          </Button>
        </>
      }
    >
      <TextField value={title} onChange={setTitle} fill autoFocus onKeyDown={(k) => k.key === "Enter" && save()} />
    </Dialog>
  );
}
