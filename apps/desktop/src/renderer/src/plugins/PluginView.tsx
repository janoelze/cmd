// What a plugin's window shows. PluginWindow: the host of a view half's window view, an element
// filling the window's body (data-plugin="<id>", a flex column) that the plugin's `mount` draws
// into, unmounted when the window closes or the plugin stops; a mount that throws shows its error
// in the tile. MissingView: a window whose kind has no view, a plugin's above all (it is off, failed,
// still loading, or gone), says so and offers what brings it back, instead of a blank tile.

import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { WindowViewProvider } from "@cmd/api/view";
import { parsePluginKind, type AppWindow, type PluginInfo } from "@cmd/protocol";
import { Button, CodeBlock, EmptyState, Inline, Spinner, Stack } from "@cmd/ui";
import { cmd } from "../lib/bridge.ts";
import { PlacementContext, type WindowViewProps } from "../windows/registry.ts";
import type { HandleController } from "./api.ts";
import { usePluginList } from "./list.ts";
import { reloadPluginView } from "./app.ts";
import { useViewStatus } from "./loader.ts";

/** The container fills the window's body; a plugin lays out inside it. */
const FILL: CSSProperties = { flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", position: "relative", overflow: "hidden" };

/** The view of one plugin window type, as the window registry takes it. */
export function pluginWindowComponent(plugin: PluginInfo, provider: WindowViewProvider, handle: (win: AppWindow) => HandleController) {
  return function PluginWindowView(p: WindowViewProps) {
    return <PluginWindow {...p} plugin={plugin} provider={provider} makeHandle={handle} />;
  };
}

function PluginWindow({ win, focused, plugin, provider, makeHandle }: WindowViewProps & { plugin: PluginInfo; provider: WindowViewProvider; makeHandle: (win: AppWindow) => HandleController }) {
  const placement = useContext(PlacementContext);
  const ref = useRef<HTMLDivElement>(null);
  const controller = useRef<HandleController | null>(null);
  controller.current ??= makeHandle(win);
  const [error, setError] = useState<string | null>(null);
  useLayoutEffect(() => controller.current!.update({ win, focused, placement }), [win, focused, placement]);
  useEffect(() => {
    const el = ref.current!;
    const c = controller.current!;
    let undo: ReturnType<WindowViewProvider["mount"]>;
    try {
      undo = provider.mount(el, c.handle);
    } catch (err) {
      console.error(`cmd: plugin ${plugin.id}: mount failed`, err);
      setError(err instanceof Error ? err.message : String(err));
    }
    return () => {
      try {
        if (typeof undo === "function") undo();
        else undo?.dispose();
      } catch (err) {
        console.error(`cmd: plugin ${plugin.id}: unmount failed`, err);
      }
      c.close();
    };
  }, [provider, plugin.id]);
  return (
    <>
      <div ref={ref} data-plugin={plugin.id} style={error ? { display: "none" } : FILL} />
      {error && <Problem icon="warning" title={`${plugin.title} couldn't draw this window`} error={error} action={<Button onClick={() => void reloadPluginView(plugin.id)}>Reload</Button>} />}
    </>
  );
}

/** A window's content when its kind has no view: a plugin's says why (also a built-in plugin's, by its legacy kind: "timer"), the rest name the kind. */
export function MissingView({ kind }: { kind: string }) {
  const list = usePluginList();
  const ref = parsePluginKind(kind) ?? builtinKind(list.plugins, kind);
  // Until the plugins are listed, a kind may still turn out to be a built-in plugin's.
  if (!ref && !list.loaded) return <EmptyState compact icon={<Spinner size={14} />} />;
  if (!ref) return <EmptyState compact icon="warning">No view registered for “{kind}” windows.</EmptyState>;
  return <PluginMissing plugin={ref.plugin} name={ref.name} />;
}

/** The built-in plugin whose window type has this kind as its legacyKind. */
function builtinKind(plugins: PluginInfo[], kind: string): { plugin: string; name: string } | null {
  for (const p of plugins) for (const w of p.contributes.windows) if (w.kind === kind) return { plugin: p.id, name: w.name };
  return null;
}

function PluginMissing({ plugin: id, name }: { plugin: string; name: string }) {
  const list = usePluginList();
  const view = useViewStatus(id);
  const p = list.plugins.find((x) => x.id === id);
  const setEnabled = (on: boolean) => void cmd.call("plugins.setEnabled", { id, enabled: on }).catch(() => {});
  const reload = () => void cmd.call("plugins.reload", { id }).catch(() => {});
  // Safe mode stops only plugins from outside cmd: a built-in one still runs.
  if (!list.enabled && p?.source !== "builtin") return <Problem icon="puzzle-piece" title="Plugins are off" body="Turn them on in Settings → Plugins to open this window." action={<Button onClick={() => cmd.openSettings("plugins")}>Open Settings</Button>} />;
  if (!p) return <Problem icon="puzzle-piece" title={`${id} isn't installed`} body="This window belongs to a plugin. Install it again to open the window." />;
  if (!p.enabled || p.state === "disabled") return <Problem icon="puzzle-piece" title={`${p.title} is off`} body="Turn it on to open this window." action={<Button onClick={() => setEnabled(true)}>Turn On</Button>} />;
  if (p.state === "failed") return <Problem icon="warning" title={`${p.title} couldn't start`} error={p.error} action={<Button onClick={reload}>Reload</Button>} />;
  if (p.state === "incompatible") return <Problem icon="warning" title={`${p.title} needs another version of cmd`} error={p.error} />;
  if (p.state === "blocked") return <Problem icon="prohibit" title={`${p.title} is blocked`} error={p.error} />;
  if (view?.state === "failed") return <Problem icon="warning" title={`${p.title} couldn't load its window`} error={view.error} action={<Button onClick={() => void reloadPluginView(id)}>Reload</Button>} />;
  if (p.view && view?.state !== "active") return <EmptyState compact icon={<Spinner size={14} />} />;
  return <Problem icon="puzzle-piece" title={`${p.title} doesn't draw “${name}” windows`} body="Its view didn't register one. Reload it after you fix that." action={<Button onClick={reload}>Reload</Button>} />;
}

/** An empty state with an error behind Show Error. */
function Problem(p: { icon: "warning" | "puzzle-piece" | "prohibit"; title: string; body?: ReactNode; error?: string; action?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const first = p.error?.split("\n")[0];
  const more = !!p.error && (p.error.includes("\n") || p.error.length > 120);
  return (
    <EmptyState
      compact
      icon={p.icon}
      title={p.title}
      action={
        (p.action || more) && (
          <Inline gap={1.5}>
            {p.action}
            {more && <Button variant="ghost" onClick={() => setOpen((o) => !o)}>{open ? "Hide Error" : "Show Error"}</Button>}
          </Inline>
        )
      }
    >
      <Stack gap={1.5}>
        {p.body ?? first}
        {open && p.error && <CodeBlock tone="danger">{p.error}</CodeBlock>}
      </Stack>
    </EmptyState>
  );
}
