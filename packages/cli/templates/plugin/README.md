# {{title}}

A plugin for [cmd](https://github.com/janoelze/cmd): a widget that says hello, the Say Hello command and a Greeting setting.

## Develop

```sh
npm install
npm run watch          # builds dist/ and keeps it current
cmd plugin link .      # cmd loads it from this folder and reloads it as dist/ changes
```

Open the Library (⇧⌘L) to add its widget; Say Hello is in the command palette; Greeting is in Settings → Plugins.

- `package.json`'s `cmd` block says what the plugin adds (windows, commands, settings; a theme is its own .json, not a plugin: `cmd theme validate`) and what it does (`permissions`, shown before anyone installs it). `cmd plugin validate` checks it.
- `src/main.ts` runs in cmd's background process; `src/view.tsx` draws in the app. Both get the plugin API as `cmd`. `build.mjs` is the bundle format: one ES module per half, with cmd's own modules left out.
- `@cmd/api` is a devDependency for its types only: npm's `@endtime-instruments/cmd-api`, installed under the name `@cmd/api`; cmd provides the modules at run time.
- `tsconfig.json` takes those types from `node_modules` once installed, else from the cmd that made this folder, so it type-checks before `npm install` too.
- `engines.cmd` is the plugin API versions it works with, not cmd's version.
- `files` lists what `cmd plugin pack` ships: add your icon files if you have any.
- The full guide is in cmd's repository: `packages/api/README.md`.

## Release

```sh
npm run build
cmd plugin pack        # writes the .tgz and prints its sha256 and an entry for the community index
```

Attach the `.tgz` to a release of this repository, then add the printed entry to the community index by pull request (its README says how).
