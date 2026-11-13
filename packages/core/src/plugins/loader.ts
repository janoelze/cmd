// Loading a plugin's core half: its `main` (ESM: .js/.mjs, or .ts/.mts that Node strips of
// types) imported in the core's process. A resolve hook (module.registerHooks, in this
// thread) does two things for modules inside a plugin's folder: `@cmd/api` resolves to the
// core's own copy (its runtime is trivial; plugins mark it external), and the version query
// of the import that loaded them (?cmdv=N) is carried to their relative imports, so a reload
// gets fresh code for the whole plugin, not only its entry file. Under vitest, imports go
// through Vite's runner instead, which bypasses the hook (tests load single-file plugins).

import { createRequire, registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

/** Plugin folders, as file URLs ending in "/". */
const roots = new Set<string>();
let hooked = false;

function rootOf(url: string): string | null {
  for (const r of roots) if (url.startsWith(r)) return r;
  return null;
}

function hook(): void {
  if (hooked) return;
  hooked = true;
  const require = createRequire(import.meta.url);
  const api = new Map<string, string>();
  for (const s of ["@cmd/api"]) api.set(s, pathToFileURL(require.resolve(s)).href);
  registerHooks({
    resolve(specifier, context, next) {
      const parent = context.parentURL;
      const root = parent ? rootOf(parent) : null;
      if (!parent || !root) return next(specifier, context);
      const mapped = api.get(specifier);
      if (mapped) return { url: mapped, shortCircuit: true };
      const r = next(specifier, context);
      const query = new URL(parent).search;
      if (query && r.url.startsWith(root) && !r.url.includes("/node_modules/") && !r.url.includes("?")) return { ...r, url: r.url + query };
      return r;
    },
  });
}

/** Import a plugin's main module, `version` making it (and what it imports from its folder) new code. */
export async function importPlugin(file: string, dir: string, version: number): Promise<Record<string, unknown>> {
  const root = pathToFileURL(dir).href.replace(/\/?$/, "/");
  roots.add(root);
  hook();
  return (await import(/* @vite-ignore */ `${pathToFileURL(file).href}?cmdv=${version}`)) as Record<string, unknown>;
}

/**
 * Whether an error came from code in `dir`, for the crash handlers: a frame of its stack (an
 * "    at …" line) names a file there. Its message doesn't count: a core error may name a
 * plugin's file (ENOENT reading one) without being the plugin's.
 */
export function thrownFrom(err: unknown, dir: string): boolean {
  const stack = err instanceof Error ? err.stack : undefined;
  if (!stack) return false;
  const msg = (err as Error).message;
  const after = msg && stack.includes(msg) ? stack.slice(stack.indexOf(msg) + msg.length) : stack;
  const frames = after.split("\n").filter((l) => /^\s+at /.test(l));
  const url = pathToFileURL(dir).href.replace(/\/?$/, "/");
  const plain = dir.replace(/\/?$/, "/");
  return frames.some((f) => f.includes(url) || f.includes(plain));
}
