// Builds the test plugin the way a plugin author does: the configs are those of the template
// `cmd plugin new` writes (packages/cli/templates/plugin/build.mjs; packages/cli/test/plugins.test.ts
// keeps the two equal), each half one ES module with the modules cmd provides left as bare
// imports. A plugin imports esbuild itself; this fixture borrows the workspace's (apps/relay's),
// and test/plugins.test.ts checks dist/ is what these configs make. `node build.mjs`.
import fs from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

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
  const { build } = createRequire(new URL("../../../../../relay/package.json", import.meta.url))("esbuild");
  const dir = fileURLToPath(new URL(".", import.meta.url));
  await Promise.all([main, view].map((c) => build({ ...c, absWorkingDir: dir })));
  fs.copyFileSync(new URL("src/view.css", import.meta.url), new URL("dist/view.css", import.meta.url));
}
