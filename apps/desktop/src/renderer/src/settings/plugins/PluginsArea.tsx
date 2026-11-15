// Settings → Plugins' plugins, as form sections (docs/63, 5.3): Included (Timer, Now Playing: a
// switch each, never uninstalled), Installed (each with its version, whether it runs and why not,
// a switch, Update when the index has a newer version, and a menu to reload, show or uninstall it)
// and Browse community (the index's plugins matching the search, each with what it adds and what
// it says it does, Install through InstallDialog; blocked ones unavailable with the reason). Offline,
// it lists what the index last held and says so. Every row carries entryProps(id), so a
// cmd://plugin/<id> link lands on it (useFocusEntry, called by the page).

import { Badge, Button, FormActions, FormRow, FormSection, Icon, IconButton, Inline, Presence, SearchField, Spinner, Switch, Text } from "@cmd/ui";
import { PLUGIN_PERMISSIONS, apiMismatch, blockedBy, satisfiesApi, wantsNewerApi, type PluginInfo, type RegistryEntry } from "@cmd/protocol";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { entryProps } from "../useFocusEntry.ts";
import { InstallDialog } from "./InstallDialog.tsx";
import { PluginIcon } from "./PluginIcon.tsx";
import { ago, matchesQuery } from "../catalog.ts";
import { addsLine, type PluginsState } from "./plugins.ts";
import "./plugins.css";

export interface PluginsAreaProps {
  state: PluginsState;
  /** A search from around the page (the Library's field); without one, Browse community has its own. */
  query?: string;
  /** The API version this cmd speaks: entries outside it are shown as needing another cmd. */
  api: string;
  /** Ask before something that can't be undone; resolves true to go ahead. */
  confirm: (o: { message: string; detail?: string; confirm: string }) => Promise<boolean>;
  /** A plugin's context menu (Reload, Show in Finder, Uninstall…). */
  menu: (items: ({ label: string; run: () => void; enabled?: boolean } | "-")[]) => void;
  openUrl?: (url: string) => void;
  reveal?: (path: string) => void;
  onInstalled?: (title: string) => void;
  /** Stories: the install confirmation already open for this index entry, and Install pressed when `press`. */
  initialInstall?: { id: string; press?: boolean };
  /** A plugin a link asked for: its Install is the primary button, and the page says when nobody has it. */
  focus?: string;
}

