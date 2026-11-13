// The public surface of @cmd/api, read with the TypeScript compiler: each entry's exports
// (re-exports resolved), each with its kind, a printed signature and its members, as a tree
// of Items that report.ts writes to packages/api/api-report.md and compares. Types are
// printed as written (comments dropped, whitespace collapsed); an object type written
// inline as a member, a parameter or a return value is expanded into members of its own,
// so adding to it is one more line rather than a changed one.
//
// Each export also gets its polarity: "out" when only cmd makes its values (a plugin reads
// them: adding a member is safe), "in" when a plugin makes them (adding a required member
// breaks plugins; a wider union is safe), "in/out" for both. It follows every exported
// value (functions, consts, components) through parameters (flipped), returns and members,
// and type arguments by how each generic uses them; types nothing reaches count as in/out.

import path from "node:path";
import ts from "typescript";

export type Pol = "in" | "out" | "in/out";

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
  /** Exports only: who makes its values. */
  pol?: Pol;
  /** Exports only, when it differs from `pol`: who makes its names (`keyof` it is in other places than it is). */
  keyPol?: Pol;
  children: Item[];
}

export interface EntrySurface {
  /** "@cmd/api", "@cmd/api/view", … */
  entry: string;
  items: Item[];
}

const OUT = 1;
const IN = 2;
const BOTH = 3;
const flip = (p: number) => (p & OUT ? IN : 0) | (p & IN ? OUT : 0);
/** A type argument's polarity: the reference's, kept where the generic uses it as itself (OUT), flipped where it takes it (IN). */
const compose = (p: number, v: number) => (v & OUT ? p : 0) | (v & IN ? flip(p) : 0);
const POL: Record<number, Pol> = { 1: "out", 2: "in", 3: "in/out" };

/** Generics from outside the API by name: how each type argument is used. Any other: both ways. */
const EXTERNAL: Record<string, number[]> = {
  Promise: [OUT],
  PromiseLike: [OUT],
  Array: [OUT],
  ReadonlyArray: [OUT],
  Iterable: [OUT],
  Readonly: [OUT],
  Partial: [OUT],
  Required: [OUT],
  Record: [BOTH, OUT],
  Omit: [OUT, BOTH],
  Pick: [OUT, BOTH],
  FC: [IN],
  FunctionComponent: [IN],
  ComponentType: [IN],
};

type Decl = ts.InterfaceDeclaration | ts.TypeAliasDeclaration | ts.FunctionDeclaration | ts.VariableDeclaration;
const isDecl = (n: ts.Node): n is Decl => ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n) || ts.isFunctionDeclaration(n) || ts.isVariableDeclaration(n);

export interface ExtractOptions {
  /** Types only cmd implements, whatever positions they appear in (a plugin is handed them, never makes one): always "out". */
  sealed?: Iterable<string>;
  /**
   * Types whose set of names is open: cmd may add one in a minor (an app event), and plugins
   * must ignore names they don't know (said in each one's JSDoc). Their names count as "out"
   * even where `keyof` hands them to plugins, so a new one is an addition, not a break.
   */
  open?: Iterable<string>;
}

/**
 * The surface of each entry. `entries`: the package's export paths ("@cmd/api/view") and
 * their files, in the order they are reported (a re-export of what an earlier entry exports
 * is reported as a reference to it).
 */
