// `cmd theme …`: your themes, listed, installed and uninstalled over the themes.* methods
// (protocol themes.ts). `validate` checks a theme file here, without a core (themeLocal): its
// problems, or its sha256 and a ready entry for the community index with the preview the
// registry's CI expects. A theme is one file, so there is nothing to pack.

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { BUILTIN_THEME_IDS, parseThemeFile, themePreview, type ThemeData, type UserTheme } from "@cmd/protocol";
import type { Connection } from "@cmd/protocol/node";

type Client = Connection["client"];

export const THEMES_HELP = `  theme [ls] [--json]                 your themes (built-in ones are in Settings → Appearance)
  theme install ID|FILE|URL [--sha256 HEX]
                                      from the community index, a .json file, or a URL with its sha256
  theme uninstall ID
  theme validate FILE                 check a theme file; prints its sha256 and an index entry`;

/** A theme's line in `cmd theme ls`. */
export function themeRow(t: UserTheme): string {
  const state = t.blocked ? "blocked" : t.error ? "broken" : (t.theme?.appearance ?? "");
  const why = t.blocked ?? t.error;
  return `  ${t.id.padEnd(28)} ${state.padEnd(9)} ${t.theme?.title ?? ""}${why ? `\n${"".padEnd(30)}${why}` : ""}`;
}

/** The index entry for a theme file: what `validate` prints, `preview` computed from the file. */
export function themeEntry(t: ThemeData, sha256: string, file: string): Record<string, unknown> {
  return {
    id: t.id,
    title: t.title,
    author: "Your Name",
    description: "One line for Settings → Appearance.",
    appearance: t.appearance,
    repo: "https://github.com/you/your-theme",
    version: "1.0.0",
    asset: `https://github.com/you/your-theme/releases/download/v1.0.0/${path.basename(file)}`,
    sha256,
    preview: themePreview(t),
  };
}

/** `cmd theme validate FILE`: 0 when it is a theme cmd can use. */
export function validateTheme(file: string): number {
  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(file);
  } catch (e) {
    console.error(`${file}: ${(e as Error).message}`);
    return 1;
  }
  const r = parseThemeFile(bytes);
  if (!r.ok) {
    for (const e of r.errors) console.error(`${file}: ${e}`);
    return 1;
  }
  const t = r.value;
  if (BUILTIN_THEME_IDS.includes(t.id)) {
    console.error(`${file}: id: "${t.id}" is a theme that comes with cmd; give yours another id ("you.${t.id}")`);
    return 1;
  }
  const sha = createHash("sha256").update(bytes).digest("hex");
  if (path.basename(file) !== `${t.id}.json`) console.log(`note: cmd keeps it as ${t.id}.json`);
  if (!t.id.includes(".")) console.log(`note: an id with your name in front ("you.${t.id}") won't clash with someone else's theme`);
  console.log(`${t.id}: ${t.title} (${t.appearance})`);
  console.log(`sha256 ${sha}`);
  console.log("");
  console.log("Attach it to a release of your theme's repository, then add this to `themes` in index.json in the community index (https://github.com/janoelze/cmd-community#submit-a-theme), with your author, description, repo, version and asset:");
  console.log(JSON.stringify(themeEntry(t, sha, file), null, 2));
  return 0;
}

/** `validate`: a theme file, no core needed. Null for every other subcommand. */
export function themeLocal(pos: string[]): number | null {
  const [sub, arg] = pos;
  if (sub !== "validate") return null;
  if (!arg) throw new Error("usage: cmd theme validate FILE");
  return validateTheme(path.resolve(arg));
}

/** Every subcommand but `validate`. */
export async function themesCommand(client: Client, pos: string[], opt: Record<string, unknown>): Promise<number> {
  const [sub = "ls", ...args] = pos;
  const out = (v: unknown) => (console.log(JSON.stringify(v, null, 2)), 0);
  const need = (what: string) => {
    if (!args[0]) throw new Error(`usage: cmd theme ${sub} ${what}`);
    return args[0];
  };
  switch (sub) {
    case "ls":
    case "list": {
      const l = await client.call("themes.list", {});
      if (opt.json) return out(l);
      if (!l.themes.length) return console.log(`No themes of your own yet. Install one (cmd theme install ID), or put a .json in ${l.home ?? "~/.cmd/themes"}.`), 0;
      for (const t of l.themes) console.log(themeRow(t));
      return 0;
    }
    case "install": {
      const what = need("ID|FILE|URL");
      let params: { id: string } | { path: string } | { url: string; sha256: string };
      if (/^(https?|file):/.test(what)) {
        if (typeof opt.sha256 !== "string") throw new Error("usage: cmd theme install URL --sha256 HEX (the file's sha256, so what arrives is what you meant)");
        params = { url: what, sha256: opt.sha256 };
      } else params = fs.existsSync(what) ? { path: path.resolve(what) } : { id: what };
      const t = await client.call("themes.install", params);
      if (opt.json) return out(t);
      console.log(`Installed ${t.theme?.title ?? t.id}. Choose it in Settings → Appearance (${t.theme?.appearance === "light" ? "Light" : "Dark"} theme).`);
      return 0;
    }
    case "uninstall":
      await client.call("themes.uninstall", { id: need("ID") });
      return 0;
    default:
      throw new Error(`unknown: theme ${sub} (cmd help)`);
  }
}
