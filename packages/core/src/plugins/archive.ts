// A plugin's release asset: a gzipped tar of its folder (npm's layout: everything under
// `package/`). Written by `cmd plugin pack`, read by the store (install.ts) and the
// registry's CI (registry/scripts, from a vendored copy of this file: no dependencies but
// Node's own). Reading is strict: plain files and folders only (no links, devices or
// fifos), relative paths without "..", no two entries at one path (as macOS sees paths: case
// and Unicode normalisation folded), and caps on the bytes and the number of files, so an
// archive can't write outside the folder it is unpacked into, overwrite itself or fill the disk.
// Keep this file free of imports besides node: (the vendored copy is this file, types stripped).

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createHash } from "node:crypto";

/** What the store accepts: a download, the unpacked plugin, its number of files. */
export interface ArchiveLimits {
  /** The .tgz as downloaded, bytes. */
  download: number;
  /** Every file unpacked together, bytes. */
  unpacked: number;
  files: number;
}

export const LIMITS: ArchiveLimits = { download: 20 * 1024 * 1024, unpacked: 100 * 1024 * 1024, files: 2000 };

/** An archive the store refuses, or can't read; `message` is for people. */
export class ArchiveError extends Error {
  code: "too-large" | "unsafe" | "unreadable";
  constructor(code: ArchiveError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

export const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

// ── writing ──────────────────────────────────────────────

function octal(buf: Buffer, off: number, len: number, n: number) {
  buf.write(n.toString(8).padStart(len - 1, "0") + "\0", off, len, "ascii");
}

function header(name: string, size: number, type: string): Buffer {
  const h = Buffer.alloc(512);
  h.write(name, 0, 100, "utf8");
  octal(h, 100, 8, type === "5" ? 0o755 : 0o644);
  octal(h, 108, 8, 0);
  octal(h, 116, 8, 0);
  octal(h, 124, 12, size);
  octal(h, 136, 12, 0); // mtime 0: the same files make the same archive, and the same sha256
  h.write("        ", 148, 8, "ascii");
  h.write(type, 156, 1, "ascii");
  h.write("ustar\0", 257, 6, "ascii");
  h.write("00", 263, 2, "ascii");
  let sum = 0;
  for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8, "ascii");
  return h;
}

const pad = (n: number) => Buffer.alloc((512 - (n % 512)) % 512);

/** A pax record ("<len> path=<value>\n"), its length counting itself. */
function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  let len = Buffer.byteLength(body) + 1;
  while (String(len).length + Buffer.byteLength(body) !== len) len = String(len).length + Buffer.byteLength(body);
  return `${len}${body}`;
}

/** A .tgz of these files under `package/`, sorted, with fixed modes and times: the same files make the same bytes. */
export function packTgz(files: { path: string; data: Uint8Array }[]): Buffer {
  const parts: Buffer[] = [];
  for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    const name = `package/${f.path}`;
    if (Buffer.byteLength(name) > 100) {
      const pax = Buffer.from(paxRecord("path", name));
      parts.push(header("package/PaxHeader", pax.length, "x"), pax, pad(pax.length));
    }
    parts.push(header(name.slice(0, 100), f.data.length, "0"), Buffer.from(f.data), pad(f.data.length));
  }
  parts.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(parts), { level: 9 });
}

// ── reading ──────────────────────────────────────────────

const field = (h: Buffer, off: number, len: number) => {
  const s = h.subarray(off, off + len);
  const end = s.indexOf(0);
  return s.subarray(0, end < 0 ? len : end).toString("utf8");
};

function num(h: Buffer, off: number, len: number): number {
  if (h[off]! & 0x80) throw new ArchiveError("unreadable", "This archive has a file too large to read.");
  const s = field(h, off, len).trim();
  return s ? parseInt(s, 8) : 0;
}

/** A relative path inside the archive, normalised; null when it would leave the folder. */
export function safeEntryPath(p: string): string | null {
  if (!p || p.startsWith("/") || p.includes("\\") || p.includes("\0") || /^[a-z]:/i.test(p)) return null;
  const parts = p.split("/").filter((s) => s !== "" && s !== ".");
  if (!parts.length || parts.some((s) => s === "..")) return null;
  return parts.join("/");
}