export function extract(program: ts.Program, entries: { entry: string; file: string }[], options: ExtractOptions = {}): EntrySurface[] {
  const checker = program.getTypeChecker();
  const sealed = new Set(options.sealed ?? []);
  const open = new Set(options.open ?? []);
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
  const nameOf = (d: Decl) => (d.name && ts.isIdentifier(d.name) ? d.name.text : "");

  // ── polarity ────────────────────────────────────────────
  const pols = new Map<Decl, number>();
  const variances = new Map<Decl, number[]>();

  const mark = (d: Decl, pol: number) => {
    if (sealed.has(nameOf(d))) pol = OUT;
    const cur = pols.get(d) ?? 0;
    const add = pol & ~cur;
    if (!add) return;
    pols.set(d, cur | add);
    walkDecl(d, add, null);
  };

  /** Who makes a declaration's names (through `keyof`), where that differs from who makes its values. */
  const keyPols = new Map<Decl, number>();
  const markKeys = (d: Decl, pol: number) => void keyPols.set(d, (keyPols.get(d) ?? 0) | (sealed.has(nameOf(d)) || open.has(nameOf(d)) ? OUT : pol));

  /** How a generic uses each of its type parameters, as polarities relative to its own. */
  const variance = (d: Decl): number[] => {
    const tps = "typeParameters" in d ? d.typeParameters : undefined;
    if (!tps?.length) return [];
    const known = variances.get(d);
    if (known) return known;
    variances.set(d, tps.map(() => BOTH)); // while it is worked out (a recursive generic)
    const env = new Map<ts.Symbol, number>(tps.map((tp) => [checker.getSymbolAtLocation(tp.name)!, 0]));
    walkDecl(d, OUT, env);
    const v = [...env.values()];
    variances.set(d, v);
    return v;
  };

  /** Walks a declaration at `pol`: marks the API's types it reaches, or (with `env`) records where its type parameters are used. */
  function walkDecl(d: Decl, pol: number, env: Map<ts.Symbol, number> | null) {
    if (ts.isInterfaceDeclaration(d)) {
      for (const h of d.heritageClauses ?? []) for (const t of h.types) walk(t, pol, env);
      for (const m of d.members) walk(m, pol, env);
    } else if (ts.isTypeAliasDeclaration(d)) walk(d.type, pol, env);
    else if (ts.isFunctionDeclaration(d)) walkSignature(d, pol, env);
    else if (d.type) walk(d.type, pol, env);
    else if (!env) walkType(checker.getTypeAtLocation(d), pol, 0);
  }

  function walkSignature(s: ts.SignatureDeclarationBase, pol: number, env: Map<ts.Symbol, number> | null) {
    // The caller picks a type argument within its constraint: the constraint is taken.
    for (const tp of s.typeParameters ?? []) walk(tp.constraint, flip(pol), env);
    for (const p of s.parameters) walk(p.type, flip(pol), env);
    walk(s.type, pol, env);
  }

  function walk(n: ts.Node | undefined, pol: number, env: Map<ts.Symbol, number> | null): void {
    if (!n || !pol) return;
    if (ts.isFunctionTypeNode(n) || ts.isConstructorTypeNode(n) || ts.isMethodSignature(n) || ts.isCallSignatureDeclaration(n) || ts.isConstructSignatureDeclaration(n)) return walkSignature(n, pol, env);
    if (ts.isPropertySignature(n)) return walk(n.type, pol, env);
    if (ts.isTypeOperatorNode(n) && n.operator === ts.SyntaxKind.KeyOfKeyword) {
      // `keyof X`: X's names, not its values. More names: a wider union, so the names go the other way.
      const x = ts.isTypeQueryNode(n.type) ? n.type.exprName : ts.isTypeReferenceNode(n.type) ? n.type.typeName : null;
      const d = x ? declOf(checker.getSymbolAtLocation(ts.isQualifiedName(x) ? x.right : x)) : undefined;
      if (!d) return walk(n.type, BOTH, env);
      if (!env) markKeys(d, flip(pol));
      if (ts.isTypeReferenceNode(n.type)) for (const a of n.type.typeArguments ?? []) walk(a, BOTH, env);
      return;
    }
    if (ts.isTypeOperatorNode(n)) return walk(n.type, pol, env);
    if (ts.isTypeQueryNode(n)) {
      const d = declOf(checker.getSymbolAtLocation(n.exprName));
      if (d && !env) mark(d, pol);
      return;
    }
    if (ts.isTypeReferenceNode(n) || ts.isExpressionWithTypeArguments(n)) {
      const name = ts.isTypeReferenceNode(n) ? n.typeName : n.expression;
      const s = target(checker.getSymbolAtLocation(ts.isQualifiedName(name) ? name.right : name));
      if (s && env?.has(s)) return void env.set(s, env.get(s)! | pol);
      const d = declOf(s);
      if (d && !env) mark(d, pol);
      const v = d ? variance(d) : (EXTERNAL[s?.name ?? ""] ?? []);
      (n.typeArguments ?? []).forEach((a, i) => walk(a, compose(pol, v[i] ?? BOTH), env));
      // A type argument left out is its default (`Plugin` is `Plugin<PluginContext>`).
      const tps = d && "typeParameters" in d ? (d.typeParameters ?? []) : [];
      tps.forEach((tp, i) => i >= (n.typeArguments?.length ?? 0) && walk(tp.default, compose(pol, v[i] ?? BOTH), env));
      return;
    }
    if (ts.isIndexedAccessTypeNode(n)) {
      walk(n.objectType, pol, env);
      return walk(n.indexType, BOTH, env);
    }
    if (ts.isConditionalTypeNode(n) || ts.isMappedTypeNode(n)) return void ts.forEachChild(n, (c) => walk(c, BOTH, env));
    ts.forEachChild(n, (c) => walk(c, pol, env));
  }

  /** A value's type without a written annotation (a component made by a call): through its call signatures. */
  function walkType(t: ts.Type, pol: number, depth: number) {
    if (depth > 4) return;
    const d = declOf(t.aliasSymbol) ?? declOf(t.getSymbol());
    if (d) return mark(d, pol);
    if (t.isUnionOrIntersection()) for (const u of t.types) walkType(u, pol, depth + 1);
    for (const sig of t.getCallSignatures()) {
      for (const p of sig.parameters) walkType(checker.getTypeOfSymbol(p), flip(pol), depth + 1);
      walkType(sig.getReturnType(), pol, depth + 1);
    }
  }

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

  const all = lists.flat();
  for (const e of all) if (ts.isFunctionDeclaration(e.decl) || ts.isVariableDeclaration(e.decl)) mark(e.decl, OUT);
  // What cmd hands plugins is reached from its sealed types; what is still unreached counts both ways.
  for (const e of all) if (sealed.has(nameOf(e.decl))) mark(e.decl, OUT);
  for (const e of all) if (!pols.has(e.decl)) mark(e.decl, BOTH);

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
    const pol = POL[pols.get(d) ?? BOTH]!;
    const keys = (keyPols.get(d) ?? 0) & ~(pols.get(d) ?? 0) ? { keyPol: POL[(keyPols.get(d) ?? 0) | (pols.get(d) ?? 0)]! } : {};
    if (e.from) return { prefix: "re-export ", key: e.name, optional: false, sig: ` from "${e.from}"${e.fromName !== e.name ? ` as ${e.fromName}` : ""}`, since: null, children: [] };
    if (ts.isInterfaceDeclaration(d)) {
      const tps = d.typeParameters?.length ? `<${d.typeParameters.map(text).join(", ")}>` : "";
      const heritage = (d.heritageClauses ?? []).map((h) => ` ${text(h)}`).join("");
      return { prefix: "interface ", key: e.name, optional: false, sig: tps + heritage, since, pol, ...keys, children: membersOf(d.members) };
    }
    if (ts.isTypeAliasDeclaration(d)) {
      const tps = d.typeParameters?.length ? `<${d.typeParameters.map(text).join(", ")}>` : "";
      if (ts.isTypeLiteralNode(d.type)) return { prefix: "type ", key: e.name, optional: false, sig: `${tps} = {…}`, since, pol, ...keys, children: membersOf(d.type.members) };
      return { prefix: "type ", key: e.name, optional: false, sig: `${tps} = ${text(d.type)}`, since, pol, children: [] };
    }
    if (ts.isFunctionDeclaration(d)) return { prefix: "function ", key: e.name, optional: false, ...signature(d), since, pol };
    // A const.
    const t = checker.getTypeAtLocation(d);
    const calls = t.getCallSignatures();
    if (/^[A-Z]/.test(e.name) && calls.length === 1) {
      // A component: its props (what it renders is React's business: @types/react words it differently by version).
      const sig = calls[0]!;
      const tps = sig.typeParameters?.length ? `<${sig.typeParameters.map((tp) => checker.typeParameterToDeclaration(tp, undefined, ts.NodeBuilderFlags.NoTruncation)).map((n) => (n ? printer.printNode(ts.EmitHint.Unspecified, n, d.getSourceFile()) : "?")).join(", ")}>` : "";
      const params = sig.parameters.map((p) => `${p.name}: ${typeText(checker.getTypeOfSymbol(p))}`).join(", ");
      return { prefix: "component ", key: e.name, optional: false, sig: `${tps}(${params})`, since, pol, children: [] };
    }
    if (d.type) {
      if (ts.isTypeLiteralNode(d.type)) return { prefix: "const ", key: e.name, optional: false, sig: ": {…}", since, pol, children: membersOf(d.type.members) };
      return { prefix: "const ", key: e.name, optional: false, sig: `: ${text(d.type)}`, since, pol, children: [] };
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
      return { prefix: "const ", key: e.name, optional: false, sig: ": {…}", since, pol, ...keys, children: sorted(children) };
    }
    return { prefix: "const ", key: e.name, optional: false, sig: `: ${typeText(checker.getBaseTypeOfLiteralType(t))}`, since, pol, children: [] };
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
