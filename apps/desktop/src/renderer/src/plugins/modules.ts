// The modules a plugin's view half imports from the app instead of bundling them: one React,
// one kit, the app's. A plugin's bundle keeps these imports bare ("react", "@cmd/api/ui"); the
// import map in renderer/index.html sends each to a shim module at cmd-plugin://host/<file>,
// which re-exports the app's own module from a global the app fills before it imports any
// plugin (host.ts). Here only names and the shims' text, so a test can check the import map.

/** Every bare import a plugin's view half may leave to the app, and the shim file it resolves to. */
export const HOST_MODULES = {
  "@cmd/api/view": "api-view.js",
  "@cmd/api/react": "api-react.js",
  "@cmd/api/ui": "api-ui.js",
  "@cmd/api/tokens": "api-tokens.js",
  react: "react.js",
  "react/jsx-runtime": "react-jsx-runtime.js",
  "react-dom": "react-dom.js",
  "react-dom/client": "react-dom-client.js",
} as const;

export type HostModule = keyof typeof HOST_MODULES;

/** Where the shims are served (main/plugins.ts). */
export const HOST_URL = "cmd-plugin://host/";

/** The global the app puts its modules on, by specifier. */
export const HOST_GLOBAL = "__cmdPluginHost";

/** The import map renderer/index.html carries, exactly (a test compares them, and its CSP hash). */
export function importMap(): { imports: Record<string, string> } {
  return { imports: Object.fromEntries(Object.entries(HOST_MODULES).map(([spec, file]) => [spec, HOST_URL + file])) };
}

const IDENT = /^[A-Za-z_$][\w$]*$/;
const RESERVED = new Set(["default", "__esModule", "await", "break", "case", "catch", "class", "const", "continue", "debugger", "delete", "do", "else", "enum", "export", "extends", "false", "finally", "for", "function", "if", "import", "in", "instanceof", "new", "null", "return", "super", "switch", "this", "throw", "true", "try", "typeof", "var", "void", "while", "with", "yield", "let", "static", "implements", "interface", "package", "private", "protected", "public"]);

/**
 * A shim module's text: the module's every named export, and its default (a CommonJS module's
 * namespace, React's, has one; an ES module's namespace is its own default).
 */
export function shimSource(spec: string, names: readonly string[]): string {
  const own = names.filter((n) => IDENT.test(n) && !RESERVED.has(n)).sort();
  const m = `globalThis[${JSON.stringify(HOST_GLOBAL)}][${JSON.stringify(spec)}]`;
  return [
    `// ${spec}, from cmd (renderer/src/plugins/host.ts).`,
    `const m = ${m};`,
    `if (!m) throw new Error(${JSON.stringify(`cmd: ${spec} isn't available here`)});`,
    `export default "default" in m ? m.default : m;`,
    ...(own.length ? [`export const { ${own.join(", ")} } = m;`] : []),
    "",
  ].join("\n");
}

/** Every shim, by file name, for these modules (what main serves at cmd-plugin://host/). */
export function shimSources(modules: Record<HostModule, object>): Record<string, string> {
  return Object.fromEntries((Object.keys(HOST_MODULES) as HostModule[]).map((spec) => [HOST_MODULES[spec], shimSource(spec, Object.keys(modules[spec]))]));
}
