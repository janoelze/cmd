// Installing a plugin from the community index: what it is, what it says it does (its
// permissions, in the words protocol's PLUGIN_PERMISSIONS gives each), and in plain words that
// plugins run with cmd's full access to this Mac. Install stays here while it runs (busy, not
// dismissable) and shows a failure in place; the Library closes it when the install worked.

import { Button, Callout, Dialog, iconNode, LinkButton, type IconName } from "@cmd/ui";
import { PLUGIN_PERMISSIONS, type PluginPermission, type RegistryEntry } from "@cmd/protocol";
import { PluginIcon } from "./PluginIcon.tsx";

const PERMISSION_ICON: Record<PluginPermission, IconName> = {
  network: "globe",
  files: "folder",
  shell: "terminal",
  terminals: "terminal-window",
  agents: "robot",
  secrets: "key",
};

export function InstallDialog({
  open,
  entry,
  busy,
  error,
  onInstall,
  onClose,
  onOpenSource,
}: {
  open: boolean;
  entry: RegistryEntry;
  busy: boolean;
  error?: string;
  onInstall: () => void;
  onClose: () => void;
  onOpenSource?: (url: string) => void;
}) {
  const adds = [...entry.contributes.windows.map((w) => w.title), ...entry.contributes.commands, ...entry.contributes.settings, ...entry.contributes.themes];
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Install ${entry.title}?`}
      width={440}
      position="center"
      dismissable={!busy}
      className="lib-install"
      aside={onOpenSource && <LinkButton tone="dim" onClick={() => onOpenSource(entry.repo)}>View Source</LinkButton>}
      actions={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" busy={busy} onClick={onInstall} autoFocus>
            {error ? "Try Again" : "Install"}
          </Button>
        </>
      }
    >
      <div className="lib-install-head">
        <PluginIcon id={entry.id} icon={entry.icon} size="lg" />
        <div className="lib-install-name">
          <span className="lib-row-title">{entry.title}</span>
          <span className="lib-row-meta">
            {entry.author} · {entry.version}
          </span>
        </div>
      </div>
      <p className="lib-install-text">{entry.description}</p>
      {adds.length > 0 && <p className="lib-install-text lib-dim">Adds {list(adds)}.</p>}
      <div className="lib-install-perms">
        <span className="lib-install-label">It says it</span>
        {entry.permissions.length ? (
          <ul>
            {entry.permissions.map((p) => (
              <li key={p}>
                {iconNode(PERMISSION_ICON[p], 16)}
                <span>{PLUGIN_PERMISSIONS[p]}</span>
              </li>
            ))}
          </ul>
        ) : (
          <span className="lib-install-text lib-dim">Only shows its own windows and settings.</span>
        )}
      </div>
      <Callout tone="warning" title="Plugins have cmd's full access to this Mac">
        A plugin can do anything cmd can, whatever it says above. Install only plugins you trust.
      </Callout>
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}

/** "A, B and C". */
function list(items: string[]): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
