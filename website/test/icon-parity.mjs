// The website's PHP generated_icon() must draw exactly what generatedIcon() draws in the app
// (packages/protocol/src/plugin-check.ts), and its permission wording must be the app's.
// Runs both for a spread of ids and diffs the output; exits 1 on any difference.
//
//   node website/test/icon-parity.mjs      (Node 24 strips the types; needs php)

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";

const here = import.meta.dirname;
const { generatedIcon } = await import(path.join(here, "../../packages/protocol/src/plugin-check.ts"));
const { PLUGIN_PERMISSIONS } = await import(path.join(here, "../../packages/protocol/src/plugins.ts"));

const ids = [
  "jan.pomodoro", "acme.timer", "a.b", "x.y", "cmd.hello", "my-org.my-plugin", "foo.bar-baz", "zed.zzz", "0.0", "9a.9b",
  "jan.weather", "jan.git-graph", "studio.metronome", "ci.status", "deploy-bot.watch", "very-long-publisher-name.very-long-plugin-name-here",
  "ünï.cödé", "日本.プラグイン", "emoji.😀", "terminal", "agents", "nowplaying", "",
];
const php = JSON.parse(execFileSync("php", [path.join(here, "icon-parity.php"), ...ids], { encoding: "utf8" }));

let bad = 0;
ids.forEach((id, i) => {
  if (generatedIcon(id) !== php.icons[i]) { bad++; console.error(`differs for ${JSON.stringify(id)}\n  ts:  ${generatedIcon(id)}\n  php: ${php.icons[i]}`); }
});
assert.deepEqual(php.permissions, { ...PLUGIN_PERMISSIONS }, "permission vocabulary differs from PLUGIN_PERMISSIONS");
if (bad) process.exit(1);
console.log(`icon parity: ${ids.length} ids identical, permissions identical`);
