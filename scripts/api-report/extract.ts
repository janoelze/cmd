// The public surface of @cmd/api, read with the TypeScript compiler: each entry's exports
// (re-exports resolved), each with its kind, a printed signature and its members, as a tree
// of Items that report.ts writes to packages/api/api-report.md and compares. Types are
// printed as written (comments dropped, whitespace collapsed); an object type written
// inline as a member, a parameter or a return value is expanded into members of its own,
// so adding to it is one more line rather than a changed one.

import path from "node:path";
import ts from "typescript";

/** One line of the report: an export, or a member of one (its members in `children`). */
export interface Item {
  /** Before the key: an export's kind ("interface ", "type ", "function ", "const ", "component ", "re-export "), a member's "readonly ". */
  prefix: string;
  /** The export's name; a member's name, `[key: string]` (index), `(name)` (a parameter's inline type), `(return)`, `(call)`. */
  key: string;
  optional: boolean;
  /** The rest of the line: `: type`, `(params): ret`, `<T> = type`, ` from "@cmd/api"`. */
  sig: string;
  /** Its JSDoc `@since`, as written; null without one. */
  since: string | null;
  children: Item[];
}

export interface EntrySurface {
  /** "@cmd/api", "@cmd/api/view", … */
  entry: string;
  items: Item[];
}

type Decl = ts.InterfaceDeclaration | ts.TypeAliasDeclaration | ts.FunctionDeclaration | ts.VariableDeclaration;
const isDecl = (n: ts.Node): n is Decl => ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n) || ts.isFunctionDeclaration(n) || ts.isVariableDeclaration(n);

/**
 * The surface of each entry. `entries`: the package's export paths ("@cmd/api/view") and
 * their files, in the order they are reported (a re-export of what an earlier entry exports
 * is reported as a reference to it).
 */
