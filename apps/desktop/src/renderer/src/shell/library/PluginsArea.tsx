// The Library's Plugins area: Installed (each plugin with its version, where it comes from, whether
// it runs and why not, a switch, Update when the index has a newer version, and a menu to reload,
// show or uninstall it) and Community (the index's plugins matching the search, each with what it
// adds and what it says it does, Install through InstallDialog; blocked ones shown as unavailable
// with the reason). Offline, it lists what the index last held and says so. A cmd://plugin/<id>
// link brings its entry into view (`focus`) with Install focused: the confirmation is one press
// away, and installing two.

import { Badge, Button, Callout, EmptyState, IconButton, Presence, SectionHeading, Spinner, Switch } from "@cmd/ui";
import { PLUGIN_PERMISSIONS, apiMismatch, blockedBy, satisfiesApi, wantsNewerApi, type PluginInfo, type RegistryEntry } from "@cmd/protocol";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { InstallDialog } from "./InstallDialog.tsx";
import { PluginIcon } from "./PluginIcon.tsx";
import { addsLine, ago, matchesQuery, type PluginsState } from "./plugins.ts";

const SOURCE = { builtin: "Built-in", installed: "Installed", linked: "Linked" } as const;

export interface PluginsAreaProps {
  state: PluginsState;
  query: string;
  /** The API version this cmd speaks: entries outside it are shown as needing another cmd. */
  api: string;
  /** Ask before something that can't be undone; resolves true to go ahead. */
  confirm: (o: { message: string; detail?: string; confirm: string }) => Promise<boolean>;
  /** A plugin's context menu (Reload, Show in Finder, Uninstall…). */
  menu: (items: ({ label: string; run: () => void; enabled?: boolean } | "-")[]) => void;
  openUrl?: (url: string) => void;
  reveal?: (path: string) => void;
  openSettings?: () => void;
  onInstalled?: (title: string) => void;
  /** Stories: the install confirmation already open for this index entry, and Install pressed when `press`. */
  initialInstall?: { id: string; press?: boolean };
  /** A plugin to bring into view (a cmd://plugin/<id> link): its row is marked and its button focused. */
  focus?: string;
}

