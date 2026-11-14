// Writes the plugin API's npm package, @endtime-instruments/cmd-api, into a folder ready for
// `npm publish` (by a person: DEVELOPMENT.md, "The plugin API"). Authors install it under the
// import name, `"@cmd/api": "npm:@endtime-instruments/cmd-api@^1.0.0"`, for the types: plugin
// bundles keep @cmd/api and its entries as bare imports that cmd provides at run time.
//
//   node scripts/api-pack.mjs [--out DIR]   (pnpm api:pack; default packages/api/publish, gitignored)
//
// The folder holds: the declarations of every entry, self-contained (they may import only react
// and each other: the script fails on anything else, such as @cmd/ui or @cmd/protocol); a small
// .js for the entries whose values are all pure and host-independent (index, view, tokens), so a
// plugin's own tests or Node can load its modules; package.json, README.md (the authoring guide,
// links made absolute), LICENSE (MIT, this package only) and CHANGELOG.md (packages/api's, which
// must have a section for API_VERSION). packages/api/test/publish.test.ts installs and uses it.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const root = path.join(import.meta.dirname, "..");
const api = path.join(root, "packages/api");
export const NAME = "@endtime-instruments/cmd-api";
const REPO = "https://github.com/janoelze/cmd";

/** The entries, as package subpaths; `js`: it ships a runtime module (every value it exports is pure). */
export const ENTRIES = [
  { entry: "index", subpath: ".", js: true },
  { entry: "view", subpath: "./view", js: true },
  { entry: "react", subpath: "./react", js: false },
  { entry: "ui", subpath: "./ui", js: false },
  { entry: "tokens", subpath: "./tokens", js: true },
];

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};

/** Every module specifier in a declaration file: imports, re-exports, import types, references. */
function specifiers(text) {
  const out = [];
  for (const re of [/\bfrom\s+"([^"]+)"/g, /\bimport\s+"([^"]+)"/g, /\bimport\(\s*"([^"]+)"\s*\)/g, /\/\/\/\s*<reference\s+(?:types|path)="([^"]+)"/g]) for (const m of text.matchAll(re)) out.push(m[1]);
  return out;
}

/** The declarations, emitted by tsc, of the files the entries reach; relative specifiers rewritten to .js. */
function declarations() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-api-pack-"));
  try {
    const tsc = path.join(path.dirname(createRequire(path.join(root, "package.json")).resolve("typescript/package.json")), "bin/tsc");
    execFileSync(process.execPath, [tsc, "-p", path.join(api, "tsconfig.json"), "--noEmit", "false", "--declaration", "--emitDeclarationOnly", "--outDir", tmp], { stdio: "inherit" });
    const files = new Map();
    const problems = [];
    const visit = (name) => {
      if (files.has(name)) return;
      const file = path.join(tmp, `${name}.d.ts`);
      if (!fs.existsSync(file)) throw new Error(`${name}.d.ts wasn't emitted`);
      const text = fs.readFileSync(file, "utf8");
      files.set(name, text);
      for (const s of specifiers(text)) {
        if (s === "react") continue;
        const rel = /^\.\/([\w.-]+)\.ts$/.exec(s);
        if (rel) visit(rel[1]);
        else problems.push(`${name}.d.ts imports "${s}": the package may name only react and its own files`);
      }
    };
    for (const e of ENTRIES) visit(e.entry);
    if (problems.length) throw new Error(problems.join("\n"));
    return new Map([...files].map(([name, text]) => [`${name}.d.ts`, text.replace(/((?:from|import)\s*\(?\s*")(\.\/[\w.-]+)\.ts(")/g, "$1$2.js$3")]));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** One self-contained ES module per entry that ships one (its own code and version.ts, nothing imported). */
async function modules() {
  const esbuild = createRequire(path.join(root, "apps/relay/package.json"))("esbuild");
  const out = new Map();
  for (const e of ENTRIES.filter((x) => x.js)) {
    const r = await esbuild.build({ entryPoints: [path.join(api, "src", `${e.entry}.ts`)], bundle: true, write: false, format: "esm", platform: "neutral", target: "es2022", legalComments: "none", logLevel: "silent" });
    const text = r.outputFiles[0].text.replace(/^\/\/ packages\/api\/src\/.*\n/gm, "");
    if (/^\s*import\b|\bimport\(|\brequire\(/m.test(text)) throw new Error(`${e.entry}.js imports something: it must stand alone`);
    out.set(`${e.entry}.js`, `// ${NAME}: ${e.entry === "index" ? "@cmd/api" : `@cmd/api/${e.entry}`}. cmd provides this module to plugins at run time; this copy is for tools and tests.\n${text}`);
  }
  return out;
}

/** The authoring guide, with links into the repository made absolute (npm shows it outside the repo). */
function readme() {
  const text = fs.readFileSync(path.join(api, "README.md"), "utf8");
  return text.replace(/\]\((?!https?:|#|mailto:)([^)\s]+)\)/g, (_all, link) => {
    const [file, hash] = link.split("#");
    const abs = path.relative(root, path.resolve(api, file));
    return `](${REPO}/blob/master/${abs}${hash ? `#${hash}` : ""})`;
  });
}

const LICENSE = `MIT License

Copyright (c) 2026 Jan Oelze

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

/** Writes the package into `out` (emptied first); returns its package.json. */
export async function pack(out) {
  const { API_VERSION } = await import(pathToFileURL(path.join(api, "src/version.ts")).href);
  const changelog = fs.readFileSync(path.join(api, "CHANGELOG.md"), "utf8");
  if (!new RegExp(`^## ${API_VERSION.replace(/\./g, "\\.")}\\b`, "m").test(changelog)) throw new Error(`packages/api/CHANGELOG.md has no "## ${API_VERSION}" section`);
  const dts = declarations();
  const js = await modules();
  const exports = Object.fromEntries(ENTRIES.map((e) => [e.subpath, e.js ? { types: `./${e.entry}.d.ts`, default: `./${e.entry}.js` } : { types: `./${e.entry}.d.ts` }]));
  const pkg = {
    name: NAME,
    version: API_VERSION,
    description: "Types for cmd's plugin API. Install it as @cmd/api: cmd provides the modules at run time.",
    license: "MIT",
    author: "Jan Oelze",
    homepage: `${REPO}/blob/master/packages/api/README.md`,
    repository: { type: "git", url: `git+${REPO}.git`, directory: "packages/api" },
    bugs: `${REPO}/issues`,
    keywords: ["cmd", "plugin", "plugin-api", "types", "terminal", "macos"],
    type: "module",
    sideEffects: false,
    types: "./index.d.ts",
    exports: { ...exports, "./package.json": "./package.json" },
    files: [...[...dts.keys(), ...js.keys()].sort(), "CHANGELOG.md"],
    peerDependencies: { "@types/react": "^19.0.0" },
    peerDependenciesMeta: { "@types/react": { optional: true } },
    publishConfig: { access: "public" },
  };
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const write = (name, text) => fs.writeFileSync(path.join(out, name), text);
  for (const [name, text] of [...dts, ...js]) write(name, text);
  write("package.json", JSON.stringify(pkg, null, 2) + "\n");
  write("README.md", readme());
  write("LICENSE", LICENSE);
  write("CHANGELOG.md", changelog);
  return pkg;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = path.resolve(arg("--out") ?? path.join(api, "publish"));
  const pkg = await pack(out);
  const files = fs.readdirSync(out).sort();
  console.log(`${pkg.name} ${pkg.version}: ${out} (${files.length} files)`);
  console.log(`To publish it (a person, after looking it over): npm publish ${out}`);
}
