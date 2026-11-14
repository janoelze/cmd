# Changelog

The plugin API's versions (`API_VERSION`), not cmd's. Within a major it only grows: a plugin made for `^1.0.0` keeps working with every later 1.x. A plugin's `engines.cmd` names the API versions it works with.

## 1.0.0

The first plugin API.

- `@cmd/api`: the core half. `definePlugin`, and `PluginContext` with workspaces, windows (window types from `contributes.windows`), agents, terminals, commands, settings, storage, secrets, notifications, app events, `rpc` between the halves and a log.
- `@cmd/api/view`: the view half. `defineView`, and `ViewContext` with window views (`mount(container, win)`), commands, settings, `rpc` and toasts.
- `@cmd/api/react`: `reactView` and hooks for the view half (`useWindow`, `useWindows`, `useWorkspace`, `useAgents`, `useTerminals`, `useSetting`, `useRpc`, `useRpcEvent`).
- `@cmd/api/ui`: cmd's own controls and window pieces for React views, and `IconName`, every icon's name.
- `@cmd/api/tokens`: the CSS custom properties a plugin's stylesheet may rely on (`TOKENS`, `token`).