export function PluginsArea({ state, query: outer, api, confirm, menu, openUrl, reveal, onInstalled, initialInstall, focus }: PluginsAreaProps) {
  const [asking, setAsking] = useState<RegistryEntry | null>(null);
  const [own, setOwn] = useState("");
  const query = outer ?? own;
  const { plugins, registry } = state;
  const pressed = useRef(false);
  const missing = !!focus && !!registry && !registry.error && !registry.entries.some((e) => e.id === focus) && !(plugins ?? []).some((p) => p.id === focus);
  useEffect(() => {
    const e = initialInstall && registry?.entries.find((x) => x.id === initialInstall.id);
    if (!e || pressed.current) return;
    pressed.current = true;
    setAsking(e);
    if (initialInstall.press) void state.install(e.id);
  }, [registry]); // eslint-disable-line react-hooks/exhaustive-deps
  const included = (plugins ?? []).filter((p) => p.source === "builtin");
  const installed = (plugins ?? []).filter((p) => p.source !== "builtin");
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
  const loading = (label: string) => (
    <FormRow title={label}>
      <Spinner label={label} />
    </FormRow>
  );

  return (
    <>
      {included.length > 0 && (
        <FormSection title="Included">
          {included.map((p) => (
            <PluginRow key={p.id} p={p} api={api} state={state} />
          ))}
        </FormSection>
      )}
      <FormSection title="Installed" aside={!state.enabled && installed.length ? "Off while Use plugins is off" : undefined}>
        {plugins === null
          ? loading("Loading plugins")
          : installed.length
            ? installed.map((p) => <PluginRow key={p.id} p={p} api={api} state={state} onMore={() => more(p)} onUninstall={() => void uninstall(p)} onUpdate={() => void update(p)} />)
            : <FormRow title="No plugins installed" description="Browse the community below." />}
      </FormSection>
      <FormSection title="Browse Community" aside={outer === undefined && !!registry?.entries.length && <SearchField size="sm" value={own} onChange={setOwn} placeholder="Search community plugins" />}>
        {missing && <FormRow lead={<Icon name="warning" size={18} />} title={`The community has no plugin “${focus}”.`} />}
        {registry?.error && (
          <FormRow
            lead={<Icon name="wifi-slash" size={18} />}
            title="Couldn't reach the community plugins."
            description={registry.entries.length && registry.fetchedAt ? `This is the list from ${ago(registry.fetchedAt)}.` : "Check your connection and try again."}
          >
            <Button size="sm" busy={state.reading} onClick={state.refresh}>
              Try Again
            </Button>
          </FormRow>
        )}
        {registry === null ? (
          loading("Reading the community plugins")
        ) : community.length ? (
          community.map((e) => <CommunityRow key={e.id} e={e} asked={e.id === focus} have={have.get(e.id)} api={api} blocked={blockedBy(registry, e.id, e.version)?.reason} busy={state.busy[e.id]} error={asking ? undefined : state.errors[e.id]} onInstall={() => setAsking(e)} onUpdate={() => void (have.get(e.id) ? update(have.get(e.id)!) : state.update(e.id))} />)
        ) : query && registry.entries.length ? (
          <FormRow title={`No community plugin matches “${query}”`} />
        ) : !registry.error ? (
          <FormRow
            title="No community plugins yet"
            description={
              <>
                Plugins people share show here. Make one with <code>cmd plugin new</code>.
              </>
            }
          />
        ) : null}
      </FormSection>
      <FormActions hint={registry?.fetchedAt ? `Updated ${ago(registry.fetchedAt)}` : undefined}>
        <Button icon="arrow-clockwise" busy={state.reading} onClick={state.refresh}>
          Check for Updates
        </Button>
      </FormActions>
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

/** The title's line after the name: the version, then badges. */
function Facts({ meta, children }: { meta?: string; children?: ReactNode }) {
  return (
    <>
      {meta && (
        <Text tone="dim" size="sm">
          {meta}
        </Text>
      )}
      {children}
    </>
  );
}

/** An included or installed plugin: a switch, and for installed ones Update, Uninstall (blocked) and a menu. */
function PluginRow({ p, api, state, onMore, onUninstall, onUpdate }: { p: PluginInfo; api: string; state: PluginsState; onMore?: () => void; onUninstall?: () => void; onUpdate?: () => void }) {
  const busy = state.busy[p.id];
  const t = trouble(p, api);
  const error = state.errors[p.id];
  const adds = addsLine(p.contributes);
  const included = p.source === "builtin";
  return (
    <FormRow
      {...entryProps(p.id)}
      lead={<PluginIcon id={p.id} icon={p.icon} />}
      title={p.title}
      dim={p.state === "disabled"}
      accessory={
        <Facts meta={included ? undefined : p.version}>
          {p.source === "linked" && <Badge size="sm">Linked</Badge>}
          {t && (
            <Badge size="sm" tone={t.tone}>
              {t.label}
            </Badge>
          )}
        </Facts>
      }
      description={included ? adds : p.description || adds}
      note={error ?? (t && p.error)}
      noteTone={error ? "danger" : t?.tone}
    >
      {busy && busy !== "switching" && <Spinner label={busy === "updating" ? "Updating" : busy === "uninstalling" ? "Uninstalling" : "Reloading"} />}
      {p.update && !busy && onUpdate && (
        <Button size="sm" variant="primary" onClick={onUpdate}>
          Update to {p.update.version}
        </Button>
      )}
      {p.state === "blocked" && p.source === "installed" && !busy && onUninstall && (
        <Button size="sm" variant="danger" onClick={onUninstall}>
          Uninstall
        </Button>
      )}
      {p.state !== "blocked" && <Switch label={`${p.enabled ? "Turn off" : "Turn on"} ${p.title}`} checked={p.enabled} disabled={!!busy} onChange={(on) => void state.setEnabled(p.id, on)} />}
      {onMore && <IconButton icon="dots-three" size="sm" label="More" onClick={onMore} />}
    </FormRow>
  );
}

function CommunityRow({ e, asked, have, api, blocked, busy, error, onInstall, onUpdate }: { e: RegistryEntry; asked: boolean; have?: PluginInfo; api: string; blocked?: string; busy?: string; error?: string; onInstall: () => void; onUpdate: () => void }) {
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
    <Button size="sm" variant={asked ? "primary" : undefined} busy={busy === "installing"} onClick={onInstall}>
      Install
    </Button>
  );
  const facts = !blocked && (adds || e.permissions.length > 0) && (
    <Inline wrap>
      {adds && <span data-tip={titles}>{adds}</span>}
      {e.permissions.map((p) => (
        <Badge key={p} size="sm" tip={PLUGIN_PERMISSIONS[p]}>
          {p[0]!.toUpperCase() + p.slice(1)}
        </Badge>
      ))}
    </Inline>
  );
  return (
    <FormRow {...entryProps(e.id)} lead={<PluginIcon id={e.id} icon={e.icon} />} title={e.title} dim={!!blocked} accessory={<Facts meta={`${e.author} · ${e.version}`} />} description={blocked ? `Unavailable: ${blocked}` : e.description} note={error ?? facts} noteTone={error ? "danger" : "dim"}>
      {action}
    </FormRow>
  );
}