export function PluginsArea({ state, query, api, confirm, menu, openUrl, reveal, openSettings, onInstalled, initialInstall, focus }: PluginsAreaProps) {
  const [asking, setAsking] = useState<RegistryEntry | null>(null);
  const { plugins, registry } = state;
  const pressed = useRef(false);
  const focused = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(null);
  // A link's plugin: into view once the index is there, its button focused.
  useEffect(() => {
    if (!focus || shown.current === focus || !focused.current) return;
    shown.current = focus;
    focused.current.scrollIntoView({ block: "center" });
    focused.current.querySelector<HTMLButtonElement>(".lib-row-end button:not([disabled])")?.focus();
  }, [focus, registry, plugins]);
  const missing = !!focus && !!registry && !registry.error && !registry.entries.some((e) => e.id === focus) && !(plugins ?? []).some((p) => p.id === focus);
  useEffect(() => {
    const e = initialInstall && registry?.entries.find((x) => x.id === initialInstall.id);
    if (!e || pressed.current) return;
    pressed.current = true;
    setAsking(e);
    if (initialInstall.press) void state.install(e.id);
  }, [registry]); // eslint-disable-line react-hooks/exhaustive-deps
  const installed = (plugins ?? []).filter((p) => matchesQuery([p.title, p.id, p.description], query));
  const have = new Map((plugins ?? []).map((p) => [p.id, p]));
  const community = (registry?.entries ?? []).filter((e) => matchesQuery([e.title, e.id, e.author, e.description, ...e.contributes.windows.map((w) => w.title), ...e.contributes.commands], query));

  const uninstall = async (p: PluginInfo) => {
    const ok = await confirm({ message: `Uninstall ${p.title}?`, detail: "Its windows close and its folder is deleted. Its settings stay, in case you install it again.", confirm: "Uninstall" });
    if (ok) await state.uninstall(p.id);
  };
  /** An update that asks for more than the installed version is confirmed again, as installing was. */
  const update = async (p: PluginInfo) => {
    const asks = p.update?.permissions ?? [];
    if (asks.length && !(await confirm({ message: `${p.title} ${p.update!.version} asks for more`, detail: `It says it ${asks.map((x) => PLUGIN_PERMISSIONS[x].replace(/^./, (c) => c.toLowerCase()).replace(/\.$/, "")).join(", ")}.`, confirm: "Update" }))) return;
    await state.update(p.id);
  };
  const more = (p: PluginInfo) =>
    menu([
      ...(p.source === "linked" ? [{ label: "Reload", run: () => void state.reload(p.id) }] : []),
      { label: "Show in Finder", run: () => reveal?.(p.path), enabled: !!reveal },
      ...(p.source === "installed" ? ["-" as const, { label: "Uninstall…", run: () => void uninstall(p) }] : []),
    ]);
  const install = async () => {
    if (!asking) return;
    if (await state.install(asking.id)) {
      onInstalled?.(asking.title);
      setAsking(null);
    }
  };

  return (
    <>
      {!state.enabled && (
        <Callout tone="warning" actions={openSettings && <Button size="sm" onClick={openSettings}>Open Settings</Button>}>
          Plugins are off, so none of them runs. Turn them on in Settings → Plugins.
        </Callout>
      )}
      <section className="wl-section">
        <SectionHeading>Installed</SectionHeading>
        {plugins === null ? (
          <div className="lib-loading">
            <Spinner label="Loading plugins" />
          </div>
        ) : installed.length ? (
          <div className="lib-list">
            {installed.map((p) => (
              <InstalledRow key={p.id} p={p} api={api} state={state} onMore={() => more(p)} onUninstall={() => void uninstall(p)} onUpdate={() => void update(p)} />
            ))}
          </div>
        ) : (
          <EmptyState compact>{query ? `No installed plugin matches “${query}”.` : "Plugins you install show here. Find some under Community."}</EmptyState>
        )}
      </section>
      <section className="wl-section">
        <SectionHeading aside={registry?.fetchedAt ? <span className="lib-dim">Updated {ago(registry.fetchedAt)}</span> : undefined}>Community</SectionHeading>
        {missing && <Callout tone="warning">The community index has no plugin “{focus}”.</Callout>}
        {registry?.error && (
          <Callout
            tone={registry.entries.length ? "warning" : "danger"}
            actions={
              <Button size="sm" busy={state.reading} onClick={state.refresh}>
                Try Again
              </Button>
            }
          >
            {registry.entries.length && registry.fetchedAt ? `Couldn't reach the community index, so this is what it listed ${ago(registry.fetchedAt)}.` : `Couldn't read the community index. ${registry.error}`}
          </Callout>
        )}
        {registry === null ? (
          <div className="lib-loading">
            <Spinner label="Reading the community index" />
          </div>
        ) : community.length ? (
          <div className="lib-list">
            {community.map((e) => (
              <CommunityRow key={e.id} e={e} focus={e.id === focus ? focused : undefined} have={have.get(e.id)} api={api} blocked={blockedBy(registry, e.id, e.version)?.reason} busy={state.busy[e.id]} error={asking ? undefined : state.errors[e.id]} onInstall={() => setAsking(e)} onUpdate={() => void (have.get(e.id) ? update(have.get(e.id)!) : state.update(e.id))} />
            ))}
          </div>
        ) : query && registry.entries.length ? (
          <EmptyState compact>Nothing in the community index matches “{query}”.</EmptyState>
        ) : !registry.error ? (
          <EmptyState compact icon="puzzle-piece" title="No community plugins yet">
            Plugins people share show here. Make one with <code>cmd plugin new</code>.
          </EmptyState>
        ) : null}
      </section>
      <Presence when={asking}>
        {(entry, open) => (
          <InstallDialog
            open={open}
            entry={entry}
            busy={state.busy[entry.id] === "installing"}
            error={state.errors[entry.id]}
            onInstall={() => void install()}
            onClose={() => (state.dismiss(entry.id), setAsking(null))}
            onOpenSource={openUrl}
          />
        )}
      </Presence>
    </>
  );
}

/** Why a plugin doesn't run, for its row; null when it does or is off by choice. */
function trouble(p: PluginInfo, api: string): { tone: "danger" | "warning"; label: string } | null {
  if (p.state === "failed") return { tone: "danger", label: "Failed" };
  if (p.state === "blocked") return { tone: "danger", label: "Blocked" };
  if (p.state === "incompatible") return { tone: "warning", label: apiMismatch(p.api, api) };
  return null;
}

/** A plugin made for another plugin API: updating cmd helps, or only the plugin's author can. */

function Row({ icon, title, meta, badges, children, end, dim, flag, rowRef }: { icon: ReactNode; title: ReactNode; meta?: ReactNode; badges?: ReactNode; children?: ReactNode; end?: ReactNode; dim?: boolean; flag?: "danger" | "warning"; rowRef?: RefObject<HTMLDivElement | null> }) {
  return (
    <div className="lib-row" data-dim={dim || undefined} data-flag={flag} data-focus={rowRef ? true : undefined} ref={rowRef}>
      {icon}
      <div className="lib-row-body">
        <div className="lib-row-head">
          <span className="lib-row-title">{title}</span>
          {meta && <span className="lib-row-meta">{meta}</span>}
          {badges}
        </div>
        {children}
      </div>
      {end && <div className="lib-row-end">{end}</div>}
    </div>
  );
}

