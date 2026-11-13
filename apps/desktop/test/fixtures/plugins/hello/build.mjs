// Builds the view half the way a plugin author does (docs/61-plugins.md): one ES module, the
// modules cmd provides left as bare imports, JSX through React's automatic runtime. A plugin
// imports esbuild itself; this fixture borrows the workspace's (apps/relay's), and
// test/plugins.test.ts checks dist/ is what this config makes. `node build.mjs`.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

/** The config, as a plugin uses it (paths from the plugin's folder). */
export const config = {
  entryPoints: ["src/view.tsx"],
  outfile: "dist/view.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "chrome140",
  jsx: "automatic",
  external: ["@cmd/api", "@cmd/api/*", "react", "react/jsx-runtime", "react-dom", "react-dom/client"],
  define: { "process.env.NODE_ENV": '"production"' },
  legalComments: "none",
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const { build } = createRequire(new URL("../../../../../relay/package.json", import.meta.url))("esbuild");
  await build({ ...config, absWorkingDir: fileURLToPath(new URL(".", import.meta.url)) });
}
