# Built-in plugins

Plugins that ship with cmd: one folder per plugin (`plugins/<name>/package.json` with its
`cmd` block), loaded by the core's plugin host as `source: "builtin"` from `<code root>/plugins`
(packages/core/src/plugins/discover.ts). They are built like any plugin (`cmd plugin new` makes
one) and may import only `@cmd/api*` and React. A built-in plugin can be turned off but not
uninstalled, and it keeps running in safe mode.

Packaging copies this folder into the app (`scripts/stage-runtime.mjs` → `Resources/runtime/plugins`).
After adding one, run `node scripts/plugins-catalog.mjs` (registry/builtin.json lists what ships).

None yet.
