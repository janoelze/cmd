// A plugin's declarative contributions, applied from its package.json without running its
// code: its window types (kind plugin:<id>/<name>, title, icon, role and `opens` from the
// manifest) and its settings (plugins.<id>.<key>). A built-in plugin's window type may keep
// the kind it had as part of cmd (`legacyKind`: "timer"), so windows saved with it come back
// as the plugin's and scripts that open it by kind keep working; it is listed with cmd's own
// windows (WindowType.builtin). Its commands need nothing here: they are
// in PluginInfo, for the app's menu and palette. Until the core half supplies a type's
// provider (windows.registerType), a window's state is what it was opened with.

import { generatedIconUrl, pluginKind, pluginSettingKey, type PluginInfo, type Def, type PluginIcon, type PluginManifest, type PluginWindowContribution } from "@cmd/protocol";
import type { CoreContext } from "../kernel/context.ts";
import type { OpenRule, WindowType } from "../windows/types.ts";
import { toOpenTarget, type WindowTypeProvider } from "./api.ts";
import type { Scope } from "./scope.ts";

/** The app's URL of a file in a plugin's folder (main serves cmd-plugin://<id>/<path> from it). */
export const pluginUrl = (id: string, file: string) => `cmd-plugin://${id}/${file.split("/").map(encodeURIComponent).join("/")}`;

/** An icon with its URL: a file's cmd-plugin:// URL; the rest as they are. */
export const resolveIcon = (id: string, icon: PluginIcon): PluginIcon => (icon.type === "file" ? { ...icon, url: pluginUrl(id, icon.path) } : icon);

/** What a window type of a plugin draws: a Phosphor name, else the fallback and an image. */
function typeIcon(id: string, icon: PluginIcon): { icon: string; iconUrl?: string } {
  if (icon.type === "name") return { icon: icon.name };
  return { icon: "puzzle-piece", iconUrl: icon.type === "file" ? pluginUrl(id, icon.path) : generatedIconUrl(id) };
}

type State = Record<string, unknown>;

/** Runs a provider's function for its caller: its throw is the caller's error, the plugin stays on. */
export type Answer = <T>(what: string, fn: () => T) => T;

/** A window type's kind: plugin:<id>/<name>, or a built-in plugin's legacyKind (from anywhere else it is refused). */
export function contributedKind(m: PluginManifest, w: PluginWindowContribution, source: PluginInfo["source"]): string {
  if (!w.legacyKind) return pluginKind(m.id, w.name);
  if (source !== "builtin") throw new Error(`contributes.windows "${w.name}" sets legacyKind, which only plugins that come with cmd may`);
  return w.legacyKind;
}

function windowType(m: PluginManifest, w: PluginWindowContribution, source: PluginInfo["source"], providers: Map<string, WindowTypeProvider>, answer: Answer): WindowType {
  const provider = () => providers.get(w.name);
  const result = (what: string, r: unknown): { state: State; title?: string } => {
    if (!r || typeof r !== "object" || !("state" in r) || !r.state || typeof r.state !== "object") throw new Error(`${m.id}: ${w.name}.${what} must return { state, title }`);
    return r as { state: State; title?: string };
  };
  return {
    kind: contributedKind(m, w, source),
    title: w.title,
    ...typeIcon(m.id, w.icon),
    role: w.role,
    ...(w.description ? { description: w.description } : {}),
    ...(w.opens ? { opens: w.opens as OpenRule } : {}),
    plugin: m.id,
    ...(source === "builtin" ? { builtin: true } : {}),
    create(input) {
      const p = provider();
      if (!p) return { state: { ...input }, title: w.title };
      const r = result("create", answer(`${w.name}.create`, () => p.create(input as never)));
      return { state: r.state, title: typeof r.title === "string" ? r.title : w.title };
    },
    update(state, patch) {
      const p = provider();
      if (!p?.update) return { state: { ...state, ...patch } };
      return result("update", answer(`${w.name}.update`, () => p.update!(state as never, patch as never)));
    },
    fromTarget(target) {
      const p = provider();
      if (p?.fromTarget) return answer(`${w.name}.fromTarget`, () => p.fromTarget!(toOpenTarget(target)));
      return target.type === "path" ? { path: target.path } : { url: target.url };
    },
    remoteState(state) {
      const p = provider();
      if (!p?.remoteState) return {};
      try {
        return answer(`${w.name}.remoteState`, () => p.remoteState!(state as never));
      } catch {
        return {};
      }
    },
  };
}

/** Register a plugin's window types and settings into `scope` (gone when it is disposed). */
export function contribute(core: Pick<CoreContext, "windowTypes" | "settings">, m: PluginManifest, source: PluginInfo["source"], scope: Scope, providers: Map<string, WindowTypeProvider>, answer: Answer): void {
  for (const w of m.contributes.windows) {
    const t = windowType(m, w, source, providers, answer);
    if (core.windowTypes.get(t.kind)) throw new Error(`the window type ${t.kind} is already there`);
    core.windowTypes.register(t);
    scope.add(() => core.windowTypes.get(t.kind) === t && core.windowTypes.unregister(t.kind));
  }
  if (m.contributes.settings.length) {
    const defs: Record<string, Def> = {};
    for (const { key, ...def } of m.contributes.settings) defs[pluginSettingKey(m.id, key)] = def as Def;
    scope.add(core.settings.contribute(defs));
  }
}
