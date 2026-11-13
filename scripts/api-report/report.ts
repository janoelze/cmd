// The plugin API's ratchet: packages/api/api-report.md is the checked-in surface of @cmd/api
// (extract.ts), and this compares the surface in packages/api/src with it. Every difference
// is classified: an addition (a new export, a new optional member, a new required member of
// a type only cmd makes, a wider union where plugins only pass values in) needs a minor bump
// of API_VERSION; anything else (removed, changed, renamed, a required member a plugin must
// now provide, or what this can't prove additive) needs a major. `pnpm api-report`
// (scripts/api-report.ts) rewrites the report only when API_VERSION is bumped far enough;
// packages/api/test/api-report.test.ts fails while the report and the surface differ.
//
// The report's format is read back here, so it stays stable: per entry a block of lines,
// two spaces of indent per level, `<kind> <name><sig>` for an export and `<name>[?]<sig>`
// for a member, then `  // <polarity>, since x.y.z` (exports) or `  // since x.y.z`.

import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { cmp, extract, type EntrySurface, type Item, type Pol } from "./extract.ts";

export interface Surface {
  version: string;
  entries: EntrySurface[];
}

// ── the report ──────────────────────────────────────────

const INTRO = `# @cmd/api: the public surface

<!-- Written by \`pnpm api-report\` from packages/api/src; checked by packages/api/test/api-report.test.ts. Don't edit by hand. -->

Everything a plugin can import, per entry: each export with its kind and signature, each member (sorted by name), and when it came (\`@since\`). An export's polarity says who makes its values: \`out\` cmd (adding a member is an addition), \`in\` the plugin (adding a required member breaks plugins), \`in/out\` both. \`{…}\`: an inline object type, its members below it; \`(name)\` is a parameter's, \`(return)\` the return value's.

Within a major version the API only grows: an addition needs a minor bump of API_VERSION (packages/api/src/version.ts), anything else a major. See DEVELOPMENT.md, "The plugin API".
`;

const line = (it: Item, depth: number) => {
  const meta = [it.pol, it.keyPol ? `names ${it.keyPol}` : null, it.since !== null ? `since ${it.since}` : null].filter(Boolean).join(", ");
  return `${"  ".repeat(depth)}${it.prefix}${it.key}${it.optional ? "?" : ""}${it.sig}${meta ? `  // ${meta}` : ""}`;
};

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
    const pol = /^(in\/out|in|out)\b/.exec(meta)?.[1] as Pol | undefined;
    const since = /since (\S+)/.exec(meta)?.[1] ?? null;
    const keyPol = /names (in\/out|in|out)\b/.exec(meta)?.[1] as Pol | undefined;
    let it: Item;
    if (depth === 0) {
      const x = EXPORT.exec(body);
      if (!x) throw new Error(`api-report.md: can't read "${raw}"`);
      it = { prefix: x[1]!, key: x[2]!, optional: false, sig: x[3]!, since, children: [], ...(pol ? { pol } : {}), ...(keyPol ? { keyPol } : {}) };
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
  /** Who makes it: its export's polarity, flipped under each parameter (`(name)`). */
  pol: Pol;
  /** Its `@since`, else its parent's. */
  since: string | null;
  /** Who makes the object it is a member of, names included: "out" lets one more such member come in a minor. */
  added: Pol;
}

const FLIP: Record<Pol, Pol> = { in: "out", out: "in", "in/out": "in/out" };
const SEP = "\u0000";
export const keyOf = (r: { entry: string; path: string[] }) => [r.entry, ...r.path].join(SEP);
export const where = (r: { entry: string; path: string[] }) => `${r.entry}: ${r.path.join(".")}`;
const isSegment = (key: string) => key.startsWith("(") && key !== "(call)" && key !== "(new)";

export function rows(s: Surface): Map<string, Row> {
  const out = new Map<string, Row>();
  for (const e of s.entries) {
    // A member's own polarity is its export's, flipped under each parameter; whether one more
    // may be added to an export also depends on who makes its names (`keyPol`).
    const put = (items: Item[], path: string[], pol: Pol, names: Pol | null, since: string | null) => {
      for (const it of items) {
        const p = it.pol ?? (isSegment(it.key) && it.key !== "(return)" ? FLIP[pol] : pol);
        const row: Row = { entry: e.entry, path: [...path, it.key], item: it, pol: p, since: it.since ?? since, added: names ?? p };
        out.set(keyOf(row), row);
        put(it.children, row.path, p, it.keyPol ?? null, row.since);
      }
    };
    put(e.items, [], "in/out", null, null);
  }
  return out;
}

