// The plugin API's ratchet: packages/api/api-report.md is the checked-in surface of @cmd/api
// (extract.ts), and this compares the surface in packages/api/src with it, line by line (each
// line keyed by its entry and its path of names). The one rule: the report must be the code's
// surface. When it changes, API_VERSION must be higher than the report's; when any line was
// removed or changed (not only added), a new major. `pnpm api-report` (scripts/api-report.ts)
// rewrites the report only then; packages/api/test/api-report.test.ts fails while they differ.
// Every export and member says when it came (`@since`).
//
// The report's format is read back here, so it stays stable: per entry a block of lines,
// two spaces of indent per level, `<kind> <name><sig>` for an export and `<name>[?]<sig>`
// for a member, then `  // since x.y.z`.

import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { cmp, extract, type EntrySurface, type Item } from "./extract.ts";

export interface Surface {
  version: string;
  entries: EntrySurface[];
}

// ── the report ──────────────────────────────────────────

const INTRO = `# @cmd/api: the public surface

<!-- Written by \`pnpm api-report\` from packages/api/src; checked by packages/api/test/api-report.test.ts. Don't edit by hand. -->

Everything a plugin can import, per entry: each export with its kind and signature, each member (sorted by name), and when it came (\`@since\`). \`{…}\`: an inline object type, its members below it; \`(name)\` is a parameter's, \`(return)\` the return value's.

Within a major version the API only grows: a report that only gains lines needs a higher API_VERSION (packages/api/src/version.ts), one that loses or changes a line a new major. See DEVELOPMENT.md, "The plugin API".
`;

const line = (it: Item, depth: number) => `${"  ".repeat(depth)}${it.prefix}${it.key}${it.optional ? "?" : ""}${it.sig}${it.since !== null ? `  // since ${it.since}` : ""}`;

export function format(s: Surface): string {
  const out = [INTRO, `API_VERSION ${s.version}`, ""];
  for (const e of s.entries) {
    out.push(`## ${e.entry}`, "", "```ts");
    const put = (items: Item[], depth: number) => {
      for (const it of items) {
        out.push(line(it, depth));
        put(it.children, depth + 1);
      }
    };
    put(e.items, 0);
    out.push("```", "");
  }
  return out.join("\n");
}

const EXPORT = /^(interface |type |function |const |component |re-export )([A-Za-z_$][\w$]*)(.*)$/;
const MEMBER = /^(readonly )?("(?:[^"\\]|\\.)*"|\[[^\]]*\]|\([^)]*\)|[A-Za-z_$][\w$]*)(\?)?(.*)$/;

/** Reads a report back (what `format` wrote). */
export function parse(text: string): Surface {
  const version = /^API_VERSION (\S+)$/m.exec(text)?.[1];
  if (!version) throw new Error("api-report.md: no `API_VERSION x.y.z` line");
  const entries: EntrySurface[] = [];
  let cur: EntrySurface | null = null;
  let inBlock = false;
  let stack: Item[][] = [];
  for (const raw of text.split("\n")) {
    if (!inBlock && raw.startsWith("## ")) {
      cur = { entry: raw.slice(3).trim(), items: [] };
      entries.push(cur);
      continue;
    }
    if (cur && raw.startsWith("```")) {
      inBlock = !inBlock;
      stack = [cur.items];
      continue;
    }
    if (!inBlock || !cur || !raw.trim()) continue;
    const depth = (raw.length - raw.trimStart().length) / 2;
    let body = raw.trimStart();
    let meta = "";
    const m = body.lastIndexOf("  // ");
    if (m >= 0) [body, meta] = [body.slice(0, m), body.slice(m + 5)];
    const since = /since (\S+)/.exec(meta)?.[1] ?? null;
    let it: Item;
    if (depth === 0) {
      const x = EXPORT.exec(body);
      if (!x) throw new Error(`api-report.md: can't read "${raw}"`);
      it = { prefix: x[1]!, key: x[2]!, optional: false, sig: x[3]!, since, children: [] };
    } else {
      const x = MEMBER.exec(body);
      if (!x) throw new Error(`api-report.md: can't read "${raw}"`);
      it = { prefix: x[1] ?? "", key: x[2]!, optional: !!x[3], sig: x[4]!, since, children: [] };
    }
    const into = stack[depth];
    if (!into) throw new Error(`api-report.md: "${raw}" is indented past its parent`);
    into.push(it);
    stack = [...stack.slice(0, depth + 1), it.children];
  }
  return { version, entries };
}

// ── rows: the tree flattened ────────────────────────────