/** macOS's resource forks and Finder files, left out wherever an archive has them. */
const junk = (rel: string) => {
  const base = rel.split("/").pop()!;
  return base.startsWith("._") || base === ".DS_Store";
};

/** A path as macOS's file system compares them: case and Unicode normalisation don't count. */
const folded = (rel: string) => rel.normalize("NFC").toLowerCase();

/**
 * Unpack a .tgz into `dest` (an empty folder that exists). Refuses, before writing anything that
 * would break the rule: links of any kind, devices, paths that leave the folder, two entries at
 * one path (a file twice, a file and a folder; folded), more than `limits.files` files or
 * `limits.unpacked` bytes. Returns the files written (relative paths).
 */
export function unpackTgz(tgz: Uint8Array, dest: string, limits: ArchiveLimits = LIMITS): string[] {
  let tar: Buffer;
  try {
    tar = zlib.gunzipSync(tgz, { maxOutputLength: limits.unpacked + limits.files * 1536 + 1024 * 1024 });
  } catch (e) {
    if (e instanceof RangeError || (e as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") throw new ArchiveError("too-large", `This plugin is over ${mb(limits.unpacked)} unpacked, more than cmd installs.`);
    throw new ArchiveError("unreadable", "This isn't a .tgz cmd can read.");
  }
  const written: string[] = [];
  /** Every path so far (folded): a file's, or a folder's (named or under a file). */
  const seen = new Map<string, "file" | "dir">();
  const claim = (rel: string, kind: "file" | "dir") => {
    const parts = rel.split("/");
    const clash = () => new ArchiveError("unsafe", `This archive has two entries at “${rel}”, so cmd doesn't install it.`);
    for (let i = 1; i < parts.length; i++) {
      const k = folded(parts.slice(0, i).join("/"));
      if (seen.get(k) === "file") throw clash();
      seen.set(k, "dir");
    }
    const k = folded(rel);
    const had = seen.get(k);
    if (had && (had === "file" || kind === "file")) throw clash();
    seen.set(k, kind);
  };
  let total = 0;
  let longName: string | null = null;
  let pax: Record<string, string> = {};
  for (let off = 0; off + 512 <= tar.length; ) {
    const h = tar.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i]!;
    if (sum !== num(h, 148, 8)) throw new ArchiveError("unreadable", "This isn't a .tgz cmd can read: an entry is damaged.");
    const type = String.fromCharCode(h[156]!);
    const size = num(h, 124, 12);
    const data = tar.subarray(off + 512, off + 512 + size);
    if (data.length < size) throw new ArchiveError("unreadable", "This .tgz is cut short.");
    off += 512 + size + ((512 - (size % 512)) % 512);
    if (type === "x" || type === "g") {
      if (type === "x") pax = parsePax(data);
      continue;
    }
    if (type === "L") {
      longName = field(data, 0, data.length);
      continue;
    }
    const ustar = field(h, 257, 6) === "ustar";
    const raw = pax.path ?? longName ?? (ustar && field(h, 345, 155) ? `${field(h, 345, 155)}/${field(h, 0, 100)}` : field(h, 0, 100));
    pax = {};
    longName = null;
    const rel = safeEntryPath(raw);
    if (!rel) throw new ArchiveError("unsafe", `This archive has a file outside its folder (“${raw}”), so cmd doesn't install it.`);
    if (type === "5") {
      if (junk(rel)) continue;
      claim(rel, "dir");
      try {
        fs.mkdirSync(path.join(dest, rel), { recursive: true });
      } catch {
        throw new ArchiveError("unreadable", `This archive's “${rel}” couldn't be unpacked.`);
      }
      continue;
    }
    if (type !== "0" && type !== "\0" && type !== "7") {
      const what = type === "1" || type === "2" ? "a link" : "a special file";
      throw new ArchiveError("unsafe", `This archive has ${what} (“${rel}”), so cmd doesn't install it. Plugins ship plain files.`);
    }
    if (junk(rel)) continue;
    claim(rel, "file");
    total += size;
    if (total > limits.unpacked) throw new ArchiveError("too-large", `This plugin is over ${mb(limits.unpacked)} unpacked, more than cmd installs.`);
    if (written.length >= limits.files) throw new ArchiveError("too-large", `This plugin has more than ${limits.files} files, more than cmd installs.`);
    const file = path.join(dest, rel);
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data, { mode: 0o644 });
    } catch {
      throw new ArchiveError("unreadable", `This archive's “${rel}” couldn't be unpacked.`);
    }
    written.push(rel);
  }
  return written;
}