export function extract(program: ts.Program, entries: { entry: string; file: string }[]): EntrySurface[] {
  const checker = program.getTypeChecker();
  const dir = path.dirname(path.resolve(entries[0]!.file)) + path.sep;
  const own = (n: ts.Node) => path.resolve(n.getSourceFile().fileName).startsWith(dir);
  const printer = ts.createPrinter({ removeComments: true, omitTrailingSemicolon: true });
  const text = (n: ts.Node) => printer.printNode(ts.EmitHint.Unspecified, n, n.getSourceFile()).replace(/\s+/g, " ").trim();
  const typeText = (t: ts.Type) => checker.typeToString(t, undefined, ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope);

  const target = (s: ts.Symbol | undefined) => (s && s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s);
  const declOf = (s: ts.Symbol | undefined): Decl | undefined => {
    const d = target(s)?.declarations?.find(isDecl);
    return d && own(d) ? d : undefined;
  };
  // ── exports ─────────────────────────────────────────────
  interface Export {
    name: string;
    decl: Decl;
    /** The earlier entry it is re-exported from. */
    from?: string;
    fromName?: string;
  }
  const seen = new Map<Decl, { entry: string; name: string }>();
  const lists = entries.map(({ entry, file }) => {
    const sf = program.getSourceFile(file);
    if (!sf) throw new Error(`api-report: ${file} is not in the program`);
    const mod = checker.getSymbolAtLocation(sf);
    const out: Export[] = [];
    for (const sym of mod ? checker.getExportsOfModule(mod) : []) {
      const decl = declOf(sym);
      if (!decl) throw new Error(`api-report: ${entry} exports ${sym.name}, which isn't declared in ${dir} (or isn't an interface, type, function or const)`);
      const first = seen.get(decl);
      if (first) out.push({ name: sym.name, decl, from: first.entry, fromName: first.name });
      else out.push({ name: sym.name, decl });
    }
    // Seen after the whole entry: within one entry nothing is a re-export of itself.
    for (const e of out) if (!seen.has(e.decl)) seen.set(e.decl, { entry, name: e.name });
    return out.sort((a, b) => cmp(a.name, b.name));
  });

  // ── items ───────────────────────────────────────────────
  const sinceOf = (n: ts.Node): string | null => {
    const tag = ts.getJSDocTags(n).find((t) => t.tagName.text === "since");
    return tag ? (ts.getTextOfJSDocComment(tag.comment) ?? "").trim() : null;
  };
  const keyOf = (name: ts.PropertyName | ts.BindingName): string =>
    ts.isIdentifier(name) || ts.isPrivateIdentifier(name) ? name.text : ts.isStringLiteral(name) || ts.isNumericLiteral(name) ? JSON.stringify(name.text) : text(name);
  const isReadonly = (n: ts.Node) => !!ts.canHaveModifiers(n) && !!ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.ReadonlyKeyword);
  const sorted = (items: Item[]) => items.sort((a, b) => cmp(a.key, b.key));
  const literal = (key: string, members: ts.NodeArray<ts.TypeElement>): Item => ({ prefix: "", key, optional: false, sig: ": {…}", since: null, children: membersOf(members) });

  function membersOf(ms: ts.NodeArray<ts.TypeElement>): Item[] {
    return sorted(ms.map(member));
  }

  function member(m: ts.TypeElement): Item {
    const base = { prefix: isReadonly(m) ? "readonly " : "", optional: !!m.questionToken, since: sinceOf(m) };
    if (ts.isPropertySignature(m)) {
      const t = m.type;
      if (t && ts.isTypeLiteralNode(t)) return { ...base, key: keyOf(m.name), sig: ": {…}", children: membersOf(t.members) };
      return { ...base, key: keyOf(m.name), sig: `: ${t ? text(t) : "any"}`, children: [] };
    }
    if (ts.isMethodSignature(m)) return { ...base, key: keyOf(m.name), ...signature(m) };
    if (ts.isIndexSignatureDeclaration(m)) return { ...base, key: `[${m.parameters.map(text).join(", ")}]`, sig: `: ${text(m.type)}`, children: [] };
    if (ts.isCallSignatureDeclaration(m)) return { ...base, key: "(call)", ...signature(m) };
    if (ts.isConstructSignatureDeclaration(m)) return { ...base, key: "(new)", ...signature(m) };
    return { ...base, key: `(${ts.SyntaxKind[m.kind]})`, sig: `: ${text(m)}`, children: [] };
  }

  /** `<T>(a: A, b?: {…}): R`, with each inline object type (a parameter's, the return's) as a member of its own. */
  function signature(s: ts.SignatureDeclarationBase): { sig: string; children: Item[] } {
    const children: Item[] = [];
    const tps = s.typeParameters?.length ? `<${s.typeParameters.map(text).join(", ")}>` : "";
    const params = s.parameters.map((p) => {
      const name = p.name.getText();
      const head = `${p.dotDotDotToken ? "..." : ""}${name}${p.questionToken || p.initializer ? "?" : ""}`;
      if (p.type && ts.isTypeLiteralNode(p.type)) {
        children.push(literal(`(${name})`, p.type.members));
        return `${head}: {…}`;
      }
      return `${head}: ${p.type ? text(p.type) : typeText(checker.getTypeAtLocation(p))}`;
    });
    let ret: string;
    if (s.type && ts.isTypeLiteralNode(s.type)) {
      children.push(literal("(return)", s.type.members));
      ret = "{…}";
    } else if (s.type) ret = text(s.type);
    else {
      const sig = checker.getSignatureFromDeclaration(s as ts.SignatureDeclaration);
      ret = sig ? typeText(checker.getReturnTypeOfSignature(sig)) : "any";
    }
    return { sig: `${tps}(${params.join(", ")}): ${ret}`, children: sorted(children) };
  }

  function item(e: Export): Item {
    const d = e.decl;
    const since = sinceOf(d);
    if (e.from) return { prefix: "re-export ", key: e.name, optional: false, sig: ` from "${e.from}"${e.fromName !== e.name ? ` as ${e.fromName}` : ""}`, since: null, children: [] };
    if (ts.isInterfaceDeclaration(d)) {
      const tps = d.typeParameters?.length ? `<${d.typeParameters.map(text).join(", ")}>` : "";
      const heritage = (d.heritageClauses ?? []).map((h) => ` ${text(h)}`).join("");
      return { prefix: "interface ", key: e.name, optional: false, sig: tps + heritage, since, children: membersOf(d.members) };
    }
    if (ts.isTypeAliasDeclaration(d)) {
      const tps = d.typeParameters?.length ? `<${d.typeParameters.map(text).join(", ")}>` : "";
      if (ts.isTypeLiteralNode(d.type)) return { prefix: "type ", key: e.name, optional: false, sig: `${tps} = {…}`, since, children: membersOf(d.type.members) };
      return { prefix: "type ", key: e.name, optional: false, sig: `${tps} = ${text(d.type)}`, since, children: [] };
    }
    if (ts.isFunctionDeclaration(d)) return { prefix: "function ", key: e.name, optional: false, ...signature(d), since };
    // A const.
    const t = checker.getTypeAtLocation(d);
    const calls = t.getCallSignatures();
    if (/^[A-Z]/.test(e.name) && calls.length === 1) {
      // A component: its props (what it renders is React's business: @types/react words it differently by version).
      const sig = calls[0]!;
      const tps = sig.typeParameters?.length ? `<${sig.typeParameters.map((tp) => checker.typeParameterToDeclaration(tp, undefined, ts.NodeBuilderFlags.NoTruncation)).map((n) => (n ? printer.printNode(ts.EmitHint.Unspecified, n, d.getSourceFile()) : "?")).join(", ")}>` : "";
      const params = sig.parameters.map((p) => `${p.name}: ${typeText(checker.getTypeOfSymbol(p))}`).join(", ");
      return { prefix: "component ", key: e.name, optional: false, sig: `${tps}(${params})`, since, children: [] };
    }
    if (d.type) {
      if (ts.isTypeLiteralNode(d.type)) return { prefix: "const ", key: e.name, optional: false, sig: ": {…}", since, children: membersOf(d.type.members) };
      return { prefix: "const ", key: e.name, optional: false, sig: `: ${text(d.type)}`, since, children: [] };
    }
    const init = d.initializer && ts.isAsExpression(d.initializer) ? d.initializer.expression : d.initializer;
    if (init && ts.isObjectLiteralExpression(init)) {
      // An object of values (TOKENS): its keys and their types, literals widened (a token's description is not its type).
      const ro = init !== d.initializer; // `as const`
      const children = t.getProperties().map((p) => ({
        prefix: ro ? "readonly " : "",
        key: /^[A-Za-z_$][\w$]*$/.test(p.name) ? p.name : JSON.stringify(p.name),
        optional: !!(p.flags & ts.SymbolFlags.Optional),
        sig: `: ${typeText(checker.getBaseTypeOfLiteralType(checker.getTypeOfSymbol(p)))}`,
        since: null,
        children: [],
      }));
      return { prefix: "const ", key: e.name, optional: false, sig: ": {…}", since, children: sorted(children) };
    }
    return { prefix: "const ", key: e.name, optional: false, sig: `: ${typeText(checker.getBaseTypeOfLiteralType(t))}`, since, children: [] };
  }

  return entries.map(({ entry }, i) => ({ entry, items: lists[i]!.map(item) }));
}

/** Code-unit order: the same on every machine and locale. */
export const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** A program over in-memory files (absolute paths), without lib files: for the classifier's tests. */
export function virtualProgram(files: Record<string, string>): ts.Program {
  const options: ts.CompilerOptions = { noLib: true, types: [], strict: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, allowImportingTsExtensions: true, noEmit: true };
  const host = ts.createCompilerHost(options, true);
  host.getSourceFile = (name, lang) => (name in files ? ts.createSourceFile(name, files[name]!, lang, true) : undefined);
  host.fileExists = (name) => name in files;
  host.readFile = (name) => files[name];
  host.getCurrentDirectory = () => "/";
  return ts.createProgram(Object.keys(files), options, host);
}
