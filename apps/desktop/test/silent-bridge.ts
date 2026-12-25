// lib/bridge.ts for tests that only need the renderer's modules to load: nothing answers, and
// there is no direct way to a PTY host (windows/terminal/paths.ts takes `host` apart on import).
const silent = () => new Promise<never>(() => {});
const host = { ready: async () => false, onStatus() {}, onEvent() {}, follow() {}, write: () => false, snapshot: silent };
export const cmd = new Proxy({ host } as Record<string | symbol, unknown>, { get: (known, key) => known[key] ?? silent });