function InstalledRow({ p, api, state, onMore, onUninstall, onUpdate }: { p: PluginInfo; api: string; state: PluginsState; onMore: () => void; onUninstall: () => void; onUpdate: () => void }) {
  const busy = state.busy[p.id];
  const t = trouble(p, api);
  const error = state.errors[p.id];
  const adds = addsLine(p.contributes);
  return (
    <Row
      icon={<PluginIcon id={p.id} icon={p.icon} />}
      title={p.title}
      meta={p.version}
      dim={p.state === "disabled"}
      flag={t?.tone}
      badges={
        <>
          <Badge size="sm">{SOURCE[p.source]}</Badge>
          {t && (
            <Badge size="sm" tone={t.tone}>
              {t.label}
            </Badge>
          )}
        </>
      }
      end={
        <>
          {busy && busy !== "switching" && <Spinner label={busy === "updating" ? "Updating" : busy === "uninstalling" ? "Uninstalling" : "Reloading"} />}
          {p.update && !busy && (
            <Button size="sm" variant="primary" onClick={onUpdate}>
              Update to {p.update.version}
            </Button>
          )}
          {p.state === "blocked" && p.source === "installed" && !busy && (
            <Button size="sm" variant="danger" onClick={onUninstall}>
              Uninstall
            </Button>
          )}
          {p.state !== "blocked" && <Switch size="sm" label={`${p.enabled ? "Turn off" : "Turn on"} ${p.title}`} checked={p.enabled} disabled={!!busy} onChange={(on) => void state.setEnabled(p.id, on)} />}
          <IconButton icon="dots-three" size="sm" label="More" onClick={onMore} />
        </>
      }
    >
      {t && p.error ? <span className="lib-row-text" data-tone={t.tone}>{p.error}</span> : p.description && <span className="lib-row-text">{p.description}</span>}
      {!t && adds && <span className="lib-row-text lib-dim">{adds}</span>}
      {error && (
        <Callout compact tone="danger" onDismiss={() => state.dismiss(p.id)}>
          {error}
        </Callout>
      )}
    </Row>
  );
}

function CommunityRow({ e, focus, have, api, blocked, busy, error, onInstall, onUpdate }: { e: RegistryEntry; focus?: RefObject<HTMLDivElement | null>; have?: PluginInfo; api: string; blocked?: string; busy?: string; error?: string; onInstall: () => void; onUpdate: () => void }) {
  const fits = !api || satisfiesApi(e.api, api);
  const adds = addsLine(e.contributes);
  const titles = [...e.contributes.windows.map((w) => w.title), ...e.contributes.commands, ...e.contributes.settings].join(", ");
  const action = blocked ? (
    <Badge size="sm" tone="danger" tip={blocked}>
      Unavailable
    </Badge>
  ) : !fits ? (
    <Badge size="sm" tone="warning" tip={wantsNewerApi(e.api, api) ? `Needs plugin API ${e.api}; this cmd has ${api}. Update cmd to install it.` : `Made for plugin API ${e.api}; this cmd has ${api}. Its author needs to update it.`}>
      {apiMismatch(e.api, api)}
    </Badge>
  ) : have?.update ? (
    <Button size="sm" variant="primary" busy={busy === "updating"} onClick={onUpdate}>
      Update
    </Button>
  ) : have ? (
    <Badge size="sm" tone="success">
      Installed
    </Badge>
  ) : (
    <Button size="sm" variant={focus ? "primary" : undefined} busy={busy === "installing"} onClick={onInstall}>
      Install
    </Button>
  );
  return (
    <Row icon={<PluginIcon id={e.id} icon={e.icon} />} title={e.title} meta={`${e.author} · ${e.version}`} dim={!!blocked} end={action} rowRef={focus}>
      <span className="lib-row-text">{blocked ? `Unavailable: ${blocked}` : e.description}</span>
      {!blocked && (adds || e.permissions.length > 0) && (
        <span className="lib-row-facts">
          {adds && (
            <span className="lib-dim" data-tip={titles}>
              {adds}
            </span>
          )}
          {e.permissions.map((p) => (
            <Badge key={p} size="sm" tip={PLUGIN_PERMISSIONS[p]}>
              {p[0]!.toUpperCase() + p.slice(1)}
            </Badge>
          ))}
        </span>
      )}
      {error && (
        <Callout compact tone="danger">
          {error}
        </Callout>
      )}
    </Row>
  );
}
