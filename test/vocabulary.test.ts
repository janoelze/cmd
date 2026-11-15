// The product's nouns are Window, Plugin and Theme (docs/63): "widget" and "the Library" are
// retired as words people read. This keeps them out of user-facing strings: it reads the sources
// people see text from, drops comments, takes the string literals, template literals and JSX text
// (a small scanner, no TypeScript parse) and the lines of the READMEs, and flags prose (text with a
// space) that says "widget(s)" or names "Library" (the sheet; `~/Library/…` is a path, not a name).
// Exact tokens ("widget", "widget.list", role: "widget", widgets.developer) have no space, so they
// pass by construction. What must keep the word is in ALLOW, each with its reason. Counts per file
// are ratcheted in vocabulary-debt.json like layout-debt.json: a new one fails, and one fixed fails
// until `pnpm vocabulary-debt` locks it in. The aim is an empty debt file.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.join(import.meta.dirname, "..");
const BASELINE = path.join(import.meta.dirname, "vocabulary-debt.json");
const SKIP = new Set(["node_modules", "build", "dist", "out", "out-dev", "test", "workbench", "fixtures"]);

/** Where people read text from (docs/63, T13). Tests, stories, the Workbench and fixtures are left out. */
const SOURCES: { dir: string; ext: RegExp }[] = [
  { dir: "apps/desktop/src", ext: /\.tsx?$/ },
  { dir: "packages/cli/src", ext: /\.(ts|mjs|js)$/ },
  { dir: "packages/core/src", ext: /\.ts$/ },
  { dir: "packages/protocol/src/settings.ts", ext: /\.ts$/ },
  { dir: "website/public", ext: /\.(php|json|js)$/ },
];
const MARKDOWN = ["README.md", "packages/api/README.md"];

/** Files or strings that keep the word on purpose. `match` narrows an entry to the literals that contain it. */
const ALLOW: { file: RegExp; match?: string; why: string }[] = [
  { file: /^packages\/core\/src\/magic\/(prompt|build|refine)\.ts$/, why: "Magic's prompt and its build and repair turns are sent to the model, whose prompt calls the result a widget (kept on purpose, docs/63 T8)" },
  { file: /\.(test|story)\.tsx?$|\/fixtures?\.ts$/, why: "tests, stories and fixtures are not shipped text" },
  { file: /^packages\/core\/src\/magic\/widget-tools\.ts$/, why: "the Magic agent's tool descriptions and tool results, read only by the model" },
  { file: /^packages\/core\/src\/agents\/namer\.ts$/, why: "the session namer's prompt: example requests a developer typed, read only by the model" },
  { file: /^apps\/desktop\/src\/renderer\/src\/windows\/magic\/register\.tsx$/, match: "Magic Widget", why: "windows made before the rename are stored with this title (docs/63, 5.10)" },
];
/** A Markdown line that keeps the word on purpose carries this marker (the plugin guide's `role` row). */
const MARKER = "<!-- vocabulary: allow -->";

