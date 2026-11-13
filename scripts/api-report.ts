// `pnpm api-report`: writes packages/api/api-report.md, the checked-in surface of the plugin
// API (@cmd/api), from packages/api/src. It refuses (exit 1) while API_VERSION in
// packages/api/src/version.ts isn't bumped far enough for what changed since the report
// (an addition: a minor; anything else: a major) or a `@since` is missing or wrong.
// `--check`: writes nothing, exit 1 when the report isn't the surface. The rules: report.ts.

import fs from "node:fs";
import path from "node:path";
import { analyse, explain, pathsOf } from "./api-report/report.ts";

const root = path.join(import.meta.dirname, "..");
const check = process.argv.includes("--check");
const a = analyse(root);
const { report } = pathsOf(root);

if (check) {
  if (a.text === a.reportedText && !a.since.length) {
    console.log(`api-report.md is up to date (API_VERSION ${a.version}).`);
    process.exit(0);
  }
  console.error(explain(a));
  process.exit(1);
}

if (a.bump || a.since.length) {
  console.error(explain(a));
  console.error("\napi-report.md not written.");
  process.exit(1);
}
if (a.text === a.reportedText) {
  console.log(`api-report.md is up to date (API_VERSION ${a.version}).`);
  process.exit(0);
}
fs.writeFileSync(report, a.text);
const counts = { minor: 0, major: 0, none: 0 };
for (const c of a.diff.changes) counts[c.level]++;
console.log(
  a.reported
    ? `api-report.md written at API_VERSION ${a.version}: ${counts.minor} additions, ${counts.major} breaking changes${counts.none ? `, ${counts.none} without effect` : ""}.`
    : `api-report.md written at API_VERSION ${a.version} (the first one).`,
);
