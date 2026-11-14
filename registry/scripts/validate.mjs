#!/usr/bin/env node
// Checks the community index, with no dependencies but Node (22 or later): index.json against the
// same rules cmd reads it with (vendor/, copied from cmd's own sources), and for every new or changed
// plugin entry, its release: downloaded, its sha256 compared, unpacked as cmd unpacks it, and its
// package.json compared with the entry (id, version, API range, permissions, what it adds). For
// every new or changed theme entry: its .json downloaded, its sha256 compared, parsed as cmd
// parses a theme, its id and appearance the entry's, and `preview` what the file gives.
//
//   node scripts/validate.mjs                      every entry, downloads included
//   node scripts/validate.mjs --base base.json     only entries new or changed since base.json (CI: the target branch's)
//   node scripts/validate.mjs --offline            the index alone, nothing downloaded
//   node scripts/validate.mjs --index other.json   another index file (default: index.json beside scripts/)
//   --allow-local                                  accept file: and http://localhost assets (tests only)
//
// In CI a pull request is checked by the target branch's copy of this script (.github/workflows).
//
// Exit 0 when everything passes, 1 with every problem listed.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parsePluginManifest, parseRegistryIndex } from "./vendor/plugin-check.mjs";
import { BUILTIN_THEME_IDS, parseThemeFile, THEME_MAX_BYTES, themePreview } from "./vendor/themes.mjs";
import { LIMITS, pluginRoot, referencedFiles, sha256, unpackTgz } from "./vendor/archive.mjs";

const { values: opt } = parseArgs({
  options: { index: { type: "string" }, base: { type: "string" }, offline: { type: "boolean" }, "allow-local": { type: "boolean" } },
});
const here = path.dirname(fileURLToPath(import.meta.url));
const indexFile = path.resolve(opt.index ?? path.join(here, "..", "index.json"));
const problems = [];
const fail = (msg) => problems.push(msg);

async function download(url, max = LIMITS.download) {
  const cap = (bytes) => {
    if (bytes.length > max) throw new Error(`it is over ${max >= 1024 * 1024 ? `${max / 1024 / 1024} MB` : `${max / 1024} KB`}, more than cmd downloads`);
    return bytes;
  };
  if (url.startsWith("file:")) return cap(fs.readFileSync(fileURLToPath(url)));
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  return cap(Buffer.from(await res.arrayBuffer()));
}