// ── the classifier ──────────────────────────────────────

/** "minor": an addition; "major": a removal or a change; "none": nothing a plugin sees changed (a reordered union). */
export type Level = "none" | "minor" | "major";
export interface Change {
  level: Level;
  where: string;
  what: string;
}
const RANK: Record<Level, number> = { none: 0, minor: 1, major: 2 };
const max = (a: Level, b: Level): Level => (RANK[a] >= RANK[b] ? a : b);

/** The type a row's signature is, when it is just a type (`: T`, a type alias's `= T`): what a union comparison can read. */
const plainType = (it: Item) => (it.sig.startsWith(": ") ? it.sig.slice(2) : it.prefix === "type " && it.sig.startsWith(" = ") ? it.sig.slice(3) : null);

/** The members of a printed union at its top level ("A | (B | C) | D" → A, (B | C), D). */
export function unionParts(t: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if ("([{<".includes(c)) depth++;
    else if (")]}".includes(c) || (c === ">" && t[i - 1] !== "=")) depth--;
    else if (c === "|" && depth === 0) {
      parts.push(t.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(t.slice(start).trim());
  return parts.filter(Boolean);
}

function compare(o: Row, n: Row): Change | null {
  const a = o.item;
  const b = n.item;
  const at = where(n);
  if (a.prefix !== b.prefix) return { level: "major", where: at, what: `changed from "${a.prefix.trim() || "member"}" to "${b.prefix.trim() || "member"}"` };
  let level: Level = "none";
  const what: string[] = [];
  if (a.optional !== b.optional) {
    // Optional where a plugin passes it in: it may now leave it out. Anything else: a change.
    const ok = !a.optional && b.optional && n.pol === "in";
    level = max(level, ok ? "minor" : "major");
    what.push(b.optional ? "made optional" : "made required");
  }
  if (a.sig !== b.sig) {
    const ta = plainType(a);
    const tb = plainType(b);
    const pa = ta === null ? null : unionParts(ta);
    const pb = tb === null ? null : unionParts(tb);
    const was = new Set(pa ?? []);
    const now = new Set(pb ?? []);
    if (pa && pb && pa.length === pb.length && pa.every((x) => now.has(x)) && was.size === now.size) what.push("reordered (same type)");
    else if (pa && pb && pa.every((x) => now.has(x)) && n.pol === "in") {
      level = max(level, "minor");
      what.push(`widened to also take ${pb.filter((x) => !was.has(x)).join(" | ")}`);
    } else {
      level = "major";
      what.push(`changed from \`${a.sig.replace(/^: /, "")}\` to \`${b.sig.replace(/^: /, "")}\``);
    }
  }
  return what.length ? { level, where: at, what: what.join("; ") } : null;
}

/** What changed from the `old` surface to `now`, each change with the bump it needs, and the bump all of them need. */
export function classify(old: Surface, now: Surface): { level: Level; changes: Change[] } {
  const a = rows(old);
  const b = rows(now);
  const changes: Change[] = [];
  const parent = (r: Row) => keyOf({ entry: r.entry, path: r.path.slice(0, -1) });
  for (const [k, o] of a) {
    if (b.has(k)) continue;
    if (o.path.length > 1 && !b.has(parent(o))) continue; // its parent went: one change
    changes.push({ level: "major", where: where(o), what: o.path.length === 1 ? "export removed" : "member removed" });
  }
  for (const [k, n] of b) {
    const o = a.get(k);
    if (o) {
      const c = compare(o, n);
      if (c) changes.push(c);
      continue;
    }
    if (n.path.length === 1) {
      changes.push({ level: "minor", where: where(n), what: "export added" });
      continue;
    }
    if (!a.has(parent(n))) continue; // part of something added
    if (n.item.optional) changes.push({ level: "minor", where: where(n), what: "optional member added" });
    else if (n.added === "out") changes.push({ level: "minor", where: where(n), what: "member added (cmd makes these)" });
    else changes.push({ level: "major", where: where(n), what: `required member added where plugins make the value (${n.added}): make it optional` });
  }
  changes.sort((x, y) => RANK[y.level] - RANK[x.level] || cmp(x.where, y.where));
  return { level: changes.reduce<Level>((l, c) => max(l, c.level), "none"), changes };
}

// ── versions ────────────────────────────────────────────

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const parts = (v: string) => (SEMVER.exec(v) ?? [0, NaN, NaN, NaN]).slice(1).map(Number) as [number, number, number];
export const compareVersions = (a: string, b: string) => {
  const [x, y] = [parts(a), parts(b)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};
/** The lowest API_VERSION a change at `level` allows after `reported`. */
export function required(level: Level, reported: string): string {
  const [M, m] = parts(reported);
  return level === "major" ? `${M + 1}.0.0` : level === "minor" ? `${M}.${m + 1}.0` : reported;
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

/** Types only cmd implements (a plugin is handed them): "out" wherever they appear, so they can grow. */
export const SEALED = ["PluginContext", "ViewContext", "WindowHandle"];
/** Types whose names cmd may add to in a minor; plugins ignore names they don't know (extract.ts `open`). */
export const OPEN = ["AppEvents"];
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
  return { version: readVersion(p.version), entries: extract(program, entries, { sealed: SEALED, open: OPEN }) };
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
  /** What's wrong with the @since tags, against API_VERSION or the version it has to be bumped to. */
  since: string[];
  /** Why API_VERSION isn't far enough for the changes; null when it is. */
  bump: string | null;
}

export function analyse(root: string): Analysis {
  const p = pathsOf(root);
  const surface = currentSurface(p);
  const reportedText = fs.existsSync(p.report) ? fs.readFileSync(p.report, "utf8") : null;
  const reported = reportedText === null ? null : parse(reportedText);
  const diff = reported ? classify(reported, surface) : { level: "none" as Level, changes: [] };
  let bump: string | null = null;
  // The version @since is checked against: API_VERSION, or what it has to become.
  let target = surface.version;
  if (reported) {
    const need = required(diff.level, reported.version);
    if (compareVersions(need, target) > 0) target = need;
    if (compareVersions(surface.version, reported.version) < 0) bump = `API_VERSION ${surface.version} is older than the report's ${reported.version}: versions only go up.`;
    else if (compareVersions(surface.version, need) < 0)
      bump =
        diff.level === "major"
          ? `That breaks plugins: within a major, @cmd/api only grows. Keep what you removed or changed (add the new beside it and deprecate the old), or, to break plugins on purpose, set API_VERSION in packages/api/src/version.ts to ${need} (a major bump) and run \`pnpm api-report\`.`
          : `These are additions: set API_VERSION in packages/api/src/version.ts to ${need} (a minor bump), give what you added \`@since ${need}\`, and run \`pnpm api-report\`.`;
  }
  return { version: surface.version, reported, reportedText, surface, text: format(surface), diff, since: sinceProblems({ ...surface, version: target }, reported, NO_SINCE), bump };
}

/** Says what differs and what to do, for the test and the script. */
export function explain(a: Analysis): string {
  if (!a.reported) return "packages/api/api-report.md is missing: run `pnpm api-report` to write it.";
  if (a.text === a.reportedText) return "packages/api/api-report.md is up to date.";
  const lines = [`The plugin API (packages/api/src) differs from packages/api/api-report.md (API_VERSION ${a.reported.version}):`];
  for (const c of a.diff.changes) lines.push(`  ${c.level === "none" ? "same " : c.level}  ${c.where}: ${c.what}`);
  if (!a.diff.changes.length) lines.push("  (nothing a plugin sees: wording or order)");
  lines.push("");
  if (a.bump) lines.push(a.bump);
  else if (a.diff.level === "none") lines.push("Nothing a plugin sees changed: run `pnpm api-report` to rewrite the report.");
  else lines.push(`API_VERSION is ${a.version}, enough for these: run \`pnpm api-report\` to write the report.`);
  if (a.since.length) lines.push("", "@since:", ...a.since.map((s) => `  ${s}`));
  return lines.join("\n");
}
