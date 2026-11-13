// Builds dist/main.js (the core half) and dist/view.js (the view half) with esbuild.
// `node build.mjs` once, `node build.mjs --watch` while you work (with `cmd plugin link .`).
//
// The bundle format lives here alone, so a change in how cmd loads plugins is a change to
// this file: cmd provides @cmd/api, its entries, React and react-dom at run time, so they
// are left out of the bundles (external), and both halves are ES modules.
import * as esbuild from "esbuild";

const external = ["@cmd/api", "@cmd/api/*", "react", "react/jsx-runtime", "react-dom", "react-dom/*"];
const common = { bundle: true, format: "esm", target: "es2023", external, sourcemap: "inline", logLevel: "info" };
const builds = [
  { ...common, entryPoints: ["src/main.ts"], outfile: "dist/main.js", platform: "node" },
  { ...common, entryPoints: ["src/view.tsx"], outfile: "dist/view.js", platform: "browser", jsx: "automatic" },
];

if (process.argv.includes("--watch")) for (const b of builds) await (await esbuild.context(b)).watch();
else await Promise.all(builds.map((b) => esbuild.build(b)));