const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/** Download, check and unpack one entry's release; compare its manifest with the entry. */
async function checkRelease(e) {
  const at = `${e.id} ${e.version}`;
  let bytes;
  try {
    bytes = await download(e.asset);
  } catch (err) {
    return fail(`${at}: couldn't download ${e.asset}: ${err.message}`);
  }
  const got = sha256(bytes);
  if (got !== e.sha256) return fail(`${at}: the asset's sha256 is ${got}, not ${e.sha256}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cmd-registry-"));
  try {
    try {
      unpackTgz(bytes, dir);
    } catch (err) {
      return fail(`${at}: ${err.message}`);
    }
    const root = pluginRoot(dir);
    if (!root) return fail(`${at}: the asset has no package.json (at its root or under package/)`);
    let json;
    try {
      json = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    } catch {
      return fail(`${at}: the asset's package.json isn't valid JSON`);
    }
    if (json.scripts && Object.keys(json.scripts).some((k) => /^(pre|post)?install$|^prepare$/.test(k))) fail(`${at}: package.json has install scripts; cmd never runs them, so the plugin must not need them`);
    const r = parsePluginManifest(json);
    if (!r.ok) return r.errors.forEach((x) => fail(`${at}: package.json: ${x}`));
    const m = r.value;
    if (m.id !== e.id) fail(`${at}: the asset is ${m.id}, not ${e.id}`);
    if (m.version !== e.version) fail(`${at}: the asset is version ${m.version}, not ${e.version}`);
    if (m.api !== e.api) fail(`${at}: the asset's engines.cmd is ${m.api}, the entry says ${e.api}`);
    if (!same(m.permissions, e.permissions)) fail(`${at}: the asset's permissions are [${m.permissions.join(", ")}], the entry says [${e.permissions.join(", ")}]`);
    for (const k of ["windows", "commands", "settings"]) {
      const say = (x) => (typeof x === "string" ? x : `${x.title} (${x.role})`);
      const got = m.contributes[k].map((x) => say(k === "windows" ? { title: x.title, role: x.role } : x.title));
      const want = e.contributes[k].map(say);
      if (!same(got, want)) fail(`${at}: contributes.${k} is [${got.join(", ")}] in the asset, [${want.join(", ")}] in the entry`);
    }
    for (const f of referencedFiles(json)) if (!fs.existsSync(path.join(root, f))) fail(`${at}: the asset is missing ${f} (was it built before it was packed?)`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Download one theme entry's file and compare it with the entry: sha256, a theme cmd can use, id, appearance, preview. */
async function checkTheme(e) {
  const at = `theme ${e.id} ${e.version}`;
  let bytes;
  try {
    bytes = await download(e.asset, THEME_MAX_BYTES);
  } catch (err) {
    return fail(`${at}: couldn't download ${e.asset}: ${err.message}`);
  }
  const got = sha256(bytes);
  if (got !== e.sha256) return fail(`${at}: the file's sha256 is ${got}, not ${e.sha256}`);
  const r = parseThemeFile(bytes);
  if (!r.ok) return r.errors.forEach((x) => fail(`${at}: the file: ${x}`));
  const t = r.value;
  if (t.id !== e.id) fail(`${at}: the file's id is ${t.id}, not ${e.id}`);
  if (BUILTIN_THEME_IDS.includes(t.id)) fail(`${at}: ${t.id} is the id of a theme that comes with cmd`);
  if (t.appearance !== e.appearance) fail(`${at}: the file is a ${t.appearance} theme, the entry says ${e.appearance}`);
  const want = themePreview(t);
  if (JSON.stringify(want) !== JSON.stringify(e.preview)) fail(`${at}: preview must be what the file gives (cmd theme validate prints it): ${JSON.stringify(want)}`);
}

function readIndex(file) {
  let json;
  try {
    json = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    return { error: `${path.basename(file)} isn't valid JSON: ${err.message}` };
  }
  return { json, parsed: parseRegistryIndex(json, { local: !!opt["allow-local"] }) };
}

const { json, parsed, error } = readIndex(indexFile);
if (error) fail(error);
else if (!parsed.ok) parsed.errors.forEach(fail);
else {
  parsed.problems.forEach(fail);
  for (const k of ["plugins", "themes"]) {
    const ids = (json[k] ?? []).map((p) => p?.id);
    if (ids.join("\n") !== [...ids].sort().join("\n")) fail(`${k}: keep the entries sorted by id`);
  }
  // What to download: entries new or changed since the base index (all without one).
  let base = { plugins: new Map(), themes: new Map() };
  if (opt.base) {
    const b = readIndex(path.resolve(opt.base));
    if (b.parsed?.ok) base = { plugins: new Map(b.parsed.index.plugins.map((p) => [p.id, p])), themes: new Map(b.parsed.index.themes.map((t) => [t.id, t])) };
  }
  const changedOf = (k) =>
    parsed.index[k].filter((e) => {
      const was = base[k].get(e.id);
      return !was || was.version !== e.version || was.asset !== e.asset || was.sha256 !== e.sha256;
    });
  const changed = changedOf("plugins");
  const changedThemes = changedOf("themes");
  for (const k of ["plugins", "themes"])
    for (const e of parsed.index[k]) {
      const was = base[k].get(e.id);
      if (was && was.version === e.version && (was.asset !== e.asset || was.sha256 !== e.sha256)) fail(`${e.id} ${e.version}: a released version's asset can't change; release a new version`);
    }
  if (!opt.offline) {
    for (const e of changed) await checkRelease(e);
    for (const e of changedThemes) await checkTheme(e);
  }
  const n = changed.length + changedThemes.length;
  console.log(`${parsed.index.plugins.length} plugins, ${parsed.index.themes.length} themes, ${parsed.index.blocked.length} blocked; ${opt.offline ? "nothing downloaded" : `${n} release${n === 1 ? "" : "s"} checked`}`);
}

for (const p of problems) console.error(`✗ ${p}`);
if (!problems.length) console.log("✓ index.json passes");
process.exit(problems.length ? 1 : 0);
