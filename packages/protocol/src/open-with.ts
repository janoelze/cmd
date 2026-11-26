// Open With: which window types can open a path or URL, and making one the default for an
// extension (the open.handlers setting). window.openTarget's `kind` opens in the one chosen.

import type { WindowTypeInfo } from "./model.ts";

/** What can open a path or URL (window.openers). */
export interface WindowOpeners {
  /** The file's extension (lowercase, no dot); null for folders, URLs and names without one. */
  ext: string | null;
  /** The type the open.handlers setting names for `ext`, when it can open this. */
  override: string | null;
  /** The default first, then the rest best match first; empty: only the default app. */
  openers: Pick<WindowTypeInfo, "kind" | "title" | "icon" | "iconUrl">[];
}

/** Open With's RPC methods, part of `Methods` (rpc.ts). */
export interface OpenWithMethods {
  /** The window types that can open a path or URL, the one window.openTarget picks first. */
  "window.openers": { params: { target: string }; result: WindowOpeners };
  /** Always open files with this extension in `kind` (the open.handlers setting); null: cmd's own choice again. */
  "window.setOpener": { params: { ext: string; kind: string | null }; result: null };
}