// A word on its own, not part of a token: `/widget/` (a path), "widget" or `widget` (a value, quoted),
// widget.hello or widgets.sock (a name) are left alone; "Fix the widget." is not.
const WORD = /(?<![\w/.\-"'`])widgets?(?![\w/\-"`]|\.\w)/i;
const LIBRARY = /(?<![\w/.\-"'`])Library(?![\w/\-"`]|\.\w)/;
const flagged = (s: string) => /\S\s+\S/.test(s) && (WORD.test(s) || LIBRARY.test(s));

/** Every file under a folder (or the file itself) whose name matches `ext`. */
function walk(rel: string, ext: RegExp): string[] {
  const abs = path.join(root, rel);
  if (!fs.statSync(abs).isDirectory()) return ext.test(rel) ? [rel] : [];
  return fs.readdirSync(abs, { withFileTypes: true }).flatMap((e) => (SKIP.has(e.name) || e.name.startsWith(".") ? [] : walk(path.join(rel, e.name), ext)));
}

type Literal = { line: number; text: string };

/** Code's string literals, template literal text and (in .tsx) JSX text, comments dropped. Strings,
 *  regexes and line comments end at a newline, so a misread quote (an apostrophe in JSX text, a
 *  division taken for a regex) costs one line at most. */
export function literals(src: string, jsx: boolean): Literal[] {
  const out: Literal[] = [];
  let i = 0;
  let line = 1;
  let code = ""; // code since the last literal, for JSX text and regex detection
  const codeStart: number[] = []; // line of each char in `code`
  const braces: number[] = []; // brace depth of each open `${`, for templates
  let depth = 0;
  const push = (text: string, at: number) => {
    if (text.trim()) out.push({ line: at, text });
  };
  const flushJsx = () => {
    if (!jsx) return;
    // Text between a tag's `>` and the next `<` or `{`, e.g. <p>Add a window</p>.
    // The `>` closes a tag (after a name, an attribute's string or `}`), not `=>` or a comparison;
    // text with `;` or `=` in it is code.
    for (const m of code.matchAll(/(?<=[\w"}/])>([^<>{};=]*)(?=[<{])/g)) push(m[1]!.replace(/\s+/g, " "), codeStart[m.index + 1] ?? line);
  };
  const keep = (c: string) => {
    code += c;
    codeStart.push(line);
  };
  const template = () => {
    // At the char after a backtick (or after the `}` closing a `${`): read text up to the next backtick or `${`.
    let text = "";
    const at = line;
    while (i < src.length) {
      const c = src[i]!;
      if (c === "\\") {
        text += src.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (c === "`") {
        i++;
        push(text, at);
        return;
      }
      if (c === "$" && src[i + 1] === "{") {
        i += 2;
        push(text, at);
        braces.push(depth);
        depth++;
        return;
      }
      if (c === "\n") line++;
      text += c;
      i++;
    }
    push(text, at);
  };
  while (i < src.length) {
    const c = src[i]!;
    const n = src[i + 1];
    if (c === "\n") {
      line++;
      keep(c);
      i++;
    } else if (c === "/" && n === "/") {
      while (i < src.length && src[i] !== "\n") i++;
    } else if (c === "/" && n === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end < 0 ? src.length : end + 2;
      for (let k = i; k < stop; k++) if (src[k] === "\n") line++;
      keep(" ");
      i = stop;
    } else if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      push(src.slice(i + 1, j), line);
      keep('""');
      i = src[j] === c ? j + 1 : j;
    } else if (c === "`") {
      i++;
      flushJsx();
      code = "";
      codeStart.length = 0;
      template();
    } else if (c === "/" && /[(,=:[!&|?{};+\-*%~^]\s*$|^\s*$|\breturn\s*$/.test(code.slice(-20))) {
      // A regex literal: skip it (its text is a pattern, not prose).
      let j = i + 1;
      let cls = false;
      while (j < src.length && src[j] !== "\n" && (cls || src[j] !== "/")) {
        if (src[j] === "\\") j++;
        else if (src[j] === "[") cls = true;
        else if (src[j] === "]") cls = false;
        j++;
      }
      keep("/r/");
      i = j + 1;
    } else if (c === "{") {
      depth++;
      keep(c);
      i++;
    } else if (c === "}") {
      depth--;
      i++;
      if (braces.length && braces[braces.length - 1] === depth) {
        braces.pop();
        flushJsx();
        code = "";
        codeStart.length = 0;
        template();
      } else keep(c);
    } else {
      keep(c);
      i++;
    }
  }
  flushJsx();
  return out;
}

/** Markdown and PHP: line by line, HTML comments and fenced code blocks left out, a MARKER line skipped. */
function lines(src: string): Literal[] {
  const out: Literal[] = [];
  let fenced = false;
  src.split("\n").forEach((text, k) => {
    if (/^\s*```/.test(text)) fenced = !fenced;
    else if (!fenced && !text.includes(MARKER)) out.push({ line: k + 1, text: text.replace(/<!--.*?-->/g, "") });
  });
  return out;
}

/** The flagged word with some text around it, on one line. */
function around(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  const at = Math.max(0, t.search(WORD) >= 0 ? t.search(WORD) : t.search(LIBRARY));
  return (at > 50 ? "…" : "") + t.slice(Math.max(0, at - 50), at + 60) + (at + 60 < t.length ? "…" : "");
}

const files = [...SOURCES.flatMap((s) => walk(s.dir, s.ext)), ...MARKDOWN];
/** Every flagged literal, per file, as `line: text`. */
const now: Record<string, string[]> = {};
for (const file of files) {
  const src = fs.readFileSync(path.join(root, file), "utf8");
  const found = /\.(md|php)$/.test(file) ? lines(src) : literals(src, file.endsWith(".tsx"));
  const hits = found
    .filter((l) => flagged(l.text))
    .filter((l) => !ALLOW.some((a) => a.file.test(file) && (a.match === undefined || l.text.includes(a.match))))
    .map((l) => `${file}:${l.line}: ${around(l.text)}`);
  if (hits.length) now[file] = hits;
}
const counts = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, v.length]));

describe("product vocabulary", () => {
  it("the scanner reads strings, templates and JSX text, not comments or tokens", () => {
    const src = `// a widget\n/* the Library */\nconst a = "Add a widget";\nconst b = \`New \${x ? "widget.list" : y} widgets here\`;\nconst c = <p title="ok">Open the Library</p>;\nconst d = "~/Library/Logs";\nconst e = /widgets? are/;\n`;
    const got = literals(src, true).filter((l) => flagged(l.text)).map((l) => `${l.line}: ${l.text.trim()}`);
    expect(got).toEqual(["3: Add a widget", "4: widgets here", "5: Open the Library"]);
  });

  it("found the sources", () => {
    expect(files.length).toBeGreaterThan(200);
    expect(files).toContain("apps/desktop/src/shared/commands.ts");
  });

  if (process.env.UPDATE_VOCABULARY_DEBT) {
    it("writes vocabulary-debt.json", () => {
      fs.writeFileSync(BASELINE, JSON.stringify(counts, null, 2) + "\n");
    });
    return;
  }

  const base: Record<string, number> = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, "utf8")) : {};

  it('no user-facing string says "widget" or "Library" (docs/63: say window, Settings → Plugins, Settings → Appearance)', () => {
    const over = Object.entries(now)
      .filter(([k, v]) => v.length > (base[k] ?? 0))
      .map(([k, v]) => `${v.length} in ${k}, ${base[k] ?? 0} allowed:\n    ${v.join("\n    ")}`);
    expect(over, over.join("\n")).toEqual([]);
  });

  it("vocabulary-debt.json is no higher than the tree (pnpm vocabulary-debt locks in what got better)", () => {
    const under = Object.entries(base)
      .filter(([k, n]) => n > (counts[k] ?? 0))
      .map(([k, n]) => `${k}: went from ${n} to ${counts[k] ?? 0}`);
    expect(under, `Run pnpm vocabulary-debt to lower the baseline:\n${under.join("\n")}`).toEqual([]);
  });
});
