#!/usr/bin/env node
// Checks the community index, with no dependencies but Node (22 or later): index.json against the
// same rules cmd reads it with (vendor/, copied from cmd's own sources), and for every new or changed
// entry, its release: downloaded, its sha256 compared, unpacked as cmd unpacks it, and its
// package.json compared with the entry (id, version, API range, permissions, what it adds).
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
import { LIMITS, pluginRoot, referencedFiles, sha256, unpackTgz } from "./vendor/archive.mjs";

const { values: opt } = parseArgs({
  options: { index: { type: "string" }, base: { type: "string" }, offline: { type: "boolean" }, "allow-local": { type: "boolean" } },
});
const here = path.dirname(fileURLToPath(import.meta.url));
const indexFile = path.resolve(opt.index ?? path.join(here, "..", "index.json"));
const problems = [];
const fail = (msg) => problems.push(msg);

async function download(url) {
  if (url.startsWith("file:")) return fs.readFileSync(fileURLToPath(url));
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > LIMITS.download) throw new Error(`it is over ${LIMITS.download / 1024 / 1024} MB, more than cmd downloads`);
  return bytes;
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
    for (const k of ["windows", "commands", "settings", "themes"]) {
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
  const ids = json.plugins.map((p) => p?.id);
  const sorted = [...ids].sort();
  if (ids.join("\n") !== sorted.join("\n")) fail("plugins: keep the entries sorted by id");
  // What to download: entries new or changed since the base index (all without one).
  let base = new Map();
  if (opt.base) {
    const b = readIndex(path.resolve(opt.base));
    if (b.parsed?.ok) base = new Map(b.parsed.index.plugins.map((p) => [p.id, p]));
  }
  const changed = parsed.index.plugins.filter((e) => {
    const was = base.get(e.id);
    return !was || was.version !== e.version || was.asset !== e.asset || was.sha256 !== e.sha256;
  });
  for (const e of parsed.index.plugins) {
    const was = base.get(e.id);
    if (was && was.version === e.version && (was.asset !== e.asset || was.sha256 !== e.sha256)) fail(`${e.id} ${e.version}: a released version's asset can't change; release a new version`);
  }
  if (!opt.offline) for (const e of changed) await checkRelease(e);
  console.log(`${parsed.index.plugins.length} plugins, ${parsed.index.blocked.length} blocked; ${opt.offline ? "nothing downloaded" : `${changed.length} release${changed.length === 1 ? "" : "s"} checked`}`);
}

for (const p of problems) console.error(`✗ ${p}`);
if (!problems.length) console.log("✓ index.json passes");
process.exit(problems.length ? 1 : 0);
