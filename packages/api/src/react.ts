// @cmd/api/react: React for a plugin's views, opt-in. `reactView(Component)` turns a
// component into a window type's `mount`; the hooks read the view half's context
// (ViewContext) through the window it is mounted in. React comes from the host (one
// React, the app's), so a host React major is an API major for plugins that use this entry.

import { createContext, createElement, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import type { Agent, Disposable, Json, Listen, Terminal, Window, Workspace } from "./index.ts";
import type { Unmount, ViewContext, WindowHandle } from "./view.ts";

/**
 * The props `reactView` passes: the window it draws.
 * @since 1.0.0
 */
export interface WindowViewProps {
  /** @since 1.0.0 */
  win: WindowHandle;
}

const WindowContext = createContext<WindowHandle | null>(null);

/**
 * A window type's `mount` from a React component: rendered into the container, unmounted
 * when the window closes. Every hook here works inside it.
 * @since 1.0.0
 */
export function reactView(Component: ComponentType<WindowViewProps>): (container: HTMLElement, win: WindowHandle) => Unmount {
  return (container, win) => {
    const root = createRoot(container);
    root.render(createElement(WindowContext.Provider, { value: win }, createElement(Component, { win })));
    // The window's own React tree is unmounting it: a root inside it may not unmount during that commit.
    return () => void setTimeout(() => root.unmount());
  };
}

/**
 * The window the component is drawn in; it re-renders when the window changes.
 * @since 1.0.0
 */
export function useWindow(): WindowHandle {
  const win = useContext(WindowContext);
  if (!win) throw new Error("useWindow: only inside a view made with reactView");
  const snapshot = useRef(0);
  useSyncExternalStore(
    useCallback((fn: () => void) => sub(win.onDidChange, () => (snapshot.current++, fn())), [win]),
    () => snapshot.current,
  );
  return win;
}

/**
 * The view half's context (ViewContext) of the window the component is in.
 * @since 1.0.0
 */
export function useView(): ViewContext {
  const win = useContext(WindowContext);
  if (!win) throw new Error("useView: only inside a view made with reactView");
  return win.context;
}

const sub = <T>(listen: Listen<T>, fn: () => void) => {
  const d: Disposable = listen(() => fn());
  return () => d.dispose();
};

/** A value read from the context, kept current by its change event. */
function useLive<T>(listen: (cmd: ViewContext) => Listen<unknown>, read: (cmd: ViewContext) => T): T {
  const cmd = useView();
  const [value, setValue] = useState(() => read(cmd));
  useEffect(() => {
    setValue(read(cmd));
    return sub(listen(cmd), () => setValue(read(cmd)));
  }, [cmd]); // eslint-disable-line react-hooks/exhaustive-deps
  return value;
}

/**
 * Every window, kept current.
 * @since 1.0.0
 */
export function useWindows(): Window[] {
  return useLive((c) => c.windows.onDidChange, (c) => c.windows.list());
}

/**
 * The workspace in front, kept current.
 * @since 1.0.0
 */
export function useWorkspace(): Workspace {
  return useLive((c) => c.workspaces.onDidChange, (c) => c.workspaces.current());
}

/**
 * Every agent, kept current.
 * @since 1.0.0
 */
export function useAgents(): Agent[] {
  return useLive((c) => c.agents.onDidChange, (c) => c.agents.list());
}

/**
 * Every terminal, kept current.
 * @since 1.0.0
 */
export function useTerminals(): Terminal[] {
  return useLive((c) => c.terminals.onDidChange, (c) => c.terminals.list());
}

/**
 * One of your settings, kept current.
 * @since 1.0.0
 */
export function useSetting<T extends Json = Json>(key: string): T {
  const cmd = useView();
  const [value, setValue] = useState(() => cmd.settings.get<T>(key));
  useEffect(() => {
    setValue(cmd.settings.get<T>(key));
    const d = cmd.settings.onDidChange(key, (v) => setValue(v as T));
    return () => d.dispose();
  }, [cmd, key]);
  return value;
}

/**
 * What a call to your core half returned, loading and failing included; `reload` calls again.
 * @since 1.0.0
 */
export interface RpcState<T> {
  /** @since 1.0.0 */
  data: T | undefined;
  /** @since 1.0.0 */
  error: Error | undefined;
  /** @since 1.0.0 */
  loading: boolean;
  /** @since 1.0.0 */
  reload(): void;
}

/**
 * Call a method of your core half when the component mounts and when `params` change.
 * @since 1.0.0
 */
export function useRpc<T = unknown>(method: string, params?: Json): RpcState<T> {
  const cmd = useView();
  const key = JSON.stringify(params ?? null);
  const [n, setN] = useState(0);
  const [state, setState] = useState<Omit<RpcState<T>, "reload">>({ data: undefined, error: undefined, loading: true });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    cmd.rpc.call<T>(method, params).then(
      (data) => live && setState({ data, error: undefined, loading: false }),
      (e: unknown) => live && setState((s) => ({ data: s.data, error: e instanceof Error ? e : new Error(String(e)), loading: false })),
    );
    return () => void (live = false);
  }, [cmd, method, key, n]); // eslint-disable-line react-hooks/exhaustive-deps
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { ...state, reload };
}

/**
 * Follow an event your core half emits, while the component is mounted.
 * @since 1.0.0
 */
export function useRpcEvent(event: string, listener: (data: Json) => void): void {
  const cmd = useView();
  const fn = useRef(listener);
  fn.current = listener;
  useEffect(() => {
    const d = cmd.rpc.on(event, (data) => fn.current(data));
    return () => d.dispose();
  }, [cmd, event]);
}
