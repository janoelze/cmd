// The Library: widgets (the Workbench core's, or stand-ins with plugins' widgets among them) and
// plugins, installed and from the community index, over stand-ins for the core's plugins.* methods
// (library/fixtures.ts) in each state: nothing yet, a loaded index, installing, a plugin that
// failed, updates, offline, plugins turned off.
import { WidgetLibrary } from "./WidgetLibrary.tsx";
import { blocked, entries, fakeApi, offline, plugins, registry, widgets } from "./library/fixtures.ts";

const noop = () => {};

/** The Workbench core's widgets (the built-in ones; Magic widgets you made live in the app's own instance) and its plugins (none while the store is a stub). */
export const Default = () => <WidgetLibrary onClose={noop} />;
/** Widgets plugins add sit between yours and the built-in ones, labelled with their plugin; one draws its own image. */
export const PluginWidgets = () => <WidgetLibrary onClose={noop} widgets={widgets} pluginsApi={fakeApi({ installed: [plugins.pomodoro], registry: registry() })} />;
/** Nothing installed and an empty community index: what goes here and how to make one. */
export const EmptyRegistry = () => <WidgetLibrary onClose={noop} area="plugins" pluginsApi={fakeApi({ registry: registry({ entries: [], blocked: [] }) })} />;
/** The community index read: plugins to install, one installed, one for a newer cmd, one blocked. */
export const Registry = () => <WidgetLibrary onClose={noop} area="plugins" pluginsApi={fakeApi({ installed: [plugins.notes, { ...plugins.off }], registry: registry() })} />;
/** Install pressed: the confirmation says what the plugin does and what plugins can do; Install spins until it's done. */
export const Installing = () => <WidgetLibrary onClose={noop} area="plugins" initialInstall={{ id: "mira.linear", press: true }} pluginsApi={fakeApi({ registry: registry(), installMs: Infinity })} />;
/** The install failed: the store's words in the confirmation, and Try Again. */
export const InstallFailed = () => <WidgetLibrary onClose={noop} area="plugins" initialInstall={{ id: "jan.pomodoro", press: true }} pluginsApi={fakeApi({ registry: registry(), installMs: 10, installError: "The download of Pomodoro doesn't match the community index, so it wasn't installed." })} />;
/** Plugins that don't run: one threw while loading, one needs an older API, one is blocked; a linked one beside them. */
export const FailedPlugin = () => <WidgetLibrary onClose={noop} area="plugins" pluginsApi={fakeApi({ installed: [plugins.broken, plugins.old, plugins.blocked, plugins.linked], registry: registry() })} />;
/** The index has a newer Pomodoro: Update on its row, a count on the Plugins tab. */
export const UpdateAvailable = () => <WidgetLibrary onClose={noop} area="plugins" pluginsApi={fakeApi({ installed: [{ ...plugins.pomodoro, update: { version: "1.2.0", permissions: ["network"] } }, plugins.notes], registry: registry() })} />;
/** Offline: the index as it was last read, and a way to try again. */
export const Offline = () => <WidgetLibrary onClose={noop} area="plugins" pluginsApi={fakeApi({ installed: [plugins.pomodoro], registry: offline() })} />;
/** Offline and never read: nothing to show but why. */
export const NeverRead = () => <WidgetLibrary onClose={noop} area="plugins" pluginsApi={fakeApi({ registry: registry({ entries: [], blocked: [], fetchedAt: null, error: "Couldn't reach raw.githubusercontent.com. Check your connection and try again." }) })} />;
/** Plugins turned off (Settings → Plugins, or CMD_NO_PLUGINS): installed ones stay listed, none runs. */
export const PluginsOff = () => <WidgetLibrary onClose={noop} area="plugins" pluginsApi={fakeApi({ enabled: false, installed: [{ ...plugins.pomodoro, state: "disabled" }], registry: registry() })} />;
/** A search over the index: titles, authors, descriptions and what plugins add. */
export const Search = () => <WidgetLibrary onClose={noop} area="plugins" initialQuery="agents" pluginsApi={fakeApi({ installed: [plugins.pomodoro], registry: registry({ entries, blocked }) })} />;