export interface Row {
  entry: string;
  path: string[];
  item: Item;
  /** Its `@since`, else its parent's. */
  since: string | null;
  /** Its line in the report, without the indent. */
  text: string;
}

const SEP = "\u0000";
export const keyOf = (r: { entry: string; path: string[] }) => [r.entry, ...r.path].join(SEP);
export const where = (r: { entry: string; path: string[] }) => `${r.entry}: ${r.path.join(".")}`;
const isSegment = (key: string) => key.startsWith("(") && key !== "(call)" && key !== "(new)";

export function rows(s: Surface): Map<string, Row> {
  const out = new Map<string, Row>();
  for (const e of s.entries) {
    const put = (items: Item[], path: string[], since: string | null) => {
      for (const it of items) {
        const row: Row = { entry: e.entry, path: [...path, it.key], item: it, since: it.since ?? since, text: line(it, 0) };
        out.set(keyOf(row), row);
        put(it.children, row.path, row.since);
      }
    };
    put(e.items, [], null);
  }
  return out;
}

// ── what changed ────────────────────────────────────────

/** "added": the report only gains lines; "changed": a line was removed or changed. */
export type Level = "none" | "added" | "changed";
export interface Change {
  level: "added" | "changed";
  where: string;
  what: string;
}

/** Each line the report gains, loses or changes from `old` to `now`, and whether any was lost or changed. */
export function compare(old: Surface, now: Surface): { level: Level; changes: Change[] } {
  const a = rows(old);
  const b = rows(now);
  const changes: Change[] = [];
  for (const [k, o] of a) {
    const n = b.get(k);
    if (!n) changes.push({ level: "changed", where: where(o), what: `removed: \`${o.text}\`` });
    else if (n.text !== o.text) changes.push({ level: "changed", where: where(o), what: `\`${o.text}\` → \`${n.text}\`` });
  }
  for (const [k, n] of b) if (!a.has(k)) changes.push({ level: "added", where: where(n), what: `added: \`${n.text}\`` });
  changes.sort((x, y) => cmp(x.level, y.level) || cmp(x.where, y.where));
  const level: Level = changes.some((c) => c.level === "changed") ? "changed" : changes.length ? "added" : "none";
  return { level, changes };
}

// ── versions ────────────────────────────────────────────

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const parts = (v: string) => (SEMVER.exec(v) ?? [0, NaN, NaN, NaN]).slice(1).map(Number) as [number, number, number];
export const compareVersions = (a: string, b: string) => {
  const [x, y] = [parts(a), parts(b)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};
/** Whether API_VERSION `now` may follow the report's `reported` after changes at `level`. */
export function allowed(level: Level, reported: string, now: string): boolean {
  if (level === "none") return compareVersions(now, reported) >= 0;
  if (level === "added") return compareVersions(now, reported) > 0;
  return parts(now)[0] > parts(reported)[0];
}

/**
 * What's wrong with the `@since` tags of `now`: every export (but a re-export) and every member
 * of one needs one (deeper members inherit their parent's), each a version no newer than
 * API_VERSION; what is new since `old` carries API_VERSION itself, and what isn't keeps its version.
 */
export function sinceProblems(now: Surface, old: Surface | null, exempt: string[] = []): string[] {
  const out: string[] = [];
  const before = old ? rows(old) : null;
  for (const [k, r] of rows(now)) {
    if (exempt.includes(r.entry) || r.item.prefix === "re-export ") continue;
    const at = where(r);
    const s = r.item.since;
    const needed = r.path.length === 1 || (r.path.length === 2 && !isSegment(r.item.key));
    if (s === null && needed) {
      out.push(`${at}: no @since (add \`@since ${now.version}\` to its JSDoc)`);
      continue;
    }
    if (s !== null && !SEMVER.test(s)) out.push(`${at}: "@since ${s}" isn't a version (x.y.z)`);
    else if (r.since && compareVersions(r.since, now.version) > 0) out.push(`${at}: @since ${r.since} is newer than API_VERSION ${now.version}`);
    if (!before || !r.since) continue;
    const o = before.get(k);
    if (!o) {
      const parentNew = r.path.length > 1 && !before.has(keyOf({ entry: r.entry, path: r.path.slice(0, -1) }));
      // (One whose parent is new too and that inherits its version is the parent's problem.)
      if (r.since !== now.version && (s !== null || !parentNew)) out.push(`${at} is new: give it \`@since ${now.version}\``);
    } else if (o.since && o.since !== r.since) out.push(`${at}: @since changed from ${o.since} to ${r.since} (a member keeps the version it came in)`);
  }
  return out;
}

// ── @cmd/api ────────────────────────────────────────────

/** Entries whose members need no @since (the tokens: their names are the surface). */
export const NO_SINCE = ["@cmd/api/tokens"];

export interface Paths {
  root: string;
  pkg: string;
  report: string;
  version: string;
}
export const pathsOf = (root: string): Paths => {
  const pkg = path.join(root, "packages/api");
  return { root, pkg, report: path.join(pkg, "api-report.md"), version: path.join(pkg, "src/version.ts") };
};

/** API_VERSION as version.ts says it. */
export function readVersion(file: string): string {
  const v = /export const API_VERSION = "([^"]+)"/.exec(fs.readFileSync(file, "utf8"))?.[1];
  if (!v || !SEMVER.test(v)) throw new Error(`${file}: no API_VERSION = "x.y.z"`);
  return v;
}