function parsePax(data: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < data.length; ) {
    const sp = data.indexOf(32, i);
    if (sp < 0) break;
    const len = parseInt(data.subarray(i, sp).toString("ascii"), 10);
    if (!(len > 0)) break;
    const rec = data.subarray(sp + 1, i + len - 1).toString("utf8");
    const eq = rec.indexOf("=");
    if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1);
    i += len;
  }
  return out;
}

/** Where the plugin is in an unpacked archive: its root, or `package/` (npm's layout); null without a package.json. */
export function pluginRoot(dir: string): string | null {
  if (fs.existsSync(path.join(dir, "package.json"))) return dir;
  const pkg = path.join(dir, "package");
  return fs.existsSync(path.join(pkg, "package.json")) ? pkg : null;
}

// ── which files a plugin ships ───────────────────────────

/** Always shipped when present, as npm does. */
const ALWAYS = /^(readme|license|licence|changelog)(\.[a-z]+)?$/i;
const SKIP = new Set(["node_modules", ".git"]);
const isAsset = (f: unknown): f is string => typeof f === "string" && /\.(svg|png|json)$/.test(f);

/**
 * The files a plugin's package.json names (raw, not yet checked): `cmd.main`, `cmd.view`,
 * `cmd.styles`, and the image files of `cmd.icon` and its windows' icons and the themes' files.
 * They are shipped whatever `files` says, and installing refuses a plugin without one of them.
 */
export function referencedFiles(pkg: Record<string, unknown>): string[] {
  const m = (pkg.cmd ?? {}) as Record<string, unknown>;
  const contributes = (m.contributes ?? {}) as Record<string, unknown>;
  const themes = (Array.isArray(contributes.themes) ? contributes.themes : []) as { path?: unknown }[];
  // A window's icon may be an image of the plugin's, as the plugin's own icon may.
  const windows = (Array.isArray(contributes.windows) ? contributes.windows : []) as { icon?: unknown }[];
  const code = [m.main, m.view, m.styles].filter((f): f is string => typeof f === "string");
  const assets = [m.icon, ...themes.map((t) => t.path), ...windows.map((w) => w.icon)].filter(isAsset);
  return [...new Set([...code, ...assets])];
}

/**
 * The files of a plugin's folder that go into its release, relative and sorted: package.json, its
 * README, LICENSE and CHANGELOG, the files it references (referencedFiles), and either what
 * `files` in package.json lists (files and folders, no globs) or, without it, the folders of
 * `cmd.main`, `cmd.view` and `cmd.styles`. Never dot-files or node_modules. A link is refused
 * (README and LICENSE too): plugins ship plain files.
 */
export function shippedFiles(dir: string, pkg: Record<string, unknown>): string[] {
  const out = new Set<string>(["package.json"]);
  const m = (pkg.cmd ?? {}) as Record<string, unknown>;
  const walk = (rel: string, folders = true) => {
    const abs = path.join(dir, rel);
    const st = fs.lstatSync(abs, { throwIfNoEntry: false });
    if (!st) return;
    if (st.isSymbolicLink()) throw new ArchiveError("unsafe", `“${rel}” is a link. Plugins ship plain files: copy what it points to instead.`);
    if (st.isFile()) out.add(rel);
    else if (folders && st.isDirectory()) for (const e of fs.readdirSync(abs)) if (!e.startsWith(".") && !SKIP.has(e)) walk(`${rel}/${e}`);
  };
  for (const f of fs.readdirSync(dir)) if (ALWAYS.test(f)) walk(f, false);
  const roots = [
    ...(Array.isArray(pkg.files)
      ? (pkg.files as unknown[]).filter((f): f is string => typeof f === "string")
      : [m.main, m.view, m.styles].filter((f): f is string => typeof f === "string").map((f) => (path.posix.dirname(f) === "." ? f : path.posix.dirname(f).split("/")[0]!))),
    ...referencedFiles(pkg),
  ];
  for (const r of roots) {
    const rel = safeEntryPath(r.replace(/\/+$/, ""));
    if (rel && !rel.split("/").some((p) => p.startsWith(".") || SKIP.has(p))) walk(rel);
  }
  return [...out].sort();
}
