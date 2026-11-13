// Builds dist/main.js (the core half) and dist/view.js (the view half) with esbuild.
// `node build.mjs` once, `node build.mjs --watch` while you work (with `cmd plugin link .`).
//
// The bundle format lives here alone, so a change in how cmd loads plugins is a change to
// this file. Each half is one ES module (no code splitting, nothing imported relative to it
// at run time). cmd provides @cmd/api and its entries, React and react-dom at run time: they
// stay bare imports (external), so a plugin draws with the app's own React and kit. The view
// half's JSX goes through React's automatic runtime, in production mode.
// (cmd keeps this config and its test plugin's in step: packages/cli/test/plugins.test.ts.)

const external = ["@cmd/api", "@cmd/api/*", "react", "react/jsx-runtime", "react-dom", "react-dom/client"];

/** The core half: Node, inside cmd's background process. */
export const main = {
  entryPoints: ["src/main.ts"],
  outfile: "dist/main.js",
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node24",
  external,
  legalComments: "none",
};

/** The view half: a page of the app (Chromium). */
export const view = {
  entryPoints: ["src/view.tsx"],
  outfile: "dist/view.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "chrome140",
  jsx: "automatic",
  external,
  define: { "process.env.NODE_ENV": '"production"' },
  legalComments: "none",
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const esbuild = await import("esbuild");
  const builds = [main, view].map((b) => ({ ...b, logLevel: "info" }));
  if (process.argv.includes("--watch")) for (const b of builds) await (await esbuild.context(b)).watch();
  else await Promise.all(builds.map((b) => esbuild.build(b)));
}
