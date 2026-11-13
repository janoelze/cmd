// `pnpm api-report`: writes packages/api/api-report.md, the checked-in surface of the plugin
// API (@cmd/api), from packages/api/src. It refuses (exit 1) while API_VERSION in
// packages/api/src/version.ts isn't bumped far enough for what changed since the report
// (only lines added: higher; a line removed or changed: a new major) or a `@since` is missing or wrong.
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
const added = a.diff.changes.filter((c) => c.level === "added").length;
console.log(
  a.reported
    ? `api-report.md written at API_VERSION ${a.version}: ${added} lines added, ${a.diff.changes.length - added} removed or changed.`
    : `api-report.md written at API_VERSION ${a.version} (the first one).`,
);