/** The surface of packages/api/src now: every entry of its package.json `exports`. */
export function currentSurface(p: Paths): Surface {
  const json = JSON.parse(fs.readFileSync(path.join(p.pkg, "package.json"), "utf8")) as { name: string; exports: Record<string, string> };
  const entries = Object.entries(json.exports).map(([sub, file]) => ({ entry: sub === "." ? json.name : `${json.name}/${sub.replace(/^\.\//, "")}`, file: path.join(p.pkg, file) }));
  const config = ts.getParsedCommandLineOfConfigFile(path.join(p.pkg, "tsconfig.json"), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (d) => { throw new Error(ts.flattenDiagnosticMessageText(d.messageText, "\n")); } });
  if (!config) throw new Error("packages/api/tsconfig.json: can't read it");
  const program = ts.createProgram(entries.map((e) => e.file), config.options);
  return { version: readVersion(p.version), entries: extract(program, entries) };
}

export interface Analysis {
  /** API_VERSION in version.ts. */
  version: string;
  /** The checked-in report, read back; null when there is none yet. */
  reported: Surface | null;
  reportedText: string | null;
  surface: Surface;
  /** The report the surface makes. */
  text: string;
  diff: { level: Level; changes: Change[] };
  /** What's wrong with the @since tags. */
  since: string[];
  /** Why API_VERSION isn't far enough for the changes; null when it is. */
  bump: string | null;
}

export function analyse(root: string): Analysis {
  const p = pathsOf(root);
  const surface = currentSurface(p);
  const reportedText = fs.existsSync(p.report) ? fs.readFileSync(p.report, "utf8") : null;
  const reported = reportedText === null ? null : parse(reportedText);
  const diff = reported ? compare(reported, surface) : { level: "none" as Level, changes: [] };
  let bump: string | null = null;
  if (reported && !allowed(diff.level, reported.version, surface.version)) {
    const [M, m] = parts(reported.version);
    bump =
      diff.level === "changed"
        ? `That breaks plugins: within a major, @cmd/api only grows. Keep what you removed or changed (add the new beside it and deprecate the old), or, to break plugins on purpose, set API_VERSION in packages/api/src/version.ts to ${M + 1}.0.0 (a new major) and run \`pnpm api-report\`.`
        : diff.level === "added"
          ? `These are additions: set API_VERSION in packages/api/src/version.ts higher than ${reported.version} (${M}.${m + 1}.0), give what you added \`@since\` that version, and run \`pnpm api-report\`.`
          : `API_VERSION ${surface.version} is older than the report's ${reported.version}: versions only go up.`;
  }
  return { version: surface.version, reported, reportedText, surface, text: format(surface), diff, since: sinceProblems(surface, reported, NO_SINCE), bump };
}

/** Says what differs and what to do, for the test and the script. */
export function explain(a: Analysis): string {
  if (!a.reported) return "packages/api/api-report.md is missing: run `pnpm api-report` to write it.";
  if (a.text === a.reportedText) return "packages/api/api-report.md is up to date.";
  const lines = [`The plugin API (packages/api/src) differs from packages/api/api-report.md (API_VERSION ${a.reported.version}):`];
  for (const c of a.diff.changes) lines.push(`  ${c.where}: ${c.what}`);
  if (!a.diff.changes.length) lines.push("  (only the report's wording)");
  lines.push("");
  if (a.bump) lines.push(a.bump);
  else lines.push(`API_VERSION is ${a.version}, enough for these: run \`pnpm api-report\` to write the report.`);
  if (a.since.length) lines.push("", "@since:", ...a.since.map((s) => `  ${s}`));
  return lines.join("\n");
}
