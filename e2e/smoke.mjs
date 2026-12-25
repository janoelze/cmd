// Launches the built app against an isolated core, drives it through the real
// menu bar (E2E_SHOTS=1: screenshots each step). usage: pnpm e2e [--only name,name]
// E2E_SCREEN=ci runs it as on CI's smaller screen (e2e/screen.mjs); E2E_CPU_THROTTLE=12
// slows the app window's CPU that many times, as on CI's slow runner.
// Each section is a scenario: a failure saves failed-<name>.png, and the run goes on
// with the next (skipping those that need it) and lists every failure at the end.
// --only runs the named scenarios (a part of the name will do) and what they need.
// Pages run with Reduce Motion, so glides and fades end at once and checks don't
// wait out animations (no check here is about motion: e2e/motion.mjs and the kit's
// Dialog test measure that). E2E_MOTION=1 keeps real motion.
// --packaged (pnpm e2e:packaged) drives the packaged app in apps/desktop/dist, copied out
// of the checkout as users run it (e2e/packaged-app.mjs), instead of the build in out/.
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import http from "node:http";
import { _electron as electron } from "playwright";
import { connect } from "../packages/protocol/src/node.ts";
import { corePid, stopCore } from "../scripts/stop-core.mjs";
import { mainCrashes, packagedApp } from "./packaged-app.mjs";
import { fitScreen, screenEnv } from "./screen.mjs";

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const only = arg("--only")?.split(",").filter(Boolean) ?? null;
// --shards N runs the scenarios in N apps at once, each its own run of this script
// (--shard i/N) with its own CMD_HOME (.cmd-dev/e2e-<i>); scenarios a shard's need run there too.
const shards = Number(arg("--shards") ?? process.env.E2E_SHARDS ?? 1);
const shard = arg("--shard")?.split("/").map(Number) ?? null;

const root = path.resolve(import.meta.dirname, "..");
// The packaged app's executable (E2E_APP, which shards inherit), else the source build.
if (process.argv.includes("--packaged") && !process.env.E2E_APP) {
  const packaged = packagedApp();
  process.env.E2E_APP = packaged.exe;
  process.on("exit", () => packaged.remove());
  console.log(`packaged app: ${packaged.exe}`);
}
const packagedExe = process.env.E2E_APP;
const shots = path.join(root, ".cmd-dev", "shots");
if (!shard) {
  fs.mkdirSync(shots, { recursive: true });
  for (const f of fs.readdirSync(shots)) if (/^(failed|hung)/.test(f)) fs.rmSync(path.join(shots, f)); // the last run's
}
// How long each scenario took in the last runs here (each run adds its own), to deal shards by.
const timesFile = path.join(root, ".cmd-dev", "scenario-times.json");
const readTimes = () => {
  try {
    return JSON.parse(fs.readFileSync(timesFile, "utf8"));
  } catch {
    return {};
  }
};
if (shards > 1 && !shard && !only) {
  const { spawn } = await import("node:child_process");
  // Read once here, so every shard deals the same way.
  const measured = readTimes();
  const t0 = Date.now();
  // Each shard's output in one piece when it ends, not interleaved; then every failure.
  const runs = await Promise.all(Array.from({ length: shards }, (_, i) => new Promise((resolve) => {
    const child = spawn(process.execPath, [import.meta.filename, "--shard", `${i + 1}/${shards}`], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, E2E_COSTS: JSON.stringify(measured) } });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("exit", (code) => {
      console.log(`\n━━ shard ${i + 1}/${shards} (${((Date.now() - t0) / 1000).toFixed(1)} s) ━━\n${out.trimEnd()}`);
      resolve({ code, out });
    });
  })));
  const failed = runs.flatMap((r) => r.out.split("\n").filter((l) => /^ {2}✗ /.test(l)));
  const broken = runs.filter((r) => r.code && !r.out.includes("  ✗ ")).length; // ended without a report
  console.log(`\n${shards} shards in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${failed.length || broken ? `${failed.length} failed${broken ? `, ${broken} shard(s) crashed` : ""}` : "all checks passed"}`);
  for (const l of failed) console.log(l);
  process.exit(runs.some((r) => r.code) ? 1 : 0);
}
const home = path.join(root, ".cmd-dev", shard ? `e2e-${shard[0]}` : "e2e");
// The app starts a detached core (and PTY host) that outlive it. Stop the last
// run's before wiping its state (or they're orphaned), and this run's on any exit, pass or fail.
await stopCore(home, { terminals: true });
process.on("exit", () => {
  for (const pid of [corePid(home), corePid(home, "ptyhost")]) {
    try {
      if (pid) process.kill(pid, "SIGTERM");
    } catch {}
  }
});
fs.rmSync(home, { recursive: true, force: true });
fs.mkdirSync(home, { recursive: true });

// Fixture transcripts (instead of the real ~/.claude) and a harmless agent command.
const transcripts = path.join(home, "transcripts-home");
const project = path.join(transcripts, ".claude", "projects", "-tmp-demo");
fs.mkdirSync(project, { recursive: true });
fs.writeFileSync(
  path.join(project, "e2e-session-1.jsonl"),
  [
    { type: "user", sessionId: "e2e-session-1", cwd: home, timestamp: new Date().toISOString(), message: { role: "user", content: "make the wireguard vpn reconnect automatically" } },
    { type: "assistant", sessionId: "e2e-session-1", message: { role: "assistant", content: [{ type: "text", text: "Added a launchd job that runs wg-quick up on network change." }] } },
    { type: "ai-title", aiTitle: "VPN auto reconnect" },
  ].map((o) => JSON.stringify(o)).join("\n") + "\n",
);
fs.writeFileSync(path.join(home, "settings.json"), JSON.stringify({ "agents.claude.command": "echo claude" }));
// Installed plugins go here, not to ~/.cmd/plugins (the plugin scenarios install and uninstall).
const pluginsHome = path.join(home, "plugins-home");
// And installed themes here, not to ~/.cmd/themes (theme-store).
const themesHome = path.join(home, "themes-home");
// The community index (CMD_PLUGINS_INDEX, read by the core once at start): a file the store scenarios write, then read with refresh.
const indexFile = path.join(home, "community", "index.json");
fs.rmSync(path.dirname(indexFile), { recursive: true, force: true });

// Screenshots of the app at each step, for a person or an agent to look at: E2E_SHOTS=1
// (they take about a fifth of a run). A failure always saves one.
const shot = (page, name) => (process.env.E2E_SHOTS ? page.screenshot({ path: path.join(shots, name) }) : undefined);

const require = createRequire(path.join(root, "apps/desktop/package.json"));
const motion = !!process.env.E2E_MOTION;
const launch = async () => {
  const app = await electron.launch({
    executablePath: packagedExe ?? require("electron"),
    // Fake camera and microphone (not a fake permission prompt): a page's getUserMedia reaches cmd's sheet without real devices.
    args: ["--use-fake-device-for-media-stream", ...(packagedExe ? [] : [path.join(root, "apps/desktop")])],
    env: { ...process.env, CMD_HOME: home, CMD_USAGE_URL: "off", CMD_DEV_KEYS: "off", CMD_NO_SANDBOX: "1", CMD_BACKGROUND: process.env.E2E_VISIBLE ? "" : "1", CMD_MAGIC_UNSANDBOXED: "1", CMD_TRANSCRIPTS_HOME: transcripts, CMD_PLUGINS_HOME: pluginsHome, CMD_THEMES_HOME: themesHome, CMD_PLUGINS_INDEX: pathToFileURL(indexFile).href, ...screenEnv() },
  });
  // Reduce Motion in every page: the app window, Settings, browser pages (webviews are pages
  // here too). Chromium's --force-prefers-reduced-motion doesn't reach Electron's pages.
  const reduce = (p) => (motion ? Promise.resolve() : p.emulateMedia({ reducedMotion: "reduce" }).catch(() => {}));
  app.on("window", reduce);
  const win = await app.firstWindow();
  await reduce(win);
  await fitScreen(app, win);
  if (process.env.E2E_CPU_THROTTLE) await (await win.context().newCDPSession(win)).send("Emulation.setCPUThrottlingRate", { rate: +process.env.E2E_CPU_THROTTLE });
  win.on("pageerror", (e) => console.log("pageerror:", e.message));
  // What the checks stub in main (dialogs, menus, opening links), to put back after a failed scenario.
  await app.evaluate(({ dialog, Menu, shell }) => {
    globalThis.__e2eOriginals = { box: dialog.showMessageBox, save: dialog.showSaveDialog, popup: Menu.prototype.popup, ext: shell.openExternal, path: shell.openPath };
  });
  return { app, win };
};
let { app, win } = await launch();

// Some calls have no timeout (app.close, evaluate waiting on the core) and can hang
// for good, on Windows in particular. A watchdog fails the scenario under way instead,
// naming the last step and saving a screenshot; a second hang, or one outside a
// scenario, ends the run.
let lastStep = "launch";
let lastAt = Date.now();
// E2E_GAPS=ms prints every gap between two steps longer than that: where a run's time goes.
const gaps = +(process.env.E2E_GAPS ?? 0);
const step = (s) => {
  if (gaps && Date.now() - lastAt > gaps) console.log(`  [${Date.now() - lastAt} ms] ${lastStep} → ${s}`);
  lastStep = s;
  lastAt = Date.now();
};
// A wait that runs out its deadline is time lost on every run, even when the check after it
// passes (its condition can never hold, or holds another way): say so, and fail the run.
let current = "(outside a scenario)";
const waitedOut = (what, t0) => {
  const line = `waited out ${((Date.now() - t0) / 1000).toFixed(1)} s for ${what} after: ${lastStep}`;
  console.log(`  [${line}]`);
  failures.push({ scenario: current, error: `${line} (fix the wait, docs/41-testing.md)` });
};
const expired = (what) => { const t0 = Date.now(); return () => waitedOut(what, t0); };
const HANG_MS = 90_000;
let hangs = 0;
let abortScenario = null;
setInterval(async () => {
  if (Date.now() - lastAt < HANG_MS) return;
  console.log(`HUNG: nothing for ${HANG_MS / 1000}s after: ${lastStep}`);
  lastAt = Date.now();
  const within = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r("(no answer in 5s)"), 5000))]);
  const wins = await within(
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({ title: w.getTitle(), visible: w.isVisible() }))),
  ).catch((e) => e.message);
  console.log("electron windows:", JSON.stringify(wins));
  await within(win.screenshot({ path: path.join(shots, "hung.png") })).catch(() => {});
  if (abortScenario && ++hangs < 2) return abortScenario(new Error(`HUNG: nothing for ${HANG_MS / 1000}s after: ${lastStep}`));
  report();
  process.exit(1);
}, 5000).unref();
// A failure outside a scenario (launch, the restart) ends the run: screenshot first, so CI's artifact shows it.
process.on("uncaughtException", async (e) => {
  console.log(e?.stack ?? e);
  console.log(`failed after: ${lastStep}; screenshot in ${path.join(shots, "failed.png")}`);
  const shot = win?.screenshot({ path: path.join(shots, "failed.png") }).catch(() => {});
  await Promise.race([shot, new Promise((r) => setTimeout(r, 5000))]);
  failures.push({ scenario: "(outside a scenario)", error: String(e?.message ?? e) });
  report();
  process.exit(1);
});
// A promise a failed scenario left behind (a waitForEvent it never reached) rejects later: say so, go on.
process.on("unhandledRejection", (e) => console.log(`(a promise left by an earlier step failed: ${String(e?.message ?? e).split("\n")[0]})`));

/**
 * app.close() waits until Electron's stdout/stderr pipes close. On Windows the
 * detached core inherits those handles and keeps running, so wait for Electron
 * itself to exit instead.
 */
const closeApp = async () => {
  const proc = app.process();
  const exited = proc.exitCode !== null ? Promise.resolve() : new Promise((r) => proc.once("exit", r));
  app.close().catch(() => {});
  await exited;
};

const check = (cond, msg) => {
  step(`check "${msg}"`);
  if (!cond) throw new Error(`FAILED: ${msg}`);
  console.log(`ok - ${msg}`);
};

// ── scenarios ──
// Each top-level section runs as scenario(name, fn): a failed check ends that scenario
// (screenshot failed-<name>.png), the run goes on, and a scenario that needs what a failed
// one was to leave behind (its terminals, its windows) is skipped, saying so. In run order,
// each with what it needs; every one needs onboarding (its sheet covers the window).
const SCENARIOS = {
  onboarding: [],
  chrome: [],
  keymap: [],
  terminals: [],
  navigator: ["terminals"],
  grid: ["terminals"],
  palette: [],
  "session-search": [],
  search: [],
  "sidebar-search": [],
  browser: [],
  "blank-browser": [],
  refresh: [],
  inspector: ["browser"],
  "site-permissions": ["browser"],
  approvals: [],
  quick: [],
  osc8: [],
  resync: [],
  files: ["terminals"],
  "files-menus": ["files"],
  text: ["files"],
  markdown: [],
  json: [],
  "window-kinds": ["browser", "files", "text", "markdown"],
  stats: ["terminals"],
  "error-boundary": ["markdown", "terminals"],
  untitled: [],
  embedded: ["browser", "terminals"],
  magic: ["terminals"],
  settings: ["files", "markdown"],
  keybindings: [],
  tabs: ["terminals"],
  "close-idle": ["tabs"],
  reopen: [],
  strip: ["terminals"],
  "text-sideways": [],
  marker: ["terminals"],
  "window-colors": ["marker"],
  sidebars: ["marker"],
  restart: ["marker"],
  "core-status": [],
  "core-stopped": [],
  "core-restarted": [],
  "webgl-pool": [],
  "terminal-follows": [],
  workspaces: [],
  plugins: [],
  "plugin-store": [],
  "theme-store": [],
  "app-window": [],
  workers: [],
};
const failures = [];
const took = {}; // seconds per passed scenario, for scenario-times.json
const outcome = new Map(); // name → "passed" | "failed" | "skipped" | "not run"
// --only: the named scenarios (a part of a name picks each it is in), what they need, and onboarding.
// About how long each scenario takes, in seconds (others: 0.2), to deal the shards evenly when
// no run here has measured them yet (CI); .cmd-dev/scenario-times.json has the last run's.
const COST = { magic: 3.9, strip: 3.1, grid: 2.9, restart: 2.7, embedded: 2.3, settings: 1.9, "site-permissions": 1.3, "core-status": 1.3, untitled: 1.1, osc8: 1.1, onboarding: 0.9, sidebars: 0.8, workspaces: 0.6, text: 0.6, json: 0.6, "files-menus": 0.6, "app-window": 0.6, terminals: 0.5, browser: 0.5, palette: 0.4 };
const wanted = (() => {
  if (!only && !shard) return null;
  const want = new Set();
  const add = (name, set = want) => {
    if (set.has(name)) return;
    set.add(name);
    for (const n of SCENARIOS[name]) add(n, set);
  };
  if (shard) {
    // Longest first, each to the shard it adds the least time to (with what it needs).
    const sets = Array.from({ length: shard[1] }, () => new Set(["onboarding"]));
    const costs = { ...COST, ...JSON.parse(process.env.E2E_COSTS || "{}") };
    const load = (set) => [...set].reduce((t, n) => t + (costs[n] ?? 0.2), 0);
    // browser uses the system clipboard: it and what needs it run in one shard.
    for (const name of Object.keys(SCENARIOS).sort((a, b) => (costs[b] ?? 0.2) - (costs[a] ?? 0.2))) {
      const grown = sets.map((set) => { const g = new Set(set); add(name, g); return g; });
      const browserShard = sets.findIndex((set) => set.has("browser"));
      const i = browserShard >= 0 && grown[browserShard].has("browser") && grown.every((g) => g.has("browser")) // name needs browser
        ? browserShard
        : grown.reduce((best, g, j) => (load(g) < load(grown[best]) ? j : best), 0);
      sets[i] = grown[i];
    }
    for (const n of sets[shard[0] - 1]) want.add(n);
    console.log(`shard ${shard.join("/")}: ${[...want].join(", ")}`);
    return want;
  }
  // A whole name picks that one; a part picks every one it is in.
  for (const o of only) for (const name of Object.keys(SCENARIOS)) if (o in SCENARIOS ? name === o : name.includes(o)) add(name);
  if (!want.size) throw new Error(`--only ${only.join(",")}: no such scenario (${Object.keys(SCENARIOS).join(", ")})`);
  add("onboarding");
  console.log(`only: ${[...want].join(", ")}`);
  return want;
})();
// Scenarios that need a test hook the renderer only installs outside app.asar.
const SOURCE_ONLY = new Set(["resync", "error-boundary", "core-stopped", "core-restarted", "webgl-pool", "terminal-follows"]);
async function scenario(name, fn) {
  const needs = SCENARIOS[name];
  if (!needs) throw new Error(`scenario ${name} isn't listed in SCENARIOS`);
  if (wanted && !wanted.has(name)) return void outcome.set(name, "not run");
  if (packagedExe && SOURCE_ONLY.has(name)) {
    console.log(`skip - ${name} (its test hook isn't in a packaged app)`);
    return void outcome.set(name, "not run");
  }
  const missing = [...needs, ...(name === "onboarding" ? [] : ["onboarding"])].find((n) => outcome.get(n) !== "passed");
  if (missing) {
    console.log(`\n# ${name}\nskipped: needs ${missing}`);
    return void outcome.set(name, "skipped");
  }
  console.log(`\n# ${name}`);
  current = name;
  step(`scenario ${name}`);
  const t0 = Date.now();
  try {
    await Promise.race([fn(), new Promise((_, reject) => (abortScenario = reject))]);
    outcome.set(name, "passed");
    took[name] = Math.round((Date.now() - t0) / 100) / 10;
  } catch (e) {
    outcome.set(name, "failed");
    const error = String(e?.message ?? e);
    failures.push({ scenario: name, error: error.split("\n")[0] });
    console.log(`FAILED in ${name}: ${e?.stack ?? e}`);
    const failedShot = path.join(shots, `failed-${name}.png`);
    await Promise.race([win.screenshot({ path: failedShot }).catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
    console.log(`after: ${lastStep}; screenshot in ${failedShot}`);
    await recover();
  } finally {
    abortScenario = null;
  }
}
// After a failure: let go of keys and buttons, close what's open over the board, put the
// stubs in main back, close other app windows (Settings), so the next scenario starts clean.
async function recover() {
  step("recovering from a failed scenario");
  const within = (p) => Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
  await within(win.mouse.up());
  for (const k of ["Meta", "Shift", "Alt", "Control"]) await within(win.keyboard.up(k));
  await within(app.evaluate(({ dialog, Menu, shell }) => {
    const o = globalThis.__e2eOriginals;
    if (!o) return;
    dialog.showMessageBox = o.box;
    dialog.showSaveDialog = o.save;
    Menu.prototype.popup = o.popup;
    shell.openExternal = o.ext;
    shell.openPath = o.path;
  }));
  for (const p of app.windows()) if (p !== win && /settings\.html/.test(p.url())) await within(p.close());
  for (let i = 0; i < 2; i++) await within(win.keyboard.press("Escape"));
}
function report() {
  const ran = [...outcome].filter(([, o]) => o !== "not run");
  console.log(`\n${ran.filter(([, o]) => o === "passed").length} of ${ran.length} scenarios passed`);
  const skipped = ran.filter(([, o]) => o === "skipped").map(([n]) => n);
  if (skipped.length) console.log(`skipped (needed a failed one): ${skipped.join(", ")}`);
  if (failures.length) {
    console.log(`${failures.length} failed:`);
    for (const f of failures) console.log(`  ✗ ${f.scenario}: ${f.error}`);
  }
}
// Overlays and sidebars play out a fade or slide before they leave the DOM: wait for that, not a fixed time.
const gone = (sel) => win.waitForSelector(sel, { state: "detached", timeout: 5000 }).catch(expired(`${sel} to go`));
// Shortcut checks: the macOS keymap, or its Windows translation (docs/42-windows.md).
const mac = process.platform === "darwin";
const macOnly = (msg) => console.log(`skip - ${msg} (macOS keymap)`);
// Synthetic keys bypass the native menu, so trigger menu items directly.
// The app window counts the commands it receives, so still() knows when the last one landed.
let sentCommands = 0;
const countCommands = () => win.evaluate(() => {
  if (window.__e2eCommands === undefined) (window.__e2eCommands = 0), window.cmd.onCommand(() => window.__e2eCommands++);
  return window.__e2eCommands;
});
const menu = async (id) => {
  step(`menu ${id}`);
  const before = await countCommands().catch(() => null);
  await app.evaluate(({ Menu }, id) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById(id);
    if (!item) throw new Error(`no menu item ${id}`);
    item.click();
  }, id);
  sentCommands = before === null ? 0 : before + 1;
};
const accel = (id) => app.evaluate(({ Menu }, id) => Menu.getApplicationMenu()?.getMenuItemById(id)?.accelerator ?? null, id);
const panes = () => win.evaluate(() => window.cmd.call("pane.list", {}).then((p) => p.length));
// Layout and selection live in the shown workspace's view (docs/11-workspaces.md); these checks run in Home.
const homeView = () => win.evaluate(() => window.cmd.call("workspace.list", {}).then((l) => l.find((s) => s.home).view));
// Windows glide (TileMotion) on a clock that steps at most 34 ms a frame, so on a slow
// machine (CI) a glide takes longer than its 0.38 s. Before measuring the board: wait until
// the last menu command reached the renderer and two frames have painted, then until no
// window, scroll or sidebar has moved for two reads in a row, or 5 s have passed (the check
// then fails on what it reads). With Reduce Motion glides jump, so that is a few frames;
// with real motion (E2E_MOTION) the old fixed `min` wait comes first.
const still = async (min = 300) => {
  if (motion) await win.waitForTimeout(min); // for a glide to start (not a read)
  const t0 = Date.now();
  if (sentCommands) await until(() => countCommands().catch(() => sentCommands), (n) => n >= sentCommands, 2000);
  sentCommands = 0;
  const read = () => win.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))).then(() => win.evaluate(() => JSON.stringify([
    ...[...document.querySelectorAll(".windows-track > .tile, .dock-left, .dock-right")].map((e) => {
      const r = e.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map(Math.round);
    }),
    Math.round(document.querySelector(".windows-scroller")?.scrollLeft ?? 0),
  ])));
  let last = await read();
  for (let same = 0; same < 2 && Date.now() - t0 < 5000; ) {
    await win.waitForTimeout(motion ? 100 : 30); // between two reads of the board (a poll)
    const now = await read();
    same = now === last ? same + 1 : 0;
    last = now;
  }
};
// State the app changes after a command (a write, a save, a re-render) settles later on a slow
// runner (CI): read it every 25 ms until `ok` holds or `ms` pass, and return the last value
// read, so the check after it fails on (and prints) what it saw. Never a fixed wait before a read.
const until = async (read, ok = Boolean, ms = 10_000, attempt = false) => {
  const t0 = Date.now();
  for (;;) {
    const v = await read();
    if (await ok(v)) return v;
    if (Date.now() - t0 > ms) return attempt || waitedOut(`until(${String(ok).slice(0, 80)})`, t0), v;
    await win.waitForTimeout(25); // between two reads (a poll)
  }
};
// One try of a retry loop (`for (let attempt …)`): running out only means trying again.
const tryUntil = (read, ok, ms) => until(read, ok, ms, true);
const countOf = (sel) => win.locator(sel).count();
// Focus is never assumed (it moves asynchronously in Electron): before typing or pressing a
// key, wait until the element that should take it has it. focusIn: inside a window.
const focused = (sel) => until(() => win.evaluate((sel) => !!document.activeElement?.closest(sel), sel), Boolean, 10_000);
const focusIn = (id) => focused(`.tile[data-pane="${id}"]`);
// The window the renderer shows as selected: what a menu command acts on.
const selected = () => win.evaluate(() => document.querySelector(".tile.sel")?.dataset.pane);
// A window the core opened is in the renderer (shown or not: focus mode hides the others).
const tileIn = (id) => win.locator(`.tile[data-pane="${id}"]`).waitFor({ state: "attached", timeout: 10_000 });
const select = async (id) => {
  await win.evaluate((id) => window.__cmdSelect(id), id);
  return until(selected, (s) => s === id);
};
// Windows in visual order (reading order); the DOM keeps a stable creation order.
const visualTiles = async () => {
  const ids = await win.locator(".windows-track > .tile:not([data-hidden])").evaluateAll((els) =>
    els
      .map((e) => ({ id: e.dataset.pane, r: e.getBoundingClientRect() }))
      .sort((a, b) => (Math.abs(a.r.top - b.r.top) > 20 ? a.r.top - b.r.top : a.r.left - b.r.left))
      .map((x) => x.id),
  );
  return ids.map((id) => win.locator(`.tile[data-pane="${id}"]`));
};

await win.waitForSelector(".statusbar .core-status");
// First launch: the onboarding sheet, Welcome then the AI step; without a key only "Set Up Later" moves on.
await scenario("onboarding", async () => {
  await win.waitForSelector(".onboarding");
  check((await win.locator(".onboarding .ui-sheet-header-title").textContent()) === "Welcome to cmd", "a new install opens onboarding at Welcome");
  await win.locator(".onboarding button", { hasText: "Get Started" }).click();
  await win.waitForSelector(".onboarding .ui-sheet-header-title:has-text('Connect an AI provider')");
  await shot(win, "0-onboarding-ai.png");
  const titles = await win.locator(".onboarding .ui-row-name").allTextContents();
  check(titles.includes("Anthropic") && titles.includes("OpenAI") && (await win.locator(".onboarding button", { hasText: "Done" }).isDisabled()), "the AI step lists the providers, and Done waits for a key");
  await win.locator(".onboarding button", { hasText: "Set Up Later" }).click();
  await win.waitForSelector(".onboarding", { state: "detached" });
  const onboardingFile = path.join(home, "ui", "onboarding.json");
  const seen = await until(() => (fs.existsSync(onboardingFile) ? JSON.parse(fs.readFileSync(onboardingFile, "utf8")).seen.join() : ""), (s) => s === "welcome,ai");
  check(seen === "welcome,ai", `the steps shown are recorded, so they don't open again (${seen})`);
  await shot(win, "1-empty.png");
});
await scenario("chrome", async () => {
  // One footer across the window (docs/21-sidebars.md): the core's health at its left end,
  // tall enough for its tallest icon button.
  const right = await win.locator(".statusbar").boundingBox();
  const vw = await win.evaluate(() => window.innerWidth);
  const core = await win.locator(".statusbar .core-status").boundingBox();
  const btn = await win.locator(".statusbar :is(.ui-icon-button, .ui-seg button)").first().boundingBox();
  check(right.x === 0 && Math.abs(right.width - vw) < 0.5 && core.x < 40 && right.height >= btn.height,
    `the footer spans the window with the core's health on the left (${right.width} / ${vw}, core at ${core.x})`);
  check(right.height === 34, `the footer keeps its 34 px height (${right.height})`);
  // Every workspace starts with the Navigator docked left, under the top bar.
  await win.waitForSelector(".dock-left .tile.kind-navigator .navigator");
  const nav = await win.locator(".dock-left").boundingBox();
  const top = await win.locator(".topbar").boundingBox();
  check(nav.x === 0 && nav.y >= top.y + top.height - 0.5 && (await win.locator(".topbar .workspace-trigger").count()) === 1,
    `the Navigator is the left sidebar, the workspace switcher in the top bar (${nav.x}, ${nav.y})`);
  // Icons sit on whole pixels, exactly centred in their buttons.
  const offsets = await win.locator(".statusbar :is(.ui-icon-button, .ui-seg button)").evaluateAll((btns) =>
    btns.map((b) => {
      const s = b.querySelector(".ui-icon").getBoundingClientRect();
      const r = b.getBoundingClientRect();
      return [s.left - r.left - (r.right - s.right), s.top - r.top - (r.bottom - s.bottom), s.width % 1, s.height % 1];
    }),
  );
  check(offsets.every(([dx, dy, fw, fh]) => Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01 && fw === 0 && fh === 0),
    `status bar icons are exactly centred on whole pixels (${offsets.length} buttons)`);
  // Flat bars (ui.bars): no background or separator, live. The controls keep their distance to the
  // window's edges (and the traffic lights beside them); only the space facing the stage goes.
  {
    const call = (method, params) => win.evaluate(([m, p]) => window.cmd.call(m, p), [method, params]);
    const where = () => win.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const look = [".topbar", ".statusbar"].map((s) => { const c = getComputedStyle(document.querySelector(s)); return `${c.backgroundColor} ${c.boxShadow}`; });
      return { nav: [r(".dock-left .tile").top, innerHeight - r(".dock-left .tile").bottom], gap: r(".dock-left .tile").top - r(".topbar .workspace-trigger").bottom, top: r(".topbar").height, foot: r(".statusbar").height, switcher: r(".topbar .workspace-trigger").top, button: innerHeight - r(".statusbar .ui-icon-button").bottom, look };
    });
    const bars = await where();
    await call("settings.set", { key: "ui.bars", value: "flat" });
    await win.waitForSelector(".app.flat-bars");
    // The sidebars and the board glide to their new size together: measured at rest.
    await until(() => win.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(!document.querySelector("[data-morphing]")))))), (rest) => rest);
    const flat = await where();
    await shot(win, "flat-bars.png");
    // The controls stay clickable where the stage reaches under the bars.
    const hit = await win.evaluate(() => [".topbar .workspace-trigger", ".statusbar .ui-icon-button"].map((s) => { const el = document.querySelector(s), r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width / 2, r.bottom - 1)) && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + 1)); }));
    check(hit.every(Boolean), `flat bars' controls stay on top of the stage (${hit})`);
    check(flat.look.every((c) => c === "rgba(0, 0, 0, 0) none") && !bars.look[0].startsWith("rgba(0, 0, 0, 0)"),
      `flat bars have no background or separator (${flat.look.join(", ")}; bars were ${bars.look[0]})`);
    check(flat.top < bars.top && flat.foot < bars.foot && flat.switcher === bars.switcher && flat.button === bars.button && flat.nav[0] === flat.top + flat.switcher && flat.nav[1] === flat.foot + flat.button,
      `and windows start as far past them as their controls are from the edge (${bars.top}→${flat.top}, ${bars.foot}→${flat.foot}; ${bars.gap}→${flat.gap} px to the sidebar, which spans ${flat.nav[0]} to ${flat.nav[1]} from the edges; switcher at ${bars.switcher}→${flat.switcher}, buttons ${bars.button}→${flat.button} from the bottom)`);
    // On the canvas, windows pan under the bars: there they keep their fill, at the same size.
    await menu("view.canvas");
    await win.waitForSelector(".app.flat-bars.filled-bars");
    const canvas = await where();
    check(canvas.look.join() === bars.look.join() && canvas.top === flat.top && canvas.foot === flat.foot, `on the canvas, flat bars keep their fill at the same size (${canvas.look[0]}, ${canvas.top} / ${canvas.foot})`);
    await menu("view.focus");
    await win.waitForSelector(".app.flat-bars:not(.filled-bars)");
    await call("settings.set", { key: "ui.bars", value: "bars" });
    await win.waitForSelector(".app:not(.flat-bars)");
    check((await win.locator(".statusbar").boundingBox()).height === 34, "and the bars come back");
  }
});

await scenario("keymap", async () => {
if (mac) {
  check((await accel("file.new")) === "Cmd+N" && (await accel("file.newTerminal")) === "Cmd+T", "⌘N is New…, ⌘T New Terminal");
  check((await accel("file.close")) === "Cmd+W", "⌘W is Close Terminal");
  check((await accel("session.next")) === "Alt+Cmd+Right", "⌥⌘→ is Next Session");
} else {
  // The Windows Terminal-style keymap (shared/commands.ts otherPlatformKey) reached the native menu.
  check((await accel("file.new")) === "Ctrl+Shift+N" && (await accel("file.newTerminal")) === "Ctrl+Shift+T", "Ctrl+Shift+N is New…, Ctrl+Shift+T New Terminal");
  check((await accel("view.palette")) === "Ctrl+Shift+K", "Ctrl+Shift+K is the command palette");
  check((await accel("session.next")) === "Ctrl+Alt+Right", "Ctrl+Alt+→ is Next Session");
}
});

// Every pane's screen, joined: the focused one needn't be first.
const screens = () => win.evaluate(() => window.cmd.call("pane.list", {}).then((ps) =>
  Promise.all(ps.map((p) => window.cmd.call("pane.read", { paneId: p.id, lines: 50 }).then((r) => r.text)))).then((t) => t.join("\n")));
// The newest pane's screen and foreground process.
const newestPane = () => win.evaluate(() => window.cmd.call("pane.list", {}).then((ps) => ps.sort((a, b) => b.createdAt - a.createdAt)[0]));
const paneText = (id, lines = 50) => win.evaluate(([id, lines]) => window.cmd.call("pane.read", { paneId: id, lines }).then((r) => r.text), [id, lines]);
// A new terminal's login shell has started once it drew its prompt.
const shellReady = async () => {
  const p = await until(newestPane, (p) => !!p);
  if (p) await until(() => paneText(p.id, 5), (t) => /\S/.test(t));
  return p;
};
// Two terminals, typed into: the scenarios after this one work with them.
await scenario("terminals", async () => {
  await menu("file.newTerminal");
  await win.locator(".xterm:visible").first().waitFor(); // hidden ones exist too (other workspaces, previews)
  const firstTerm = await shellReady();
  await focusIn(firstTerm.id);
  await win.keyboard.type("echo hello from cmd");
  await win.keyboard.press("Enter");
  // ⇧↩ reaches the PTY as ESC CR (agents' newline), not a plain CR.
  await until(() => paneText(firstTerm.id), (t) => /^hello from cmd$/m.test(t));
  await win.keyboard.type("cat -v");
  await win.keyboard.press("Enter");
  // Sent before cat runs, the shell's line editor would take it.
  await until(newestPane, (p) => p.foreground === "cat");
  await win.keyboard.press("Shift+Enter");
  const text = await until(screens, (t) => /^\^\[$/m.test(t));
  await win.keyboard.press("Control+C");
  check(/^\^\[$/m.test(text), "⇧↩ sends ESC CR to the terminal");
  await menu("file.newTerminal");
  await until(panes, (n) => n === 2);
  const second = await shellReady();
  await focusIn(second.id);
  await win.keyboard.type("ls -la");
  await win.keyboard.press("Enter");
  check((await panes()) === 2, "two terminals open");
  // A terminal makes its sixel decoder on its first image (patches/@xterm__addon-image@0.9.0.patch).
  await win.keyboard.type("printf '\\033Pq#0;2;100;0;0#0~~~~~~~~\\033\\\\'");
  await win.keyboard.press("Enter");
  check((await until(() => countOf(".xterm-image-layer"), (n) => n > 0)) > 0, "a sixel image shows in the terminal");
  await shot(win, "2-focus.png");
});

await scenario("navigator", async () => {
  // The Navigator lists both before ⌥⌘→ acts on what it shows.
  const rowsBefore = await until(() => win.locator(".navigator .ui-list-row:not(.history)").allTextContents(), (r) => r.length === 2);
  await menu("session.next");
  const selIndexAfter = await until(() => win.locator(".navigator .ui-list-row:not(.history)").evaluateAll((els) => els.findIndex((e) => e.classList.contains("sel"))), (i) => i >= 0);
  check(rowsBefore.length === 2 && selIndexAfter >= 0, `session.next moves selection (now row ${selIndexAfter + 1})`);
});

await scenario("grid", async () => {
await menu("view.grid");
check((await until(() => countOf(".windows-track > .tile"), (n) => n === 2)) === 2, "grid shows both terminals");
if (process.platform !== "win32") {
  await win.waitForSelector(".statusbar-usage .slot-v", { timeout: 10_000 });
  const usageText = await win.locator(".statusbar-usage .slot-v").first().textContent();
  check(/\d+ (KB|MB|GB)/.test(usageText ?? ""), `status bar shows memory of the process tree (${usageText})`);
} else console.log("skip - status bar memory (needs a Windows procinfo helper)");
// Notifications: a mark the core sets shows in the window's title bar until you look at it.
// (Which events mark a terminal, bells included: notifications.test.ts; the status text: fields.test.ts.)
{
  const other = await win.evaluate(() => document.querySelector(".windows-track > .tile:not(.sel)")?.getAttribute("data-pane"));
  const status = win.locator(`.tile[data-pane="${other}"] .slot-status .slot-v:not(.out)`);
  await win.evaluate((id) => window.cmd.call("notify.send", { paneId: id, title: "Build", body: "done" }), other);
  await status.filter({ hasText: "done" }).waitFor({ timeout: 10_000 });
  check(true, "cmd notify marks the terminal it came from");
  await win.evaluate((id) => window.__cmdSelect(id), other);
  await win.waitForFunction((id) => !document.querySelector(`.tile[data-pane="${id}"] .slot-status .slot-v:not(.out)`), other, { timeout: 10_000 });
  check(true, "looking at the terminal clears its mark");
  await win.evaluate((id) => window.cmd.call("pane.clearAttention", { paneId: id }), other);
}
const panesOrder = async () => (await homeView())["grid.order"];
const order0 = await panesOrder();
await still();
// A flick: press, one move and the release in one task, so no frame renders in between
// (the drop is decided from the release's position, not from a preview a render later).
{
  const t = await visualTiles();
  const [from, to] = [await t[1].getAttribute("data-pane"), await t[0].getAttribute("data-pane")];
  await win.evaluate(([from, to]) => {
    const title = document.querySelector(`.tile[data-pane="${from}"] .tile-title`);
    const s = title.getBoundingClientRect();
    const d = document.querySelector(`.tile[data-pane="${to}"]`).getBoundingClientRect();
    const at = (x, y) => ({ bubbles: true, cancelable: true, composed: true, pointerId: 1, isPrimary: true, pointerType: "mouse", button: 0, buttons: 1, clientX: x, clientY: y });
    const [sx, sy, dx, dy] = [s.left + 40, s.top + s.height / 2, d.left + d.width / 2, d.top + d.height / 2];
    title.dispatchEvent(new PointerEvent("pointerdown", at(sx, sy)));
    window.dispatchEvent(new PointerEvent("pointermove", at(dx, dy)));
    window.dispatchEvent(new PointerEvent("pointerup", { ...at(dx, dy), buttons: 0 }));
  }, [from, to]);
}
const order1 = await until(panesOrder, (o) => Array.isArray(o) && JSON.stringify(o) !== JSON.stringify(order0));
check(Array.isArray(order1) && order1.length === 2, `a tile flicked onto another (move and release in one frame) reorders the grid (${JSON.stringify(order1?.map((x) => x.slice(0, 4)))})`);
// (Where a drop lands, for each layout: layouts.test.ts and grid.test.ts.)
// A real drag through three tiles: the dragged tile follows the pointer, the others make room.
await menu("file.newTerminal");
await until(panes, (n) => n === 3);
await menu("view.grid");
await until(() => countOf(".windows-track > .tile"), (n) => n === 3);
await still(400);
// What's on screen, not grid.order: a new window goes after the selected one (lib/placement.ts),
// which an earlier scenario may have moved (navigator), and the core hears of its place 250 ms later.
const vt = await visualTiles();
const shown = await Promise.all(vt.map((t) => t.getAttribute("data-pane")));
const src = await vt[0].locator(".tile-title").boundingBox();
const dst = await vt[2].boundingBox();
await win.mouse.move(src.x + 40, src.y + 10);
await win.mouse.down();
await win.mouse.move(src.x + 60, src.y + 30, { steps: 4 });
await win.mouse.move(dst.x + dst.width / 2, dst.y + dst.height / 2, { steps: 12 });
check((await until(() => countOf(".tile.lifted"), (n) => n === 1, 5000)) === 1, "the dragged tile is lifted and follows the pointer");
await shot(win, "3b-grid-drag.png");
await win.mouse.up();
const expected = [shown[1], shown[2], shown[0]];
const order4 = await until(panesOrder, (o) => JSON.stringify(o) === JSON.stringify(expected));
const short = (o) => JSON.stringify(o?.map((x) => x.slice(0, 4)));
check(JSON.stringify(order4) === JSON.stringify(expected), `dropping the first tile on the third inserts it there and shifts the others (${short(shown)} → ${short(order4)}, expected ${short(expected)})`);
await menu("file.close"); // back to two terminals for the checks below
await until(panes, (n) => n === 2);
await still();
await shot(win, "3-grid.png");
await menu("view.focus");
});

await scenario("palette", async () => {
  const before = await panes();
  await menu("view.palette");
  await win.waitForSelector(".palette");
  await focused(".palette-input");
  await win.keyboard.type("next");
  await until(() => win.locator(".palette-input").inputValue(), (v) => v === "next");
  await shot(win, "4-palette.png");
  await menu("file.close"); // ⌘W closes the palette first
  await gone(".palette");
  check((await win.locator(".palette").count()) === 0, "⌘W closes the palette before any terminal");
  await win.waitForTimeout(300); // ⌘W must close nothing else: give a wrongly closed terminal time to show
  const n = await panes();
  check(n === before, `…and leaves terminals alone (${n})`);
});

// Session search (⇧⌘F): the palette on its Sessions tab; what is typed is searched, Enter resumes the session in a new terminal.
await scenario("session-search", async () => {
  await menu("view.search");
  await win.waitForSelector(".palette-tabs [aria-selected=true]:has-text('Sessions')");
  await focused(".palette-input");
  check((await win.locator(".palette-input").inputValue()) === "", "⇧⌘F opens the palette on Sessions, nothing typed");
  await win.keyboard.type("wiregaurd"); // typo on purpose
  await win.waitForSelector(".palette-table li[role=option] .palette-snippet", { timeout: 15000 });
  const label = await win.locator(".palette-table li[role=option] .palette-label").first().textContent();
  const snippet = await win.locator(".palette-snippet mark").first().textContent();
  check(label === "VPN auto reconnect" && /wireguard/i.test(snippet ?? ""), `session search finds past sessions, typo-tolerant (${label}: ${snippet})`);
  await shot(win, "4b-search.png");
  const before = await panes();
  await until(() => countOf(".palette-table li.on"), (n) => n === 1); // Enter acts on the highlighted row
  await win.keyboard.press("Enter");
  const agentList = () => win.evaluate(() => window.cmd.call("agent.list", {}));
  await until(panes, (n) => n === before + 1);
  const agents = await until(agentList, (a) => a.some((x) => x.native.claudeSessionId === "e2e-session-1"));
  check((await panes()) === before + 1 && agents.some((a) => a.native.claudeSessionId === "e2e-session-1"), "Enter resumes the session in a new terminal");
  // the resumed "agent" is just echo; close its terminal directly (no confirmation sheet)
  const resumed = agents.find((a) => a.native.claudeSessionId === "e2e-session-1");
  await win.evaluate((id) => window.cmd.call("pane.kill", { paneId: id }), resumed.paneId);
  await until(panes, (n) => n === before);
});

// Search in ⌘K, no prefix: what is typed is searched too, and ⇥ moves to the tab that has it.
await scenario("search", async () => {
  await menu("view.palette");
  await win.locator(".palette").waitFor();
  await focused(".palette-input");
  await win.keyboard.type("wiregaurd");
  await win.waitForSelector(".palette-tabs [role=tab]:has-text('Sessions') .ui-badge", { timeout: 15000 }).catch(expired("a count on the Sessions tab"));
  for (let i = 0; i < 4 && !(await win.locator(".palette-tabs [aria-selected=true]").textContent()).startsWith("Sessions"); i++) await win.keyboard.press("Tab");
  await win.waitForSelector(".palette .palette-label:has-text('VPN auto reconnect')", { timeout: 15000 }).catch(expired(".palette .palette-label:has-text('VPN auto reconnect')"));
  check((await win.locator(".palette .palette-label", { hasText: "VPN auto reconnect" }).count()) > 0, "the palette searches what is typed, past sessions in their tab");
  await shot(win, "4b-palette-search.png");
  // Back to Commands for the scenarios after this one (the picked tab is remembered).
  for (let i = 0; i < 4 && !(await win.locator(".palette-tabs [aria-selected=true]").textContent()).startsWith("Commands"); i++) await win.keyboard.press("Tab");
  await win.keyboard.press("Escape");
  await win.locator(".palette").waitFor({ state: "detached" });
});

// Sidebar search: the Navigator's field filters open windows and searches past sessions; Esc leaves.
await scenario("sidebar-search", async () => {
  await win.locator(".sb-search input").click();
  await focused(".sb-search");
  await win.keyboard.type("wiregaurd");
  await win.waitForSelector(".navigator .ui-list-row.history", { timeout: 15000 });
  const label = await win.locator(".navigator .ui-list-row.history .ui-list-row-name").first().textContent();
  check(label === "VPN auto reconnect", `sidebar search finds past sessions (${label})`);
  await shot(win, "4c-sidebar-search.png");
  await win.keyboard.press("Escape");
  check((await until(() => win.locator(".sb-search input").inputValue(), (v) => v === "")) === "", "Esc clears the sidebar search");
  await win.keyboard.press("Escape");
  await win.waitForSelector(".sb-recent .ui-list-row.history", { timeout: 10_000 }).catch(expired(".sb-recent .ui-list-row.history"));
  check((await win.locator(".sb-recent .ui-list-row.history").count()) > 0, "Recent lists past sessions from the index");
});

// Browser and file windows: the pages they load, and the folder they show.
const server = http.createServer((req, res) => {
  res.setHeader("content-type", "text/html");
  if (req.url === "/media") return res.end("<title>E2E Media</title><body style='font:20px sans-serif;padding:20px'>A page that asks for the camera</body>");
  res.end("<title>E2E Page</title><body style='font:20px sans-serif;padding:20px'>Hello from a cmd browser window</body>");
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;
fs.mkdirSync(path.join(home, "files-fixture", "sub-folder"), { recursive: true });
fs.writeFileSync(path.join(home, "files-fixture", "notes.txt"), "# hi");
fs.writeFileSync(path.join(home, "files-fixture", "sub-folder", "inner.txt"), "inside");
// The browser window the browser scenario opens, and the file window of the files one.
let browserWin = null;
let fw = null;

await scenario("browser", async () => {
  await menu("view.palette");
  await win.waitForSelector(".palette");
  await focused(".palette-input");
  await win.keyboard.type(`localhost:${port}`);
  const offer = await until(() => win.locator(".palette-list li").first().textContent({ timeout: 10_000 }), (t) => t.includes(`Open localhost:${port}`));
  check(offer.includes(`Open localhost:${port}`), `typing a URL offers to open it (${offer.trim()})`);
  await win.keyboard.press("Enter");
  browserWin = await until(() => win.evaluate(() => window.cmd.call("window.list", {})).then((all) => all.find((w) => w.kind === "browser" && w.title === "E2E Page")), Boolean, 15_000);
  check(!!browserWin && browserWin.state.url.startsWith(`http://localhost:${port}`), "browser window loads the page and reports its title");

  // Edit → Select All / Copy reach the page, which is its own WebContents (main/app.ts editNative).
  {
    const saved = await app.evaluate(({ clipboard }) => clipboard.readText());
    await app.evaluate(({ clipboard }) => clipboard.writeText(""));
    // The page takes focus a moment after the click (a slow runner took more than 200 ms):
    // wait until it has it, then Select All and Copy, again until the text arrives.
    // (The app's own focused element: in the background (CMD_BACKGROUND) no WebContents counts as focused.)
    const pageFocused = () => win.evaluate(() => document.activeElement?.tagName === "WEBVIEW");
    let copied = "";
    for (let attempt = 0; attempt < 5 && !copied.includes("Hello from a cmd browser window"); attempt++) {
      await win.locator(".tile.kind-browser webview").click();
      await tryUntil(pageFocused, Boolean, 3000);
      await menu("edit.selectAll");
      await win.waitForTimeout(200); // for the selection to land in the page before Copy (not a read)
      await menu("edit.copy");
      copied = await tryUntil(() => app.evaluate(({ clipboard }) => clipboard.readText()), Boolean, 1000);
    }
    await app.evaluate(({ clipboard }, t) => clipboard.writeText(t), saved);
    check(copied.includes("Hello from a cmd browser window"), `Select All and Copy work in a browser page (${JSON.stringify(copied)})`);
  }

  // Device Size (window menu): the page gets the device's viewport and, for phones, its user agent.
  {
    const page = (js) => win.evaluate((js) => document.querySelector(".tile.kind-browser webview").executeJavaScript(js), js);
    const pageUntil = (js, want) => until(() => page(js).catch(() => null), (got) => got === want);
    await win.evaluate((id) => window.cmd.call("window.update", { id, state: { device: "iphone-16" } }), browserWin.id);
    const w = await pageUntil("innerWidth", 393);
    const ua = await pageUntil("/iPhone/.test(navigator.userAgent)", true);
    check(w === 393 && ua === true, `a device size sets the page's viewport and user agent (${w}, ${ua})`);
    await shot(win, "browser-device.png");
    await win.evaluate((id) => window.cmd.call("window.update", { id, state: { device: null } }), browserWin.id);
    const back = await pageUntil("/iPhone/.test(navigator.userAgent)", false);
    const fit = await pageUntil("innerWidth !== 393", true);
    check(back === false && fit === true, "Fit Window restores the window's size and the app's user agent");
  }
});

// A new, blank browser window shows the themed empty view, not a white page, until it loads one.
await scenario("blank-browser", async () => {
  const blankWin = await win.evaluate(() => window.cmd.call("window.open", { kind: "browser", input: {} }));
  try {
  await tileIn(blankWin.id);
  await select(blankWin.id);
  const blankView = win.locator(`.tile[data-pane="${blankWin.id}"] .ui-webstage .ui-viewstate`);
  await blankView.waitFor({ timeout: 10_000 }).catch(expired("blankView"));
  await shot(win, "browser-blank.png");
  check(await blankView.isVisible(), "a blank browser window shows the empty view, not a white page");
  await win.evaluate(([id, url]) => window.cmd.call("window.update", { id, state: { url } }), [blankWin.id, `http://localhost:${port}`]);
  await blankView.waitFor({ state: "detached", timeout: 10_000 }).catch(expired("blankView to go"));
  check((await blankView.count()) === 0, "a blank window gets its page once given an address");
  } finally {
    await win.evaluate((id) => window.cmd.call("window.close", { id }), blankWin.id);
  }
});

// ⌘R refreshes the selected window only: two browser pages, each with a mark; the one ⌘R
// reaches loses its mark, the other and the app itself keep theirs (a Developer → Reload on
// ⌘R once reloaded the whole app). Synthetic keys bypass the native menu, so the key goes to
// the item macOS would give it: the first one in the menu bar's order that takes it.
await scenario("refresh", async () => {
  const call = (m, p = {}) => win.evaluate(([m, p]) => window.cmd.call(m, p), [m, p]);
  const press = (acc) => app.evaluate(({ BrowserWindow, Menu }, [acc, url]) => {
    const norm = (a) => (a ?? "").replace(/CommandOrControl|CmdOrCtrl|Command/g, "Cmd").split("+").map((k) => k.toLowerCase()).sort().join("+");
    const walk = (items) => {
      for (const i of items) {
        const keys = i.registerAccelerator !== false && (i.visible || i.acceleratorWorksWhenHidden) && (i.accelerator ?? i.getDefaultRoleAccelerator?.());
        if (i.enabled && keys && norm(keys) === norm(acc)) return i;
        const sub = i.submenu && walk(i.submenu.items);
        if (sub) return sub;
      }
      return null;
    };
    const item = walk(Menu.getApplicationMenu().items);
    // As the focused app window would (a role acts on it; in the background no window is focused).
    const focused = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === url);
    item?.click(undefined, focused, focused?.webContents);
    return item ? `${item.label} (${item.id || item.role})` : null;
  }, [acc, win.url()]);
  const opened = [];
  try {
    for (const q of ["a", "b"]) opened.push(await call("window.open", { kind: "browser", input: { url: `http://localhost:${port}/?${q}` } }));
    const [a, b] = opened;
    const page = (id, js) => win.evaluate(([id, js]) => document.querySelector(`.tile[data-pane="${id}"] webview`)?.executeJavaScript(js) ?? null, [id, js]).catch(() => null);
    for (const w of opened) {
      await tileIn(w.id);
      const title = await until(() => page(w.id, "document.title"), (t) => t === "E2E Page", 15_000);
      check(title === "E2E Page", `a browser window loads its page (${title})`);
      await page(w.id, "window.__mark = 1");
    }
    await win.evaluate(() => (window.__e2eAlive = 1));
    await select(b.id);
    const hit = await press("Cmd+R");
    const reloaded = await until(() => page(b.id, "window.__mark ?? 0"), (m) => m === 0);
    const alive = await win.evaluate(() => window.__e2eAlive ?? 0).catch(() => 0);
    const kept = await page(a.id, "window.__mark ?? 0");
    check(hit === "Refresh Window (view.magicRefresh)" && reloaded === 0 && kept === 1 && alive === 1, `⌘R reloads the selected page only (${hit}: selected ${reloaded ? "kept" : "reloaded"}, other ${kept ? "kept" : "reloaded"}, app ${alive ? "kept" : "reloaded"})`);
  } finally {
    for (const w of opened) await call("window.close", { id: w.id }).catch(() => {});
  }
});

// A browser window's inspector (docs/59): DevTools' own front end in a window beside the page,
// connected to the page through main (main/inspector.ts); then inside the page's window.
await scenario("inspector", async () => {
  // The tag names DevTools' Elements tree shows (they live in its shadow roots).
  const TREE = `(() => { const out = []; const walk = (r) => { for (const el of r.querySelectorAll("*")) { if (el.shadowRoot) walk(el.shadowRoot); if (el.classList?.contains("webkit-html-tag-name")) out.push(el.textContent); } }; walk(document); return out.join(","); })()`;
  const treeIn = (sel) => until(() => win.evaluate(([sel, js]) => document.querySelector(sel)?.executeJavaScript(js) ?? null, [sel, TREE]).catch(() => null), (t) => !!t?.includes("body"), 20_000).catch(() => null);
  const inspectors = () => win.evaluate((id) => window.cmd.call("window.list", {}).then((l) => l.filter((w) => w.kind === "inspector" && w.state.for === id)), browserWin.id);
  const page = (js) => win.evaluate(([id, js]) => document.querySelector(`.tile[data-pane="${id}"] webview:not([data-inspector])`).executeJavaScript(js), [browserWin.id, js]);
  await select(browserWin.id);
  await page("window.__kept = 'same page'");

  await menu("browser.inspector");
  const [ins] = await until(inspectors, (l) => l.length === 1, 10_000);
  await tileIn(ins.id);
  const tree = await treeIn(`.tile[data-pane="${ins.id}"] webview[data-inspector]`);
  await shot(win, "inspector-window.png");
  check(!!tree, `Show Inspector opens DevTools in a window of its own, showing the page's elements (${tree})`);
  // DevTools wears the app's theme (devtoolsTheme.ts): its panels are the window's well, and follow a theme change.
  {
    const frame = `.tile[data-pane="${ins.id}"] webview[data-inspector]`;
    const rgb = (c) => win.evaluate((c) => { const d = document.createElement("div"); d.style.color = c; document.body.append(d); const out = getComputedStyle(d).color; d.remove(); return out; }, c);
    const panel = () => win.evaluate((sel) => document.querySelector(sel)?.executeJavaScript(`getComputedStyle(document.documentElement).getPropertyValue("--sys-color-cdt-base-container").trim()`), frame).then((c) => (c ? rgb(c) : null)).catch(() => null);
    const well = () => win.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--well").trim()).then(rgb);
    const first = await until(panel, async (c) => c === (await well()), 10_000).catch(() => null);
    check(first === (await well()), `the inspector's panels take the app's theme (${first})`);
    const call = (method, params) => win.evaluate(([m, p]) => window.cmd.call(m, p), [method, params]);
    const before = (await call("settings.get", {})).settings;
    await call("settings.set", { key: "theme.appearance", value: "dark" });
    await call("settings.set", { key: "theme.dark", value: "dracula" });
    const dracula = await rgb("#282a36");
    const after = await until(panel, (c) => c === dracula, 10_000).catch(() => null);
    await shot(win, "inspector-dracula.png");
    check(after === dracula, `and follow it when it changes (${after})`);
    await call("settings.set", { key: "theme.dark", value: before["theme.dark"] });
    await call("settings.set", { key: "theme.appearance", value: before["theme.appearance"] });
  }
  const order = (await until(homeView, (v) => v["grid.order"]?.includes(ins.id)))["grid.order"];
  check(order.indexOf(ins.id) === order.indexOf(browserWin.id) + 1, `the inspector goes right after its page on the board (${order.indexOf(browserWin.id)}, ${order.indexOf(ins.id)})`);
  // Docking the page re-attaches its webview: a new guest, which the inspector reconnects to.
  const ws = (await homeView()) && (await win.evaluate(() => window.cmd.call("workspace.list", {}).then((l) => l.find((s) => s.home).id)));
  const arrange = (move) => win.evaluate(([workspaceId, move]) => window.cmd.call("workspace.arrange", { workspaceId, move }), [ws, move]);
  await page("window.__kept = 'before docking'");
  await arrange({ op: "dock", id: browserWin.id, side: "right" });
  await until(() => page("window.__kept").catch(() => null), (k) => k === undefined || k === null, 10_000); // the page reloaded in its new place
  const again = await treeIn(`.tile[data-pane="${ins.id}"] webview[data-inspector]`);
  await page("document.body.setAttribute('data-docked', 'yes')");
  const fresh = await until(() => win.evaluate((sel) => document.querySelector(sel)?.executeJavaScript(`(() => { let hit = false; const walk = (r) => { for (const el of r.querySelectorAll("*")) { if (el.shadowRoot) walk(el.shadowRoot); if (el.classList?.contains("webkit-html-attribute-name") && el.textContent === "data-docked") hit = true; } }; walk(document); return hit; })()`), `.tile[data-pane="${ins.id}"] webview[data-inspector]`).catch(() => false), Boolean, 10_000).catch(() => false);
  check(!!again && fresh, `after the page is docked, the inspector follows it to its new webview (${again}, ${fresh})`);
  await arrange({ op: "board", id: browserWin.id });
  await page("window.__kept = 'same page'").catch(() => {});
  await until(() => page("window.__kept").catch(() => null), (k) => k === "same page", 10_000);
  // ⌥⌘I with the inspector selected closes it.
  await select(ins.id);
  await menu("browser.inspector");
  const gone = await until(inspectors, (l) => l.length === 0, 10_000);
  check(gone.length === 0, "Show Inspector again closes it");

  // Right-click → Inspect Element (main/page-menu.ts): opens the inspector and reveals the node under the pointer.
  // The menu is native, so main's popup is caught and its item clicked; the right-click itself is real input.
  await page(`document.body.insertAdjacentHTML("beforeend", '<button id="pick" style="position:fixed;left:10px;top:10px;width:160px;height:40px">pick me</button>'); 0`);
  // The page the window shows now: right after docking, an old guest with its URL may still be around.
  const guestId = await win.evaluate((id) => document.querySelector(`.tile[data-pane="${id}"] webview:not([data-inspector])`)?.getWebContentsId() ?? null, browserWin.id);
  const items = await app.evaluate(async ({ Menu, webContents }, id) => {
    const guest = id == null ? null : webContents.fromId(id);
    if (!guest) return null;
    const shown = new Promise((resolve) => {
      const popup = Menu.prototype.popup;
      Menu.prototype.popup = function () {
        Menu.prototype.popup = popup;
        resolve(this);
      };
    });
    const click = () => {
      guest.sendInputEvent({ type: "mouseMove", x: 60, y: 30 });
      guest.sendInputEvent({ type: "mouseDown", x: 60, y: 30, button: "right", clickCount: 1 });
      guest.sendInputEvent({ type: "mouseUp", x: 60, y: 30, button: "right", clickCount: 1 });
    };
    // A guest that has just been attached may drop the first input it gets: once more if no menu came.
    click();
    let menu = await Promise.race([shown, new Promise((r) => setTimeout(() => r(null), 2500))]);
    if (!menu) {
      click();
      menu = await Promise.race([shown, new Promise((r) => setTimeout(() => r(null), 5000))]);
    }
    if (!menu) return null;
    menu.items.find((i) => i.label === "Inspect Element")?.click();
    return menu.items.filter((i) => i.label).map((i) => i.label);
  }, guestId);
  check(items?.includes("Back") && items?.includes("Inspect Element"), `right-click in a page shows its menu (${items})`);
  const [picked] = await until(inspectors, (l) => l.length === 1, 10_000);
  await tileIn(picked.id);
  const SELECTED = `(() => { let out = null; const walk = (r) => { for (const el of r.querySelectorAll("*")) { if (el.shadowRoot) walk(el.shadowRoot); if (!out && el.matches("li.selected")) out = el.textContent; } }; walk(document); return out; })()`;
  const sel = await until(() => win.evaluate(([s, js]) => document.querySelector(s)?.executeJavaScript(js) ?? null, [`.tile[data-pane="${picked.id}"] webview[data-inspector]`, SELECTED]).catch(() => null), (t) => !!t?.includes("pick"), 20_000).catch(() => null);
  await shot(win, "inspector-inspect-element.png");
  const shown = sel?.replace(/\u200b/g, "") ?? ""; // DevTools breaks lines with zero-width spaces
  check(shown.startsWith('<button id="pick"'), `Inspect Element opens the inspector at the node under the pointer (${shown.slice(0, 40)})`);
  await select(picked.id);
  await menu("browser.inspector");
  await until(inspectors, (l) => l.length === 0, 10_000);

  // Inside the page's window, beside the page, which keeps its webview (not reloaded).
  await win.evaluate((id) => window.cmd.call("window.update", { id, state: { inspector: "inside" } }), browserWin.id);
  const inside = await treeIn(`.tile[data-pane="${browserWin.id}"] webview[data-inspector]`);
  await shot(win, "inspector-inside.png");
  check(!!inside, `the inspector inside the browser window shows the page's elements (${inside})`);
  check((await page("window.__kept")) === "same page", "opening it inside doesn't reload the page");
  await select(browserWin.id);
  await menu("browser.inspector");
  await win.locator(`.tile[data-pane="${browserWin.id}"] webview[data-inspector]`).waitFor({ state: "detached", timeout: 10_000 }).catch(expired("inspector inside to close"));
  const state = await win.evaluate((id) => window.cmd.call("window.list", {}).then((l) => l.find((w) => w.id === id)?.state), browserWin.id);
  check(!state?.inspector, "Show Inspector again closes the one inside");
});

  // A page asking for the camera and microphone gets cmd's sheet, never a silent grant;
  // Don't Allow is kept for the site, so it isn't asked again (main/web-session.ts).
await scenario("site-permissions", async () => {
  {
    const page = (js) => win.evaluate((js) => document.querySelector(".tile.kind-browser webview").executeJavaScript(js), js);
    await win.evaluate(([id, url]) => window.cmd.call("window.update", { id, state: { url } }), [browserWin.id, `http://localhost:${port}/media`]);
    await until(() => page("location.pathname").catch(() => null), (p) => p === "/media");
    await page(`window.__gum = navigator.mediaDevices.getUserMedia({ video: true, audio: true }).then(() => "granted", (e) => e.name); 0`);
    const sheet = win.locator(".site-permission:not([data-closing])"); // not one fading out
    await sheet.waitFor({ timeout: 10_000 }).catch(expired("sheet"));
    const title = (await sheet.textContent().catch(() => "")) ?? ""; // the site in the title bar, what it wants as the title
    await shot(win, "site-permission.png");
    check(title.includes(`localhost:${port}`) && title.includes("camera and microphone"), `a page asking for the camera gets cmd's sheet naming the site (${JSON.stringify(title)})`);
    await sheet.getByRole("button", { name: "Don't Allow" }).click();
    const got = await page("window.__gum");
    check(got === "NotAllowedError", `Don't Allow refuses the page's getUserMedia (${got})`);
    const again = await page(`navigator.mediaDevices.getUserMedia({ audio: true }).then(() => "granted", (e) => e.name)`);
    const kept = await until(() => { try { return JSON.parse(fs.readFileSync(path.join(home, "site-permissions.json"), "utf8")); } catch { return {}; } }, (k) => k[`http://localhost:${port}`]?.media === false);
    check(again === "NotAllowedError" && (await sheet.count()) === 0 && kept[`http://localhost:${port}`]?.media === false, `the answer is kept for the site and not asked again (${again})`);
    // Deleting site-permissions.json forgets the answers, without a restart.
    fs.rmSync(path.join(home, "site-permissions.json"));
    await page(`window.__gum = navigator.mediaDevices.getUserMedia({ audio: true }).then(() => "granted", (e) => e.name); 0`);
    await sheet.waitFor({ timeout: 10_000 }).catch(expired("sheet"));
    const askedAgain = await sheet.count();
    await focused(".site-permission"); // Esc goes where the focus is
    await win.keyboard.press("Escape");
    const dismissed = await page("window.__gum");
    check(askedAgain === 1 && dismissed === "NotAllowedError" && !fs.existsSync(path.join(home, "site-permissions.json")), `deleting the saved answers asks again; Esc refuses without saving (${askedAgain}, ${dismissed})`);

    // Settings → Browser lists the answers and removes them: the site is asked again, no restart.
    step("site permissions in settings");
    const site = `http://localhost:${port}`;
    const keptNow = () => (fs.existsSync(path.join(home, "site-permissions.json")) ? JSON.parse(fs.readFileSync(path.join(home, "site-permissions.json"), "utf8")) : {});
    const answerNext = async (js, button) => {
      await page(`window.__ask = ${js}; 0`);
      await sheet.waitFor({ timeout: 10_000 }).catch(expired("sheet"));
      if (button) await sheet.getByRole("button", { name: button, exact: true }).click();
      else await focused(".site-permission"), await win.keyboard.press("Escape");
      return page("window.__ask");
    };
    const waitUntil = (fn) => until(() => { try { return fn(); } catch { return false; } }, Boolean); // a file read mid-write throws
    const gum = `navigator.mediaDevices.getUserMedia({ video: true, audio: true }).then(() => "granted", (e) => e.name)`;
    const granted = await answerNext(gum, "Allow");
    const notified = await answerNext(`Notification.requestPermission()`, "Don't Allow");
    check(granted === "granted" && notified === "denied" && keptNow()[site]?.media === true && keptNow()[site]?.notifications === false, `Allow and Don't Allow are kept (${granted}, ${notified})`);
    const opened = app.waitForEvent("window");
    await menu("app.settings");
    const sw = await opened;
    sw.on("pageerror", (e) => console.log("settings pageerror:", e.message));
    await sw.waitForSelector(".ui-split-pane .ui-list-row");
    await sw.locator(".ui-split-pane .ui-list-row", { has: sw.getByText("Browser", { exact: true }) }).click();
    const section = sw.locator(".ui-form-section", { hasText: `localhost:${port}` });
    await section.waitFor({ timeout: 10_000 }).catch(expired("section"));
    const rows = async () => (await section.locator(".ui-row").allTextContents().catch(() => [])).map((t) => t.replace(/Remove$/, ""));
    const listed = await rows();
    await shot(sw, "site-permissions-settings.png");
    check(listed.join("|") === "Camera and microphoneAllowed|NotificationsNot allowed", `Settings → Browser lists the site's answers (${listed.join(", ")})`);
    await section.getByRole("button", { name: "Remove Camera and microphone", exact: false }).click();
    await waitUntil(() => keptNow()[site]?.media === undefined);
    const left = await until(rows, (r) => r.length === 1); // the row goes once Settings hears of the change
    await shot(sw, "site-permissions-removed-one.png");
    check(JSON.stringify(keptNow()) === JSON.stringify({ [site]: { notifications: false } }) && left.length === 1, `Remove forgets one answer and keeps the rest (${JSON.stringify(keptNow())})`);
    const reasked = await answerNext(gum, "Allow");
    check(reasked === "granted", `a removed answer is asked again on the next visit, without a restart (${reasked})`);
    await section.locator(".ui-row", { hasText: "Camera and microphone" }).waitFor({ timeout: 10_000 }).catch(expired("section.locator(\".ui-row\", { hasText: \"Camera and microphone\" })"));
    check((await rows()).length === 2, `an open Settings shows a new answer at once (${(await rows()).join(", ")})`);
    await section.getByRole("button", { name: `Remove All for localhost:${port}` }).click();
    const empty = sw.locator(".ui-empty", { hasText: "No site permissions yet" });
    await empty.waitFor({ timeout: 10_000 }).catch(expired("empty"));
    await shot(sw, "site-permissions-empty.png");
    check((await empty.count()) === 1 && JSON.stringify(keptNow()) === "{}", `Remove All forgets the site; the page says nothing is kept (${JSON.stringify(keptNow())})`);
    await sw.close();
    const askedAfterAll = await answerNext(`navigator.mediaDevices.getUserMedia({ audio: true }).then(() => "granted", (e) => e.name)`, null);
    check(askedAfterAll === "NotAllowedError" && JSON.stringify(keptNow()) === "{}", `after Remove All the site is asked again (${askedAfterAll})`);
    await win.evaluate(([id, url]) => window.cmd.call("window.update", { id, state: { url } }), [browserWin.id, `http://localhost:${port}/`]);
    await until(() => page("document.title").catch(() => null), (t) => t === "E2E Page");
  }
});

// OSC 8 links in terminal output: the text can say anything, so a link to another
// app (smb:) gets a native confirm naming the real URL, and opens nothing until
// answered; a web link still opens in a browser window (main/open-policy.ts).
// An agent's tool call that must ask (docs/55): `cmd tool` in a terminal, as an agent runs it, opens
// the approval sheet; Return allows it (not in its first 300 ms), Esc denies it and the caller hears no.
await scenario("approvals", async () => {
  await win.evaluate(() => window.cmd.call("settings.set", { key: "agents.integration", value: true }));
  await menu("file.newTerminal");
  const term = await shellReady();
  await focusIn(term.id);
  const browsers = () => win.evaluate(() => window.cmd.call("window.list", {}).then((w) => w.filter((x) => x.kind === "browser").length));
  const before = await browsers();
  await win.keyboard.type(`cmd tool open '{"kind":"url","target":"https://example.test/approvals","why":"Checking the docs"}'`);
  await win.keyboard.press("Enter");
  const sheet = win.locator(".ui-approval:not([data-closing])");
  await sheet.waitFor({ timeout: 10_000 }).catch(expired("approval sheet"));
  const shownAt = Date.now();
  const text = (await sheet.textContent().catch(() => "")) ?? "";
  await shot(win, "approval.png");
  check(text.includes("Open example.test") && text.includes("Checking the docs") && text.includes("This Session") && text.includes("Always"), `a tool call that asks opens the approval sheet at once (${JSON.stringify(text.slice(0, 160))})`);
  await until(() => Date.now() - shownAt > 400); // past the guard against an Enter already being typed
  await win.keyboard.press("Enter");
  const opened = await until(browsers, (n) => n === before + 1);
  check(opened === before + 1 && (await sheet.count()) === 0, `Return allows it: the browser opens and the sheet goes (${before} → ${opened})`);
  await focusIn(term.id);
  await win.keyboard.type(`cmd tool open '{"kind":"url","target":"https://other.test/"}'`);
  await win.keyboard.press("Enter");
  await sheet.waitFor({ timeout: 10_000 }).catch(expired("approval sheet"));
  await win.keyboard.press("Escape");
  const said = await until(() => paneText(term.id), (t) => /The person said no/.test(t));
  check(/The person said no/.test(said) && (await browsers()) === opened, "Esc denies it, and the caller is told");
  // Leave the board as it was for the scenarios after it: the browser it opened and its terminal go.
  await win.evaluate(async (id) => {
    for (const w of await window.cmd.call("window.list", {})) if ((w.kind === "browser" && String(w.state.url ?? "").includes("example.test")) || w.id === id) await window.cmd.call("window.close", { id: w.id });
    await window.cmd.call("settings.set", { key: "agents.integration", value: false });
  }, term.id);
  await until(browsers, (n) => n === before);
});

// Quick Commands (docs/58): one runs from Session → Quick Commands into the selected terminal,
// with its folder quoted in; one that asks opens the sheet from the palette, and Return runs it.
await scenario("quick", async () => {
  const save = (command) => win.evaluate((command) => window.cmd.call("quick.save", { command }), command);
  await save({ name: "Say Folder", body: "echo said-{{folder}}", keys: ["Ctrl+Alt+Shift+Q"] });
  await save({ name: "Echo Word", body: "echo word-{{ask:word=hi}}" });
  await save({ name: "Elsewhere", body: "echo elsewhere", workspace: "/nowhere" });
  const item = (id = "say-folder") => app.evaluate(({ Menu }, id) => { const i = Menu.getApplicationMenu()?.getMenuItemById(`quick:${id}`); return i ? { label: i.label, accelerator: i.accelerator ?? null } : null; }, id);
  const shown = await until(item, (i) => !!i);
  check(shown?.label === "Say Folder" && shown.accelerator === "Ctrl+Alt+Shift+Q", `Session → Quick Commands lists it with its shortcut (${JSON.stringify(shown)})`);
  check(!!(await item("echo-word")) && !(await item("elsewhere")), "one kept to another workspace isn't in the menu");
  await menu("file.newTerminal");
  const term = await shellReady();
  await focusIn(term.id);
  await menu("quick:say-folder");
  const said = await until(() => paneText(term.id), (t) => /said-\//.test(t));
  check(/said-\//.test(said), "it types into the selected terminal and runs");
  await menu("view.palette");
  await win.waitForSelector(".palette");
  await focused(".palette-input");
  await win.keyboard.type("Echo Word");
  await win.keyboard.press("Enter");
  const sheet = win.getByRole("dialog", { name: "Echo Word" });
  await sheet.waitFor({ timeout: 5000 }).catch(expired("Quick Command sheet"));
  await shot(win, "quick-sheet.png");
  await win.keyboard.press("ControlOrMeta+A");
  await win.keyboard.type("it's");
  await until(() => sheet.locator("pre").textContent(), (t) => t === "echo word-'it'\\''s'");
  await win.keyboard.press("Enter");
  const ran = await until(() => paneText(term.id), (t) => /word-it's/.test(t));
  const gone = await until(() => sheet.count(), (n) => n === 0);
  check(/word-it's/.test(ran) && gone === 0, "a Quick Command that asks shows the sheet, and Return runs it with the value quoted");
  // Session → New Quick Command… opens Settings at the page, with the editor in the list's place.
  const opened = app.waitForEvent("window");
  await menu("session.newQuickCommand");
  const sw = await opened;
  sw.on("pageerror", (e) => console.log("settings pageerror:", e.message));
  const title = (text) => sw.locator(".ui-title-band h1", { hasText: text });
  const editor = title("New Quick Command");
  await editor.waitFor({ timeout: 10_000 }).catch(expired("Quick Command editor"));
  await sw.keyboard.type("From Settings");
  await sw.locator("textarea").fill("echo from-settings ");
  await sw.locator(".ui-pill", { hasText: /^ask…$/ }).click();
  await until(() => sw.locator("textarea").evaluate((t) => t.value.slice(t.selectionStart, t.selectionEnd)), (sel) => sel === "name");
  await sw.keyboard.type("x");
  check((await sw.locator("textarea").inputValue()) === "echo from-settings {{ask:x}}", "the ask… pill inserts {{ask:name}} with the name selected to type over");
  await shot(sw, "quick-editor.png");
  await sw.getByRole("button", { name: "Save" }).click();
  const saved = await until(() => win.evaluate(() => window.cmd.call("quick.list", {}).then((l) => l.commands.map((q) => q.name))), (n) => n.includes("From Settings"));
  const row = (name) => sw.locator(".ui-row-name", { hasText: name });
  await row("From Settings").waitFor({ timeout: 10_000 }).catch(expired("the list after Save"));
  check(saved.includes("From Settings") && (await row("Say Folder").count()) === 1, `its editor saves a new one and goes back to the list (${saved.join(", ")})`);
  await shot(sw, "quick-list.png");
  check((await sw.locator(".ui-page-intro").count()) === 1, "the page starts with what Quick Commands are");
  const edit = async () => {
    await sw.getByRole("button", { name: "Edit…" }).first().click();
    await title("Say Folder").waitFor({ timeout: 10_000 }).catch(expired("editing Say Folder"));
  };
  await edit();
  await shot(sw, "quick-edit.png");
  await sw.locator(".ui-title-band-back").click();
  await row("Say Folder").waitFor({ timeout: 10_000 }).catch(expired("the list after the back chevron"));
  await edit();
  await sw.keyboard.press("Escape");
  await row("Say Folder").waitFor({ timeout: 10_000 }).catch(expired("the list after Esc"));
  check((await until(() => title("Quick Commands").count(), (n) => n === 1)) === 1, "Edit… opens one in the page, titled with its name; the title bar's back chevron and Esc go back to the list");
  await sw.close();
  await win.evaluate(async (id) => {
    for (const q of (await window.cmd.call("quick.list", {})).commands) await window.cmd.call("quick.remove", { id: q.id });
    await window.cmd.call("window.close", { id });
  }, term.id);
  await until(item, (i) => !i);
});

await scenario("osc8", async () => {
  let term = null;
  let linked = null;
  try {
    await app.evaluate(({ dialog, shell }) => {
      globalThis.__opened = [];
      globalThis.__asked = [];
      globalThis.__restore = { box: dialog.showMessageBox, ext: shell.openExternal, path: shell.openPath };
      shell.openExternal = async (url) => void globalThis.__opened.push(url);
      shell.openPath = async (p) => (globalThis.__opened.push(p), "");
      dialog.showMessageBox = async (...args) => {
        const o = args.at(-1);
        globalThis.__asked.push({ message: o.message, detail: o.detail, buttons: o.buttons, sheet: args.length > 1 });
        return { response: o.cancelId ?? 1, checkboxChecked: false };
      };
    });
    term = await win.evaluate(() => window.cmd.call("window.open", { kind: "terminal", input: {} }));
    await tileIn(term.id);
    await select(term.id);
    const screen = win.locator(`.tile[data-pane="${term.id}"] .xterm-screen`);
    await screen.waitFor();
    await until(() => paneText(term.id, 5), (t) => /\S/.test(t));
    // The link's text fills the first row after `clear`, so a hover anywhere on it finds it.
    const printLink = async (uri, label) => {
      const { cols, rows } = (await win.evaluate(() => window.cmd.call("pane.list", {}))).find((p) => p.id === term.id);
      const text = label.repeat(cols).slice(0, cols - 2);
      await win.evaluate(([id, data]) => window.cmd.call("pane.write", { paneId: id, data }), [term.id, `clear; printf '\\e]8;;${uri}\\e\\\\${text}\\e]8;;\\e\\\\\\n'\r`]);
      await until(() => paneText(term.id, 5), (t) => t.startsWith(text.slice(0, 20)));
      // The core has it; the app's terminal draws it to a canvas a moment later (unreadable
      // here): a click that comes too early finds no link, and cmdClickRow0 is tried again.
      await win.waitForTimeout(200);
      return rows;
    };
    const cmdClickRow0 = async (rows) => {
      const box = await screen.boundingBox();
      const at = { x: box.x + box.width / 2, y: box.y + box.height / rows / 2 };
      // Come in from another row: xterm keeps what it found under the pointer for a row until
      // the pointer leaves it, so a retry along the same row would find no link again.
      await win.mouse.move(at.x - 20, at.y + (box.height / rows) * 3);
      await win.mouse.move(at.x, at.y, { steps: 3 });
      await win.waitForTimeout(150); // for xterm to see the hover before the click (not a read)
      await win.keyboard.down("Meta");
      await win.mouse.click(at.x, at.y);
      await win.keyboard.up("Meta");
    };
    // A click before xterm has seen the hover finds no link: click again until it does.
    let rows = await printLink("smb://example", "github.com ");
    let asked = [];
    for (let attempt = 0; attempt < 3 && !asked.length; attempt++) {
      await cmdClickRow0(rows);
      asked = await tryUntil(() => app.evaluate(() => globalThis.__asked), (a) => a.length > 0, 3000);
    }
    await shot(win, "open-policy-osc8.png");
    const opened = await app.evaluate(() => globalThis.__opened);
    check(asked.length === 1 && /^Open smb:\/\/example( in .+)?\?$/.test(asked[0].message) && asked[0].sheet && asked[0].buttons.at(-1) === "Cancel", `an OSC 8 smb: link asks first, in a sheet naming the real URL (${JSON.stringify(asked)})`);
    check(opened.length === 0, `Cancel opens nothing (${JSON.stringify(opened)})`);
    rows = await printLink(`http://localhost:${port}/osc8`, "link ");
    for (let attempt = 0; attempt < 3 && !linked; attempt++) {
      await cmdClickRow0(rows);
      linked = await tryUntil(() => win.evaluate(() => window.cmd.call("window.list", {})).then((l) => l.find((w) => w.kind === "browser" && w.state.url?.endsWith("/osc8"))), Boolean, 4000);
    }
    const after = await app.evaluate(() => globalThis.__asked.length);
    check(!!linked && after === 1, `an OSC 8 http link opens in a browser window, without asking (${linked?.state.url}, asked ${after}×)`);
  } finally {
    await app.evaluate(({ dialog, shell }) => globalThis.__restore && ((dialog.showMessageBox = globalThis.__restore.box), (shell.openExternal = globalThis.__restore.ext), (shell.openPath = globalThis.__restore.path)));
    for (const w of [term, linked]) if (w) await win.evaluate((id) => window.cmd.call("window.close", { id }), w.id);
  }
});

// A window that stops reading while its terminal prints a lot (a busy page,
// AR1-02-01): the PTY host holds a bounded amount for it, then tells it to resync, and the
// terminal shows what the core's copy shows, not a frozen or garbled screen.
await scenario("resync", async () => {
  let term = null;
  let core = null;
  try {
    await win.evaluate(() => {
      window.__resyncs = 0;
      // From the PTY host, which this window's terminals come from (from the core without one).
      window.cmd.host.onEvent((e) => void (e.ev === "resync" && window.__resyncs++));
      window.cmd.onEvent((e) => void (e.type === "pane.resync" && window.__resyncs++));
    });
    term = await win.evaluate(() => window.cmd.call("window.open", { kind: "terminal", input: {} }));
    await tileIn(term.id);
    await select(term.id);
    await until(() => paneText(term.id, 5), (t) => /\S/.test(t));
    // Asked from here while the window is stopped.
    core = await connect(path.join(home, "core.sock"));
    const coreScreen = () => core.client.call("pane.read", { paneId: term.id, lines: 8 }).then((r) => r.text);
    // The window stops reading: its thread busy for 4 s while the terminal prints (a debugger pause
    // doesn't do it: Electron keeps reading the window's socket meanwhile). Started from here, the window can't ask.
    const busy = win.evaluate(() => {
      for (const end = Date.now() + 4000; Date.now() < end; );
    });
    await core.client.call("pane.write", { paneId: term.id, data: "yes 'cmd keeps up' | head -c 20000000; echo resync-$((6*7))\r" });
    step("the window is busy while the terminal prints");
    await busy;
    for (const t0 = Date.now(); !(await coreScreen()).includes("resync-42"); ) {
      if (Date.now() - t0 > 60_000) throw new Error("the output never ended");
      await new Promise((r) => setTimeout(r, 50)); // a poll of the core, not a wait before a read
    }
    const lastRows = (t) => t.split("\n").map((l) => l.trimEnd()).filter(Boolean).slice(-4).join("\n");
    const want = lastRows(await coreScreen());
    const got = await until(() => win.evaluate((id) => window.__cmdTermScreen(id), term.id).then(lastRows), (t) => t === want, 20_000);
    const resyncs = await win.evaluate(() => window.__resyncs);
    check(resyncs > 0, `a window that stopped reading during 20 MB of output is told to resync (${resyncs}×)`);
    check(got === want, `and then shows what the core shows (${JSON.stringify(got)} vs ${JSON.stringify(want)})`);
  } finally {
    core?.close();
    if (term) {
      await win.evaluate((id) => window.cmd.call("window.close", { id }), term.id);
      await until(() => win.evaluate((id) => window.cmd.call("pane.list", {}).then((l) => l.some((p) => p.id === id)), term.id), (there) => !there); // the next scenario counts terminals
    }
  }
});

// The file window: the tree, and the keyboard driving it.
const rowsNow = () => win.locator(".tile.kind-files .ui-tree .ui-tree-row .ui-tree-name").allTextContents();
const rowsAre = (want) => (rows) => JSON.stringify(rows) === JSON.stringify(want);
await scenario("files", async () => {
  fw = await win.evaluate((p) => window.cmd.call("window.open", { kind: "files", input: { path: p } }), path.join(home, "files-fixture"));
  await tileIn(fw.id);
  await select(fw.id);
  await win.waitForSelector(".tile.kind-files .ui-tree .ui-tree-row");
  const selName = () => win.locator(".tile.kind-files .ui-tree .ui-tree-row[data-selected] .ui-tree-name").textContent();
  const filesPath = () => win.evaluate(() => window.cmd.call("window.list", {})).then((l) => l.find((w) => w.kind === "files").state.path);
  check(rowsAre(["sub-folder", "notes.txt"])(await until(rowsNow, rowsAre(["sub-folder", "notes.txt"]))), "file tree lists the folder, folders first");

  await win.locator(".tile.kind-files .ui-tree .ui-tree-row", { hasText: "sub-folder" }).dblclick();
  check(rowsAre(["sub-folder", "inner.txt", "notes.txt"])(await until(rowsNow, rowsAre(["sub-folder", "inner.txt", "notes.txt"]))), "double-clicking a folder expands it in place");

  // Keyboard: come from a terminal, then select the file window — arrows drive the tree.
  const firstPane = await win.evaluate(() => window.cmd.call("pane.list", {}).then((p) => p[0].id));
  await select(firstPane);
  await focusIn(firstPane);
  await select(fw.id);
  await focusIn(fw.id);
  await win.keyboard.press("Home");
  await win.keyboard.press("ArrowLeft"); // collapse
  check(rowsAre(["sub-folder", "notes.txt"])(await until(rowsNow, rowsAre(["sub-folder", "notes.txt"]))), "← collapses the selected folder (focus moved here from a terminal)");
  const selNameIs = async (want) => until(() => selName().catch(() => null), (n) => n === want);
  await win.keyboard.press("ArrowRight"); // expand
  await until(rowsNow, (r) => r.includes("inner.txt"));
  await win.keyboard.press("ArrowRight"); // into first child
  check((await selNameIs("inner.txt")) === "inner.txt", "→ expands, then steps into the folder");
  await win.keyboard.press("ArrowLeft");
  check((await selNameIs("sub-folder")) === "sub-folder", "← on a child jumps to its folder");
  await win.keyboard.type("n");
  check((await selNameIs("notes.txt")) === "notes.txt", "typing selects by name");
  await win.keyboard.press("Home");
  if (mac) {
    await selNameIs("sub-folder");
    await win.keyboard.press("Meta+ArrowDown");
    check((await until(filesPath, (p) => p.endsWith("sub-folder"))).endsWith("sub-folder"), "⌘↓ makes the folder the root");
    // ⌘↑ goes up from the root the window shows: wait until it shows the new one, not only
    // until the core has it (pressed before that, it went up from the old root, two levels).
    const inside = await until(rowsNow, rowsAre(["inner.txt"]));
    check(rowsAre(["inner.txt"])(inside), `⌘↓ shows the folder's contents (${inside.join(", ")})`);
    await focusIn(fw.id);
    await win.keyboard.press("Meta+ArrowUp");
    const fp = await until(filesPath, (p) => p.endsWith("files-fixture"));
    const sn = await selNameIs("sub-folder");
    check(fp.endsWith("files-fixture") && sn === "sub-folder", `⌘↑ goes back up and re-selects where you were (${path.basename(fp)}, ${sn})`);
  } else macOnly("⌘↓/⌘↑ in the file tree");
});

// The file window's menus: Add to Bookmarks, Move to Trash.
await scenario("files-menus", async () => {
  // Bookmarks: right-click → Add to Bookmarks; the toolbar's bookmark button lists them.
  {
    await app.evaluate(({ Menu }) => {
      globalThis.__bmPopup = Menu.prototype.popup;
      Menu.prototype.popup = function (o) {
        globalThis.__lastMenu = this.items.map((i) => i.label).filter(Boolean);
        this.items.find((i) => i.label === globalThis.__pick)?.click();
        o?.callback?.();
      };
      globalThis.__pick = "Add to Bookmarks";
    });
    await win.locator(".tile.kind-files .ui-tree .ui-tree-row", { hasText: "sub-folder" }).click({ button: "right" });
    const saved = await until(() => win.evaluate(() => window.cmd.call("ui.get", {})).then((u) => u["files.bookmarks"]), (b) => b?.length > 0);
    await app.evaluate(() => ((globalThis.__pick = null), (globalThis.__lastMenu = null)));
    await win.locator('.tile.kind-files [data-tip="Bookmarks"]').click();
    const listed = (await until(() => app.evaluate(() => globalThis.__lastMenu), Boolean)) ?? [];
    await app.evaluate(({ Menu }) => (Menu.prototype.popup = globalThis.__bmPopup));
    check(!!saved?.[0]?.path.endsWith("sub-folder") && saved[0].dir && listed.some((l) => l.startsWith("sub-folder —")),
      `a folder bookmarked from its menu is kept and listed by the bookmark button (${listed.slice(0, 3).join(", ")})`);
  }
  // Move to Trash asks first (answered Cancel): nothing moves.
  {
    await app.evaluate(({ Menu }) => {
      globalThis.__bmPopup = Menu.prototype.popup;
      Menu.prototype.popup = function (o) {
        this.items.find((i) => i.label === "Move to Trash (⌘⌫)")?.click();
        o?.callback?.();
      };
    });
    await win.locator(".tile.kind-files .ui-tree .ui-tree-row", { hasText: "notes.txt" }).click({ button: "right" });
    const askedTrash = await win.locator(".ui-alert .ui-alert-title").textContent({ timeout: 5000 });
    await win.locator(".ui-alert").getByRole("button", { name: "Cancel", exact: true }).click();
    await win.waitForTimeout(300); // Cancel must keep the file: give a wrong move time to show
    await app.evaluate(({ Menu }) => (Menu.prototype.popup = globalThis.__bmPopup));
    check(askedTrash === "Move “notes.txt” to the Trash?" && (await win.locator(".tile.kind-files .ui-tree .ui-tree-row", { hasText: "notes.txt" }).count()) === 1,
      `Move to Trash asks first, and Cancel keeps the file (${askedTrash})`);
  }
});

// Files open in the window that suits them: notes.txt → text window; edit and ⌘S.
await scenario("text", async () => {
  await win.locator(".tile.kind-files .ui-tree .ui-tree-row", { hasText: "notes.txt" }).dblclick();
  await win.waitForSelector(".tile.kind-text .cm-content");
  const editorText = () => win.locator(".tile.kind-text .cm-content").textContent();
  check((await until(editorText, (t) => t === "# hi")) === "# hi", "double-clicking a text file opens it in a text window (CodeMirror)");
  await win.locator(".tile.kind-text .cm-content").click();
  await focused(".tile.kind-text .cm-content");
  await win.keyboard.press("End");
  await win.keyboard.type(" there");
  await until(editorText, (t) => t === "# hi there");
  await menu("file.save");
  const notes = () => fs.readFileSync(path.join(home, "files-fixture", "notes.txt"), "utf8");
  check((await until(notes, (t) => t === "# hi there")) === "# hi there", "⌘S saves the text window");

  // Live: outside edits show up in the editor; new files show up in the tree.
  fs.writeFileSync(path.join(home, "files-fixture", "notes.txt"), "# changed by an agent\n");
  const live = (await until(editorText, (t) => t?.includes("changed by an agent"))) ?? "";
  check(live.includes("changed by an agent"), "the text window reloads live when the file changes on disk");
  fs.writeFileSync(path.join(home, "files-fixture", "zz-new-file.txt"), "new");
  const rows = await until(rowsNow, (r) => r.includes("zz-new-file.txt"));
  check(rows.includes("zz-new-file.txt"), "the file tree shows new files live");
});

// Markdown window: rendered, highlighted code, local image, live, ⌘E ⇄ editor.
const mdDir = path.join(home, "md-fixture");
fs.mkdirSync(mdDir, { recursive: true });
await scenario("markdown", async () => {
  // 1×1 PNG
  fs.writeFileSync(path.join(mdDir, "dot.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  fs.writeFileSync(path.join(mdDir, "README.md"), "# Hello cmd\n\nSome **bold** text and a [link](https://example.com).\n\n- [x] done\n- [ ] todo\n\n![dot](dot.png)\n\n```ts\nconst answer: number = 42;\n```\n");
  const md = await win.evaluate((p) => window.cmd.call("window.openTarget", { target: p }), path.join(mdDir, "README.md"));
  check(md.kind === "markdown", "README.md opens in a Markdown window");
  await tileIn(md.id);
  await select(md.id); // ⌘E below acts on the selected window
  await win.waitForSelector(".tile.kind-markdown .ui-doc h1");
  const h1 = await win.locator(".tile.kind-markdown .ui-doc h1").textContent();
  // Code highlighting waits for the language parser to load on demand.
  const tokens = await until(() => countOf(".tile.kind-markdown pre code span[class]"), (n) => n > 0);
  const imgOk = await until(() => win.locator(".tile.kind-markdown .ui-doc img").evaluate((img) => img.complete && img.naturalWidth === 1, null, { timeout: 10_000 }), Boolean, 5000);
  check(h1 === "Hello cmd" && tokens > 0, `Markdown renders with highlighted code (${tokens} tokens)`);
  check(imgOk, "relative images load through cmd-file:");
  fs.appendFileSync(path.join(mdDir, "README.md"), "\n## Added live\n");
  await win.waitForSelector(".tile.kind-markdown .ui-doc h2", { timeout: 10_000 });
  check(true, "Markdown re-renders live when the file changes");
  await menu("view.toggleEdit");
  await win.waitForSelector(`.tile.kind-text[data-pane="${md.id}"] .cm-content`, { timeout: 10_000 });
  check(true, "⌘E switches the same window to the editor");
  await menu("view.toggleEdit");
  await win.waitForSelector(`.tile.kind-markdown[data-pane="${md.id}"] .ui-doc h1`, { timeout: 10_000 });
  check(true, "⌘E switches back to the preview");
});

// JSON window: a tree, rows fold, ⌘E opens the editor at the selected row's line and back, live, JSON Lines.
await scenario("json", async () => {
  const opened = []; // closed at the end, passed or not (the window-kinds count)
  try {
  const jsonFile = path.join(mdDir, "data.json");
  fs.writeFileSync(jsonFile, JSON.stringify({ name: "cmd", list: [1, 2, 3], nested: { deep: { value: true } } }, null, 2) + "\n");
  const js = await win.evaluate((p) => window.cmd.call("window.openTarget", { target: p }), jsonFile);
  opened.push(js);
  check(js.kind === "json", "data.json opens in a JSON window");
  await tileIn(js.id);
  await select(js.id);
  const jsonTile = `.tile.kind-json[data-pane="${js.id}"]`;
  await win.waitForSelector(`${jsonTile} .json-row`);
  const keys = await until(() => win.locator(`${jsonTile} .json-key`).allTextContents(), (k) => k.join(",") === "name,list,nested,deep");
  check(keys.join(",") === "name,list,nested,deep", `the JSON tree opens two levels (${keys.join(", ")})`);
  await win.locator(`${jsonTile} .json-row`, { hasText: "deep" }).locator(".ui-twisty").click();
  await win.waitForSelector(`${jsonTile} .json-key:text-is("value")`, { timeout: 10_000 });
  check(true, "a row unfolds");
  await win.locator(`${jsonTile} .json-row`, { hasText: "value" }).click();
  await until(() => win.locator(`${jsonTile} .json-row.sel .json-key`).textContent().catch(() => null), (k) => k === "value"); // ⌘E opens at the selected row
  await menu("view.toggleEdit");
  await win.waitForSelector(`.tile.kind-text[data-pane="${js.id}"] .cm-content`, { timeout: 10_000 });
  const cursorLine = await until(() => win.evaluate((id) => document.querySelector(`.tile.kind-text[data-pane="${id}"] .cm-activeLine`)?.textContent ?? "", js.id), (l) => l.includes("value"));
  check(cursorLine.includes('"value": true'), `⌘E opens the editor at the selected row's line (${cursorLine.trim()})`);
  await menu("view.toggleEdit");
  await win.waitForSelector(`${jsonTile} .json-row.sel`, { timeout: 10_000 });
  const back = await until(() => win.locator(`${jsonTile} .json-row.sel .json-key`).textContent().catch(() => null), (k) => k === "value");
  check(back === "value", `⌘E back selects the value at the cursor (${back})`);
  fs.writeFileSync(jsonFile, '{"name": "cmd", "added": 1}\n');
  await win.waitForSelector(`${jsonTile} .json-key:text-is("added")`, { timeout: 10_000 });
  check(true, "the JSON tree re-renders live");
  fs.writeFileSync(jsonFile, '{"name": "cmd", "added": ');
  const banner = await win.waitForSelector(`${jsonTile} .ui-callout`, { timeout: 10_000 }).then(() => true, () => false);
  check(banner && (await win.locator(`${jsonTile} .json-key:text-is("added")`).count()) === 1, "a half-written file keeps the last good tree under a banner");
  const linesFile = path.join(mdDir, "events.jsonl");
  fs.writeFileSync(linesFile, '{"event":"start"}\n{"event":"stop"}\nnot json\n');
  const jl = await win.evaluate((p) => window.cmd.call("window.openTarget", { target: p }), linesFile);
  opened.push(jl);
  await tileIn(jl.id);
  await select(jl.id);
  await win.waitForSelector(`.tile.kind-json[data-pane="${jl.id}"] .json-row`);
  const lineRows = await until(() => win.locator(`.tile.kind-json[data-pane="${jl.id}"] .json-index`).allTextContents(), (r) => r.length >= 3);
  const unreadable = await until(() => countOf(`.tile.kind-json[data-pane="${jl.id}"] .json-invalid`), (n) => n === 1);
  check(jl.kind === "json" && lineRows.slice(0, 3).join(",") === "1,2,3" && unreadable === 1, `JSON Lines: a row per line, bad lines shown (${lineRows.join(", ")})`);
  await shot(win, "10-json.png");
  } finally {
    for (const w of opened) await win.evaluate((id) => window.cmd.call("window.close", { id }), w.id);
  }
});

await scenario("window-kinds", async () => {
  await menu("view.grid");
  const kinds = async () => [await countOf(".tile.kind-browser"), await countOf(".tile.kind-files"), await countOf(".tile.kind-text"), await countOf(".tile.kind-markdown")].join();
  await until(kinds, (k) => k === "1,1,1,1");
  await still();
  await shot(win, "10-window-kinds.png");
  check((await win.locator(".tile.kind-browser").count()) === 1 && (await win.locator(".tile.kind-files").count()) === 1 && (await win.locator(".tile.kind-text").count()) === 1 && (await win.locator(".tile.kind-markdown").count()) === 1, "browser, file, text and Markdown windows take part in the grid");
});

// The Stats widget (docs/49): opens on the core's stats, every number opens its detail with
// Back, and a command run in a terminal reaches the count without reopening anything.
await scenario("stats", async () => {
  const call = (m, p = {}) => win.evaluate(([m, p]) => window.cmd.call(m, p), [m, p]);
  const catalog = await call("stats.catalog");
  check(catalog.some((s) => s.id === "commands.runs") && catalog.some((s) => s.id === "agents.time"), `the core lists its stats (${catalog.length})`);
  const w = await call("window.open", { kind: "stats", input: {} });
  await menu("view.grid");
  const tile = win.locator(`.tile[data-pane="${w.id}"]`);
  const stats = await until(() => tile.locator(".ui-stat").count(), (n) => n >= 6);
  await still();
  await shot(win, "11-stats.png");
  check(stats >= 6, `the Stats widget shows its headline numbers (${stats})`);
  await tile.locator("button.ui-stat", { has: win.locator(".ui-stat-label", { hasText: /^Commands$/ }) }).click();
  const back = tile.locator('button[aria-label="Stats"]'); // its label hides when the tile is narrow
  const opened = await until(() => back.isVisible(), Boolean);
  await back.click();
  const closed = await until(() => tile.locator("button.ui-stat").count(), (n) => n >= 6);
  check(opened && closed >= 6, "a number opens its detail, and Back returns to the page");
  const runs = async () => (await call("stats.query", { stat: "commands.runs", range: "today" })).total;
  const before = await runs();
  const paneId = (await call("pane.list"))[0].id;
  await call("pane.write", { paneId, data: "true\r" });
  const after = await until(runs, (n) => n > before, 15_000);
  check(after > before, `a command run in a terminal is counted (${before} → ${after})`);
  await call("window.close", { id: w.id });
});

// A window whose view throws shows a fallback in its own tile (ErrorBoundary in
// WindowContent); the rest of the app stays live and terminals take input.
// __cmdBreakView is a test hook (windows/break.ts), absent in a packaged app.
await scenario("error-boundary", async () => {
  // Both windows on screen: the broken one's Reload button is clicked after typing in the terminal.
  await menu("view.grid");
  await win.waitForSelector(".main.mode-grid", { timeout: 10_000 });
  await still(); // the tiles glide and the terminals refit into the grid: click and type once they have
  const broken = (await win.evaluate(() => window.cmd.call("window.list", {}))).find((w) => w.kind === "markdown");
  const fallback = win.locator(`.tile[data-pane="${broken.id}"] .ui-viewstate[data-kind="error"]`);
  try {
    await win.evaluate((id) => window.__cmdBreakView(id, true), broken.id);
    const shown = await fallback.waitFor({ timeout: 10_000 }).then(() => true, () => false);
    check(shown && (await fallback.textContent()).includes("This window stopped working"), "a window whose view throws shows its fallback in its own tile");
    const term = win.locator(".tile.kind-terminal").first();
    const termId = await term.getAttribute("data-pane");
    await select(termId);
    // Typed only once the terminal has focus. Keys sent while the tile still settles can be lost
    // (the prompt shown, nothing echoed), so type again until the output arrives.
    let hasFocus = false;
    let text = "";
    for (let attempt = 0; attempt < 4 && !text.includes("still-live-42"); attempt++) {
      await term.locator(".xterm").click();
      hasFocus = await tryUntil(() => win.evaluate((id) => !!document.activeElement?.closest(`.tile[data-pane="${id}"] .xterm`), termId), Boolean, 3000);
      await win.keyboard.type("echo still-live-$((6*7))");
      await win.keyboard.press("Enter");
      text = await tryUntil(() => paneText(termId), (t) => t.includes("still-live-42"), 5000);
    }
    const screen = text.trim().split("\n").slice(-3).join(" ⏎ ");
    check(text.includes("still-live-42") && (await win.locator(".topbar, .statusbar").count()) > 0, `with one window broken, the rest of the app renders and a terminal takes input (focused: ${hasFocus}; screen: ${screen})`);
    await shot(win, "10b-error-boundary.png");
    await win.evaluate((id) => window.__cmdBreakView(id, false), broken.id);
    await fallback.locator("button", { hasText: "Reload Window" }).click();
    const back = await win.waitForSelector(`.tile.kind-markdown[data-pane="${broken.id}"] .ui-doc`, { timeout: 10_000 }).then(() => true, () => false);
    check(back && (await fallback.count()) === 0, "Reload Window mounts the view again");
  } finally {
    // A failed check must not leave the Markdown window broken for the scenarios after it (settings reads its .ui-doc).
    if (await fallback.count()) {
      await win.evaluate((id) => window.__cmdBreakView(id, false), broken.id);
      await fallback.locator("button", { hasText: "Reload Window" }).click().catch(() => {});
    }
  }
});

// New Text Editor: an untitled buffer whose text survives in the window's state;
// ⌘S asks where to save (the native panel is stubbed) and the window becomes that file's.
await scenario("untitled", async () => {
  const textWin = () => win.evaluate(() => window.cmd.call("window.list", {})).then((l) => l.filter((w) => w.kind === "text").sort((a, b) => b.createdAt - a.createdAt)[0]);
  // A new Untitled: in the core, then selected and shown (what ⌘W and typing act on).
  const newUntitled = async (not) => {
    await menu("file.newText");
    const w = await until(textWin, (w) => w?.title === "Untitled" && w.id !== not);
    if (w?.title === "Untitled") await until(selected, (s) => s === w.id);
    return w;
  };
  const draft = await newUntitled();
  check(draft?.title === "Untitled", "⇧⌘E opens an untitled text window");
  const untitled = win.locator(`.tile[data-pane="${draft.id}"] .cm-content`);
  await untitled.click();
  await focused(`.tile[data-pane="${draft.id}"] .cm-content`);
  await win.keyboard.type("scratch notes");
  check((await until(textWin, (w) => w.state.draft === "scratch notes")).state.draft === "scratch notes", "an untitled window keeps its unsaved text in the core");
  // ⌘W asks before losing that text (answered Cancel).
  const draftId = (await textWin()).id;
  await menu("file.close");
  const asked = await win.locator(".ui-alert .ui-alert-title").textContent({ timeout: 5000 });
  await win.locator(".ui-alert").getByRole("button", { name: "Cancel", exact: true }).click();
  await win.locator(".ui-alert").waitFor({ state: "detached" });
  await win.waitForTimeout(300); // Cancel must keep the window: give a wrong close time to show
  check(/without saving\?$/.test(asked ?? "") && (await textWin()).id === draftId, `⌘W on an untitled window with text asks first, and Cancel keeps it (${asked})`);
  const savedAs = path.join(home, "files-fixture", "scratch.txt");
  await app.evaluate(({ dialog }, p) => (dialog.showSaveDialog = async () => ({ canceled: false, filePath: p })), savedAs);
  await menu("file.save");
  const after = await until(textWin, (w) => w.title === "scratch.txt" && w.state.path === savedAs);
  await until(() => fs.existsSync(savedAs) && fs.readFileSync(savedAs, "utf8"), (t) => t === "scratch notes");
  check(fs.readFileSync(savedAs, "utf8") === "scratch notes" && after.title === "scratch.txt" && after.state.path === savedAs, "⌘S on an untitled window saves it where the panel says, and the window becomes that file's");
  await win.evaluate((id) => window.cmd.call("window.close", { id }), after.id);
  // An empty Untitled has nothing to lose: ⌘W closes it without asking.
  const emptyId = (await newUntitled(draftId)).id;
  await menu("file.close");
  const left = await until(() => win.evaluate(() => window.cmd.call("window.list", {})), (l) => !l.some((w) => w.id === emptyId));
  check((await win.locator(".ui-alert").count()) === 0 && !left.some((w) => w.id === emptyId), "⌘W closes an empty untitled window without asking");
});

// Embedded pages: browser pages and Magic widgets run in their own process, so
// they report presses and sideways scrolls (renderer/src/lib/embed.ts; browser pages
// through preload/guest.ts, widgets by postMessage). Magic widgets are staged
// with a widget and its data, so no model runs.
await scenario("embedded", async () => {
  const call = (m, p = {}) => win.evaluate(([m, p]) => window.cmd.call(m, p), [m, p]);
  const magic = [];
  try {
  for (const name of ["Alpha", "Beta"]) {
    const w = await call("window.open", { kind: "magic", input: {} });
    await call("window.update", {
      id: w.id,
      title: name,
      state: { prompt: name, phase: "ready", kind: "widget", html: '<div class="k-big" id="v">–</div><script>cmd.onData((d) => (v.textContent = d.text))</script>', source: null, refresh: 0, size: "m", lastData: { data: { text: `${name} data` }, at: Date.now() } },
    });
    magic.push(w.id);
  }
  await menu("view.grid");
  // One read waits 2 s at most: a read caught on a frame being replaced (a new CSP) tries again instead of using up until's time.
  const frameText = (id, sel) => win.frameLocator(`.tile[data-pane="${id}"] iframe.magic-frame`).locator(sel).textContent({ timeout: 2_000 }).catch(() => null);
  const widgetText = await until(() => frameText(magic[0], "#v"), (t) => t === "Alpha data");
  check(widgetText === "Alpha data", "a Magic widget renders its data in its sandboxed frame");

  // A theme change reaches widgets live: CSS variables, and colours drawn from JavaScript (cmd.onTheme).
  const themed = await call("window.open", { kind: "magic", input: {} });
  await call("window.update", {
    id: themed.id,
    title: "Themed",
    state: { prompt: "themed", phase: "ready", kind: "widget", html: '<canvas id="c"></canvas><script>cmd.onTheme(() => (c.dataset.bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim()))</script>', source: null, refresh: 0, size: "s", lastData: null },
  });
  const themedFrame = win.frameLocator(`.tile[data-pane="${themed.id}"] iframe.magic-frame`);
  const readTheme = () => themedFrame.locator("body").evaluate(() => ({ css: getComputedStyle(document.body).backgroundColor, js: document.getElementById("c")?.dataset.bg }), null, { timeout: 10_000 }).catch(() => ({}));
  const beforeTheme = await until(readTheme, (t) => !!t.js && !!t.css);
  const appearance = (await call("settings.get")).settings["theme.appearance"];
  await call("settings.set", { key: "theme.appearance", value: appearance === "light" ? "dark" : "light" });
  const afterTheme = await until(readTheme, (t) => t.css && t.css !== beforeTheme.css && t.js && t.js !== beforeTheme.js);
  await call("settings.set", { key: "theme.appearance", value: appearance });
  check(!!beforeTheme.js && afterTheme.css !== beforeTheme.css && afterTheme.js !== beforeTheme.js, `a theme change reaches a widget live, CSS and cmd.onTheme (${beforeTheme.js} → ${afterTheme.js})`);

  // Media: a widget's media origins are blocked by the frame's CSP until the person allows them.
  const radio = await call("window.open", { kind: "magic", input: {} });
  const radioHtml = '<div id="r">–</div><script>document.addEventListener("securitypolicyviolation",()=>r.textContent="blocked");const a=new Audio();a.onerror=()=>r.textContent==="–"&&(r.textContent="loaded");a.src="https://radio.invalid/live.aacp"</script>';
  await call("window.update", { id: radio.id, title: "Radio", state: { prompt: "radio", phase: "ready", kind: "widget", html: radioHtml, media: ["https://radio.invalid"], source: null, refresh: 0, size: "s", lastData: null } });
  const radioTile = win.locator(`.tile[data-pane="${radio.id}"]`);
  const radioText = () => frameText(radio.id, "#r");
  const asked = await until(() => radioTile.locator(".ui-webstage-cover").isVisible(), Boolean);
  const before = await until(radioText, (t) => t === "blocked");
  await radioTile.locator(".ui-webstage-cover .ui-button[data-variant=primary]").click();
  const after = await until(radioText, (t) => t === "loaded");
  await until(() => radioTile.locator(".ui-webstage-cover").count(), (n) => n === 0);
  const stored = await until(async () => (await call("window.list")).find((x) => x.id === radio.id).state.mediaAllowed, (m) => m?.[0] === "https://radio.invalid");
  check(asked && before === "blocked" && after === "loaded" && !(await radioTile.locator(".ui-webstage-cover").count()) && stored?.[0] === "https://radio.invalid", `a widget's media origins are asked for and then allowed by the frame's CSP (${asked}, ${before} → ${after})`);
  await call("window.close", { id: themed.id });

  // Links in a widget work only while its window is selected (underlined then): a click on
  // another window's link selects that window. Then a cmd browser window by default; the
  // default browser with open.links = "browser".
  const linked = await call("window.open", { kind: "magic", input: {} });
  const linkHtml = '<a id="l" href="https://link.invalid/a" target="_blank" style="display:block;padding:40px;text-decoration:none">link</a>';
  await call("window.update", { id: linked.id, title: "Links", state: { prompt: "links", phase: "ready", kind: "widget", html: linkHtml, source: null, refresh: 0, size: "s", lastData: null } });
  const firstPaneId = (await call("pane.list"))[0].id;
  await win.evaluate((id) => window.__cmdSelect?.(id), firstPaneId);
  const selected = () => win.evaluate(() => document.querySelector(".tile.sel")?.dataset.pane);
  await until(selected, (s) => s === firstPaneId);
  await still();
  const link = win.frameLocator(`.tile[data-pane="${linked.id}"] iframe.magic-frame`).locator("#l");
  const underline = () => link.evaluate((a) => getComputedStyle(a).textDecorationLine, null, { timeout: 10_000 }).catch(() => null);
  const linkWindows = async () => (await call("window.list")).filter((x) => x.kind === "browser" && JSON.stringify(x.state).includes("link.invalid"));
  const lockedLook = await until(underline, (u) => u === "none");
  await link.click({ timeout: 10_000 });
  const selectedNow = await until(selected, (s) => s === linked.id);
  const liveLook = await until(underline, (u) => u === "underline");
  const lockedOpened = (await linkWindows()).length;
  check(lockedLook === "none" && lockedOpened === 0 && selectedNow === linked.id && liveLook === "underline", `a widget's links wait until its window is selected, then show underlined (${lockedLook} → ${liveLook}, ${lockedOpened} opened)`);
  await link.click({ timeout: 10_000 });
  const inCmd = await until(linkWindows, (l) => l.length >= 1);
  await win.waitForTimeout(300); // one click, one window: give a second one time to show
  await app.evaluate(({ shell }) => {
    globalThis.__openExternal ??= shell.openExternal;
    shell.openExternal = async (u) => void (globalThis.__opened = u);
  });
  await call("settings.set", { key: "open.links", value: "browser" });
  await win.evaluate((id) => window.__cmdSelect?.(id), linked.id);
  await until(selected, (s) => s === linked.id);
  await until(underline, (u) => u === "underline");
  await link.click({ timeout: 10_000 });
  const external = await until(() => app.evaluate(() => globalThis.__opened), Boolean);
  check(inCmd.length === 1 && (await linkWindows()).length === 1 && external === "https://link.invalid/a", `a widget link opens a cmd browser window, or the default browser per open.links (${inCmd.length}, ${external})`);
  await app.evaluate(({ shell }) => (shell.openExternal = globalThis.__openExternal));
  await call("settings.reset", { key: "open.links" });
  for (const w of [linked, ...inCmd]) await call("window.close", { id: w.id });
  await still(600);

  // A click selects the window it lands in: wait for that, and return what is selected.
  const clickIn = async (loc, id) => {
    const b = await loc.boundingBox();
    await win.mouse.click(b.x + b.width / 2, b.y + b.height * 0.6);
    return until(selected, (s) => s === id, 5000);
  };
  const frame = (id) => win.locator(`.tile[data-pane="${id}"] iframe.magic-frame`);
  const page = win.locator(".tile.kind-browser webview");
  const pageId = await win.locator(".tile.kind-browser").getAttribute("data-pane");
  const term = win.locator(".tile.kind-terminal .xterm").first();
  const termId = await win.locator(".tile.kind-terminal").first().getAttribute("data-pane");
  const order = [];
  for (const [loc, id] of [[term, termId], [frame(magic[0]), magic[0]], [frame(magic[1]), magic[1]], [page, pageId], [frame(magic[0]), magic[0]]]) {
    order.push((await clickIn(loc, id)) === id);
  }
  check(order.every(Boolean), `clicking from one embedded page into the next selects each window (${order.map((x) => (x ? "✓" : "✗")).join(" ")})`);

  // Right-click in a widget opens its window's menu (host.js reports it; the native menu is stubbed to record and pick).
  await app.evaluate(({ Menu }) => {
    globalThis.__menuPopup ??= Menu.prototype.popup;
    Menu.prototype.popup = function (o) {
      globalThis.__lastMenu = this.items.map((i) => i.label).filter(Boolean);
      this.items.find((i) => i.label === globalThis.__pick)?.click();
      o?.callback?.();
    };
  });
  await app.evaluate(() => (globalThis.__pick = "Change…"));
  const b0 = await frame(magic[0]).boundingBox();
  await win.mouse.click(b0.x + b0.width / 2, b0.y + b0.height / 2, { button: "right" });
  const titleInput = win.locator(`.tile[data-pane="${magic[0]}"] .tile-title-input`);
  await titleInput.waitFor({ timeout: 10_000 });
  const menuItems = await app.evaluate(() => globalThis.__lastMenu);
  await until(selected, (s) => s === magic[0], 5000);
  check(menuItems[0] === "Change…" && menuItems.includes("Copy Request") && (await selected()) === magic[0], `right-click in a Magic widget opens its window's menu, Change first (${menuItems.slice(0, 3).join(", ")}…)`);
  const isFocused = (loc) => until(() => loc.evaluate((el) => el === document.activeElement).catch(() => false), Boolean, 5000);
  check(await isFocused(titleInput), "Change from that menu edits the title bar, focused");
  await win.keyboard.press("Escape");
  check(!(await until(() => titleInput.count(), (n) => n === 0, 5000)), "Esc puts the title back");
  await app.evaluate(({ Menu }) => (Menu.prototype.popup = globalThis.__menuPopup));

  await clickIn(frame(magic[0]), magic[0]);
  await menu("view.magicChange");
  const input = win.locator(`.tile[data-pane="${magic[0]}"] .tile-title-input`);
  await input.waitFor({ timeout: 10_000 });
  check(await isFocused(input), "⌘L (a menu command) opens Change in the selected Magic widget's title bar, even with the widget focused");
  await win.keyboard.press("Escape");

  await menu("view.strip");
  await still(800);
  const offset = () => win.evaluate(() => document.querySelector(".windows-scroller").scrollLeft);
  const scrolls = async (loc, id) => {
    await select(id); // the strip reveals it
    await still(700);
    const b = await loc.boundingBox();
    await win.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    for (const dx of [60, -60]) {
      const before = await offset();
      for (let i = 0; i < 3; i++) await win.mouse.wheel(dx, 0), await win.waitForTimeout(16); // a frame between wheel events, as a trackpad sends them
      // The page forwards the wheel to the strip by IPC: on a slow runner it lands later.
      const moved = (await until(offset, (o) => o !== before, 1500)) !== before;
      await still(300); // let it snap back to a window
      if (moved) return true;
    }
    return false;
  };
  check(await scrolls(frame(magic[0]), magic[0]), "sideways scrolling over a Magic widget scrolls the strip");
  check(await scrolls(page, pageId), "sideways scrolling over a browser page scrolls the strip");
  } finally {
    await menu("view.grid");
    for (const id of magic) await call("window.close", { id }).catch(() => {});
  }
});

// Magic v2 (docs/14-magic-v2.md): cmd.state survives the frame, the app renders
// previews for the core, and a widget folder's data.ts runs in the core (Deno,
// validated against its schema). The folder is staged as a revision and brought
// back with magic.restore, the path a real build ends in; no model runs.
await scenario("magic", async () => {
  const call = (m, p = {}) => win.evaluate(([m, p]) => window.cmd.call(m, p), [m, p]);
  // Every widget on screen: the edit view below is opened by a click on its window.
  await menu("view.grid");
  await win.waitForSelector(".main.mode-grid", { timeout: 10_000 });
  const rt = await call("magic.runtime");
  check(rt.previewer === "app", `the app renders widget previews for the core (${rt.previewer})`);

  // cmd.state: kept by the core, there again in a new frame.
  const kept = await call("window.open", { kind: "magic", input: {} });
  const counter = (v) => `<div id="k"></div><script>/*${v}*/const n=(cmd.state.get("n")||0)+1;cmd.state.set("n",n);k.textContent=String(n)</script>`;
  await call("window.update", { id: kept.id, title: "Kept", state: { prompt: "kept", phase: "ready", kind: "widget", html: counter(1), refresh: 0, size: "s", lastData: null } });
  const storedN = await until(async () => (await call("window.list")).find((x) => x.id === kept.id).state.kv?.n, (n) => n === 1);
  await call("window.update", { id: kept.id, state: { html: counter(2) } });
  const keptText = () => win.frameLocator(`.tile[data-pane="${kept.id}"] iframe.magic-frame`).locator("#k").textContent({ timeout: 10_000 }).catch(() => null);
  const shownN = await until(keptText, (t) => t === "2");
  check(storedN === 1 && shownN === "2", `cmd.state is kept by the core across frames (${storedN}, ${shownN})`);
  await call("window.close", { id: kept.id });

  const deno = rt.deno;
  if (!deno) console.log("  (skipped: no Deno for widget data)");
  else {
    const w = await call("window.open", { kind: "magic", input: {} });
    const dir = path.join(home, "widgets", w.id);
    const files = {
      "manifest.json": JSON.stringify({ cmd: 2, kind: "widget", title: "Counter", size: "s", refresh: 0, config: [{ key: "start", title: "Start", type: "number", default: 40 }] }),
      "data.ts": 'import { s, type Infer } from "cmd";\nexport const schema = s.object({ n: s.number() });\nexport type Data = Infer<typeof schema>;\nexport default async (c: { start: number }): Promise<Data> => ({ n: c.start + 2 });\n',
      "view.html": '<div class="k-big" id="n">–</div>',
      "view.ts": 'import type { Data } from "./data.ts";\nconst el = document.getElementById("n")!;\ncmd.onData<Data>((d) => { el.textContent = String(d.n); });\n',
    };
    const rev = path.join(dir, "revisions", "0001");
    for (const [f, t] of Object.entries(files)) {
      fs.mkdirSync(path.join(rev, "files"), { recursive: true });
      fs.writeFileSync(path.join(rev, "files", f), t);
    }
    fs.writeFileSync(path.join(rev, "meta.json"), JSON.stringify({ n: 1, at: Date.now(), prompt: "a counter", ok: true }));
    await call("window.update", { id: w.id, state: { prompt: "a counter", phase: "ready", widgetId: w.id } });
    await call("magic.restore", { id: w.id, revision: 1 });
    const frameN = () => win.frameLocator(`.tile[data-pane="${w.id}"] iframe.magic-frame`).locator("#n").textContent({ timeout: 10_000 }).catch(() => "");
    let shown = await until(frameN, (t) => t === "42", 20_000);
    const st = await until(async () => (await call("window.list")).find((x) => x.id === w.id), (x) => x.title === "Counter" && x.state.hasData && x.state.revision === 2, 5000);
    check(shown === "42" && st.title === "Counter" && st.state.hasData && st.state.revision === 2, `a widget's data.ts runs in the core and its typed view shows it (${shown}, ${st.title}, v${st.state.revision})`);

    // Its settings reach data.ts.
    await call("magic.config", { id: w.id, values: { start: 98 } });
    shown = await until(frameN, (t) => t === "100", 20_000);
    check(shown === "100", `a widget's settings reach its data (${shown})`);

    // ⌘E: the edit view, with its versions; ⌘E again: back to the widget.
    await win.locator(`.tile[data-pane="${w.id}"]`).click({ position: { x: 20, y: 10 } });
    await until(() => win.evaluate(() => document.querySelector(".tile.sel")?.dataset.pane), (s) => s === w.id, 5000);
    await menu("view.toggleEdit");
    const tile = win.locator(`.tile[data-pane="${w.id}"]`);
    const versions = await until(() => tile.locator(".magic-revision").count(), (n) => n === 2);
    const tabs = await until(() => tile.locator(".ui-tb-seg [role=radio]").allTextContents(), (t) => t.join(",").startsWith("Changes,Settings,Files,Health"), 5000);
    // A narrow tile (CI's smaller screen) compacts the tabs into a popup.
    const settingsTab = tile.locator(".ui-tb-seg [role=radio]", { hasText: "Settings" });
    if (await settingsTab.isVisible()) await settingsTab.click();
    else {
      await tile.locator(".ui-tb-seg-pop").click();
      await win.getByRole("menuitemradio", { name: "Settings" }).click();
    }
    const fields = await until(() => tile.locator(".ui-row").allTextContents(), (f) => f.some((x) => x.includes("Start")));
    await shot(win, "magic-edit.png");
    await menu("view.toggleEdit");
    await until(() => tile.locator(".magic-edit").count(), (n) => n === 0);
    check(versions === 2 && tabs.join(",").startsWith("Changes,Settings,Files,Health") && fields.some((f) => f.includes("Start")) && !(await tile.locator(".magic-edit").count()), `⌘E shows a widget's edit view (versions, settings) and back (${versions}, ${tabs.join("/")})`);
    // Closed from the menu: the first time, a toast says where it went (lib/actions.ts).
    await menu("file.close");
    await until(async () => (await call("window.list")).some((x) => x.id === w.id), (on) => !on, 5000);
    const closedToast = await until(() => win.locator(".ui-toast-text").allTextContents(), (l) => l.some((x) => x.startsWith("Closed “Counter”")), 5000);
    check(closedToast.includes("Closed “Counter”. It's in New… under Made by you."), `closing a made window says it's in New… under Made by you (${closedToast.join(" | ")})`);

    // The menus name windows (docs/63): File has New… and Make a Window with Magic…; there is no Widgets menu.
    const menuLabels = await app.evaluate(({ Menu }) => Object.fromEntries(Menu.getApplicationMenu().items.map((m) => [m.label, m.submenu?.items.filter((i) => i.visible && i.type !== "separator").map((i) => i.label) ?? []])));
    check(
      !("Widgets" in menuLabels) && menuLabels.File.includes("New…") && menuLabels.File.includes("Make a Window with Magic…") && !Object.values(menuLabels).flat().some((l) => /widget|library/i.test(l)),
      `File has New… and Make a Window with Magic…, and no menu says widget or Library (${Object.keys(menuLabels).join(", ")})`,
    );

    // New… (⌘N): the windows, then Made by you, then Magic; a made window's row has its actions (⋯, right-click, ⌃↵).
    const labels = () => win.locator(".palette-list .palette-label").allTextContents();
    const groupOf = () => win.locator(".palette-list .palette-group").allTextContents();
    const row = (label) => win.locator(".palette-list li[role=option]", { has: win.locator(`.palette-label:text-is("${label}")`) });
    const made = () => call("widget.list").then((l) => l.filter((e) => e.source === "yours").map((e) => e.title).sort());
    const openNew = async () => {
      await menu("file.new");
      await win.waitForSelector(".palette .palette-input", { timeout: 10_000 });
    };
    // Typing picks the row (Enter and ⌃↵ act on the highlighted one): wait until the filter made it the one.
    const highlight = async (label) => {
      await win.mouse.move(0, 0); // off the list, so a row under the pointer doesn't take the highlight
      await win.locator(".palette-input").fill(label);
      await win.waitForSelector(`.palette-list li.on .palette-label:text-is("${label}")`, { timeout: 10_000 }).catch(expired(`${label} highlighted`));
    };
    const pickAction = async (name) => {
      await win.locator("[role=menuitem]").first().waitFor({ timeout: 10_000 });
      const items = await win.locator("[role=menuitem]").allTextContents();
      await win.getByRole("menuitem", { name }).click();
      return items;
    };
    await openNew();
    const offered = await until(labels, (o) => o.at(-1) === "Make a Window with Magic" && o.includes("Counter"), 5000);
    const groups = (await groupOf()).filter(Boolean);
    await win.mouse.move(0, 0);
    if (process.env.E2E_SHOTS) await win.waitForTimeout(500); // the rows' symbols load from macOS (for the screenshot)
    // Scrolled to the end, for the shot: Made by you and Magic.
    await win.locator(".palette-list").evaluate((el) => (el.scrollTop = el.scrollHeight));
    await shot(win, "new-picker.png");
    check(
      offered[0] === "Terminal" && offered.includes("Files") && !offered.includes("File Browser") && offered.indexOf("Counter") > offered.indexOf("Agent Activity") && offered.at(-1) === "Make a Window with Magic" && groups.join(",") === "Windows,Made by you",
      `New… lists the windows, then Made by you, then Magic (${groups.join(", ")}: ${offered.join(", ")})`,
    );

    // Rename… from a right-click: a dialog over the picker, which stays open.
    await row("Counter").click({ button: "right" });
    const actions = await pickAction("Rename…");
    check(actions.join(",") === "Rename…,Duplicate,Show in Finder,Delete…", `a made window's row has Rename…, Duplicate, Show in Finder and Delete… (${actions.join(", ")})`);
    const renameDialog = win.locator(".ui-dialog", { hasText: "Rename Window" });
    await renameDialog.locator("input").fill("Tally");
    await renameDialog.locator("input").press("Enter");
    const renamed = await until(made, (l) => l.join(",") === "Tally");
    await until(labels, (o) => o.includes("Tally"));
    check(renamed.join(",") === "Tally" && (await win.locator(".palette").count()) === 1, `Rename… renames it, and New… stays open (${renamed.join(", ")})`);

    // Duplicate from ⌃↵ on the highlighted row.
    await highlight("Tally");
    await win.locator(".palette-input").press("Control+Enter");
    await pickAction("Duplicate");
    const twins = await until(made, (l) => l.join(",") === "Tally,Tally copy");
    check(twins.join(",") === "Tally,Tally copy", `Duplicate makes a copy (${twins.join(", ")})`);

    // Delete… from the highlighted row's ⋯, confirmed.
    await highlight("Tally copy");
    await win.locator(".palette-list li.on .palette-more").click();
    await pickAction("Delete…");
    const confirmDelete = win.locator(".ui-dialog", { hasText: "Delete “Tally copy”?" });
    await confirmDelete.getByRole("button", { name: "Delete" }).click();
    const left = await until(made, (l) => l.join(",") === "Tally");
    check(left.join(",") === "Tally", `Delete… asks, then deletes it (${left.join(", ")})`);

    // Pressing its row puts it on the board again, under the sidebar's Windows.
    await highlight("Tally");
    await win.keyboard.press("Enter");
    const back = await until(async () => (await call("window.list")).find((x) => x.kind === "magic" && x.title === "Tally" && x.state.phase === "ready"), Boolean);
    await gone(".palette");
    const listed = await until(async () => (await call("widget.list")).find((e) => e.title === "Tally"), (l) => back && l?.windows.includes(back.id), 5000);
    const madeRow = await until(async () => (await win.locator(".sb-windows").textContent().catch(() => "")) ?? "", (t) => t.includes("Tally"), 5000);
    check(!!back && listed?.windows.includes(back.id) && madeRow.includes("Tally") && (await countOf(".sb-widgets")) === 0, `a made window comes back from New…, on the board and under the sidebar's Windows (${listed?.windows.length})`);
    await call("window.close", { id: back.id });

    // Typing finds a window: Enter opens it.
    await openNew();
    await highlight("Timer");
    await win.keyboard.press("Enter");
    const timer = await until(async () => (await call("window.list")).find((x) => x.kind === "timer"), Boolean);
    await gone(".palette");
    check(!!timer && (await win.locator(".palette").count()) === 0, `New… opens what you type (timer ${!!timer}, palette ${await win.locator(".palette").count()})`);
    // The Timer is a built-in plugin (plugins/timer) under its old kind: its view half draws it, and Start runs it in its core half.
    const timerTile = win.locator(`.tile[data-pane="${timer?.id}"] [data-plugin="cmd.timer"]`);
    await timerTile.locator(".ui-dial").waitFor({ timeout: 10_000 }).catch(expired("the Timer's dial"));
    await timerTile.locator(".ui-tb-button", { hasText: "Start" }).click().catch(() => {});
    const running = await until(async () => (await call("window.list")).find((x) => x.id === timer?.id)?.state?.endsAt, Boolean);
    check(!!running && (await timerTile.locator(".ui-dial-caption").textContent().catch(() => ""))?.startsWith("ends "), `the Timer, a built-in plugin, draws its dial and starts (${running})`);
    if (timer) await call("window.close", { id: timer.id });
    // Now Playing too (plugins/nowplaying): its view draws what its core half reads (here: whatever this Mac plays, or nothing).
    const np = await call("window.open", { kind: "nowplaying" });
    const npTile = win.locator(`.tile[data-pane="${np?.id}"] [data-plugin="cmd.nowplaying"]`);
    const drawn = await npTile.locator(".np, .ui-viewstate").first().waitFor({ timeout: 10_000 }).then(() => true, () => false);
    check(np?.kind === "nowplaying" && drawn, `Now Playing, a built-in plugin, opens under its old kind and draws (${np?.kind}, ${drawn})`);
    if (np) await call("window.close", { id: np.id });

    // Built-in windows: Live Diff shows a repository's changes; Agent Activity opens from New… too.
    const repo = path.join(home, "diff-repo");
    fs.mkdirSync(repo, { recursive: true });
    const g = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd: repo, stdio: "pipe" });
    g("init", "-q", "-b", "main");
    fs.writeFileSync(path.join(repo, "a.txt"), "one\n");
    g("add", "-A");
    g("commit", "-q", "-m", "init");
    fs.writeFileSync(path.join(repo, "a.txt"), "two\n");
    fs.writeFileSync(path.join(repo, "b.txt"), "new\n");
    const ld = await call("widget.add", { ref: "type:diff" });
    await call("window.update", { id: ld.id, state: { path: repo } });
    const ldTile = win.locator(`.tile[data-pane="${ld.id}"]`);
    const ldFiles = await until(() => ldTile.locator(".ui-list-row-name").allTextContents(), (f) => f.join(",") === "a.txt,b.txt");
    const ldLines = await until(() => ldTile.locator(".ui-diff-line[data-kind=add]").allTextContents(), (l) => l.includes("+two") && l.includes("+new"));
    check(ldFiles.join(",") === "a.txt,b.txt" && ldLines.includes("+two") && ldLines.includes("+new"), `Live Diff shows a repository's changes, untracked files too (${ldFiles.join(", ")})`);
    const aa = await call("widget.add", { ref: "type:agents" });
    await win.locator(`.tile[data-pane="${aa.id}"] .ui-view`).waitFor({ timeout: 10_000 });
    // Its scope is the title bar's menu, as in the other list widgets.
    const aaScope = await until(async () => (await win.locator(`.tile[data-pane="${aa.id}"] .tile-menu`).textContent()) ?? "", (t) => t.includes("This Workspace"));
    const inWindows = await until(async () => (await win.locator(".sb-windows").textContent()) ?? "", (t) => t.includes("Agent Activity") && t.includes("Changes · diff-repo"));
    check(inWindows.includes("Agent Activity") && inWindows.includes("Changes · diff-repo") && aaScope.includes("This Workspace"), `Agent Activity and Live Diff are listed under the sidebar's Windows, Agent Activity's scope in its title bar (${aaScope})`);
    await call("window.close", { id: ld.id });
    await call("window.close", { id: aa.id });

    // Status and notifications from data.ts; actions from the view (after a click only).
    const b = await call("window.open", { kind: "magic", input: {} });
    const bdir = path.join(home, "widgets", b.id, "revisions", "0001");
    const bfiles = {
      "manifest.json": JSON.stringify({ cmd: 2, kind: "widget", title: "Builds", size: "s", refresh: 0, config: [{ key: "fail", title: "Failing", type: "number", default: 0 }] }),
      "data.ts": 'import { s, status, notify, type Infer } from "cmd";\nexport const schema = s.object({ fail: s.number() });\nexport type Data = Infer<typeof schema>;\nexport default async (c: { fail: number }): Promise<Data> => {\n  status({ text: c.fail ? `${c.fail} failing` : "all good", tone: c.fail ? "bad" : "good" });\n  if (c.fail) notify({ key: `fail-${c.fail}`, title: "Build failed", body: `run ${c.fail}` });\n  return { fail: c.fail };\n};\n',
      "view.html": '<button class="k-btn" id="go">Rerun</button>',
      "view.ts": 'import type { Data } from "./data.ts";\ncmd.terminal("echo refused-without-a-click");\ndocument.getElementById("go")!.onclick = () => cmd.terminal("echo clicked-rerun");\ncmd.onData<Data>(() => {});\n',
    };
    fs.mkdirSync(path.join(bdir, "files"), { recursive: true });
    for (const [f, t] of Object.entries(bfiles)) fs.writeFileSync(path.join(bdir, "files", f), t);
    fs.writeFileSync(path.join(bdir, "meta.json"), JSON.stringify({ n: 1, at: Date.now(), prompt: "builds", ok: true }));
    await call("window.update", { id: b.id, state: { prompt: "builds", phase: "ready", widgetId: b.id } });
    await call("magic.restore", { id: b.id, revision: 1 });
    const btile = win.locator(`.tile[data-pane="${b.id}"]`);
    const bstate = async () => (await call("window.list")).find((x) => x.id === b.id).state;
    const statusText = () => btile.locator(".tile-status").textContent({ timeout: 10_000 }).then((t) => t ?? "", () => "");
    await until(statusText, (t) => t.includes("all good"), 15_000);
    await until(() => btile.locator('.mark[data-tone="success"]:not(.has-light)').count(), (n) => n === 1, 5000);
    check((await statusText()).includes("all good") && (await btile.locator('.mark[data-tone="success"]:not(.has-light)').count()) === 1, `a widget's status line shows in its title bar, its icon tinted, no light (${await statusText()})`);

    // Select another window, so the news isn't seen at once.
    const other = (await call("pane.list"))[0];
    await win.evaluate((id) => window.__cmdSelect?.(id), other.id);
    await until(() => win.evaluate(() => document.querySelector(".tile.sel")?.dataset.pane), (s) => s === other.id, 5000);
    await call("magic.config", { id: b.id, values: { fail: 1 } });
    await until(bstate, (st) => !!st.attention, 15_000);
    await until(statusText, (t) => t.includes("Build failed"), 5000);
    const marked = (await bstate()).attention;
    await shot(win, "magic-attention.png");
    check(marked?.text === "Build failed" && (await statusText()).includes("Build failed"), `a widget's notification marks its window until seen (${marked?.text}, ${await statusText()})`);
    // Looking at it (selected, with the app in front) is seeing it. (The status line coming
    // back once the news is seen: fields.test.ts.)
    await win.evaluate((id) => window.__cmdSelect?.(id), b.id);
    check(!(await until(bstate, (st) => !st.attention)).attention, "looking at the widget clears its news");

    // cmd.terminal: refused at load, typed (not run) into a new terminal after a click.
    const known = new Set((await call("pane.list")).map((p) => p.id));
    const before = known.size;
    const bframe = win.frameLocator(`.tile[data-pane="${b.id}"] iframe.magic-frame`);
    // The widget acts only while its window is active (host.js locked(), the host's "active" message, after the select).
    await bframe.locator("html.k-active").waitFor({ state: "attached", timeout: 10_000 });
    await bframe.locator("#go").click();
    const panes = await until(() => call("pane.list"), (p) => p.length !== before);
    const fresh = panes.filter((p) => !known.has(p.id));
    const typed = await until(async () => (fresh.length ? (await call("pane.read", { paneId: fresh.at(-1).id })).text ?? "" : ""), (t) => t.replace(/\s+/g, "").includes("clicked-rerun"));
    // A long prompt (CI's hostname) wraps the typed line in a narrow terminal: compared without line breaks.
    const flat = typed.replace(/\s+/g, "");
    check(panes.length === before + 1 && flat.includes("echoclicked-rerun") && !flat.includes("refused"), `cmd.terminal types a command into a new terminal only after a click (${panes.length - before} new; ${JSON.stringify(flat.slice(-120))})`);
    await call("pane.kill", { paneId: fresh.at(-1).id }).catch(() => {});
    await call("window.close", { id: b.id });
  }
});

// Settings: its own native window (⌘,), generated from the schema; changes apply live.
await scenario("settings", async () => {
  const opened = app.waitForEvent("window");
  await menu("app.settings");
  const sw = await opened;
  sw.on("pageerror", (e) => console.log("settings pageerror:", e.message));
  await sw.waitForSelector(".ui-split-pane .ui-list-row");
  const allPages = ["Appearance", "Windows", "Terminal", "Opening Files", "Notifications", "AI & Agents", "Magic", "Browser", "Keyboard Shortcuts", "Updates & About"];
  const pages = await until(() => sw.locator(".ui-split-pane .ui-list-row-name").allTextContents(), (p) => allPages.every((x) => p.includes(x)), 5000);
  check(["Appearance", "Windows", "Terminal", "Opening Files", "Notifications", "AI & Agents", "Magic", "Browser", "Keyboard Shortcuts", "Updates & About"].every((p) => pages.includes(p)), `settings has its pages (${pages.join(", ")})`);

  // AI & Agents: a row per provider, models only once it has a key. Keys typed here are
  // checked with the provider first; this one goes in as `cmd settings secret`
  // does, so the run needs no network. Stored outside settings.json, shown as a hint.
  await sw.locator(".ui-split-pane .ui-list-row", { has: sw.getByText("AI & Agents", { exact: true }) }).click();
  await sw.waitForSelector(".ui-row-title:has-text('Anthropic')");
  const rowTitles = () => sw.locator(".ui-row-name").allTextContents();
  let titles = await until(rowTitles, (t) => t.includes("Anthropic") && t.includes("OpenAI"), 5000);
  check(titles.includes("Anthropic") && titles.includes("OpenAI") && !titles.includes("Model"), `AI lists the providers, and no models before a key (${titles.join(", ")})`);
  const rpc = (m, p = {}) => win.evaluate(([m, p]) => window.cmd.call(m, p), [m, p]);
  await rpc("secrets.set", { key: "ai.openai.apiKey", value: "sk-e2e-not-a-real-key-1234" });
  await sw.waitForSelector(".ui-secret-stored");
  titles = await until(rowTitles, (t) => t.includes("Model") && t.includes("Fast model"));
  await until(() => sw.locator(".ui-secret-stored").textContent(), (t) => t === "••••1234", 5000);
  const keyStatus = (await rpc("secrets.status", {}))["ai.openai.apiKey"];
  const settingsFile = fs.readFileSync(path.join(home, "settings.json"), "utf8");
  check(
    keyStatus.set && keyStatus.hint === "…1234" && (await sw.locator(".ui-secret-stored").textContent()) === "••••1234" && !settingsFile.includes("sk-e2e") && fs.existsSync(path.join(home, "secrets.json")),
    "an API key is stored outside settings.json and shown only as a hint",
  );
  check(titles.includes("Model") && titles.includes("Fast model"), "a key brings its provider's models");
  await rpc("secrets.set", { key: "ai.openai.apiKey", value: null });
  await shot(sw, "5-settings-terminal.png");
  const page = (name) => sw.locator(".ui-split-pane .ui-list-row", { has: sw.getByText(name, { exact: true }) }).click();
  const row = (title) => sw.locator(".ui-row", { has: sw.locator(".ui-row-title", { hasText: title }) });
  const saved = () => JSON.parse(fs.readFileSync(path.join(home, "settings.json"), "utf8").replace(/^\/\/.*$/gm, ""));
  // fn may be async: until awaits it (a bare !fn() on a promise would pass at once).
  // A file read mid-write throws: that's "not yet".
  const waitFor = async (fn, what) => check(await until(() => Promise.resolve().then(fn).catch(() => false), Boolean), what);

  // Notifications: whether macOS shows them at all, read from macOS (Electron's bundle id in a dev build).
  await page("Notifications");
  const macos = sw.locator(".ui-row-title", { hasText: /^Notifications (are on|aren't on yet|are quiet|are off)$/ });
  await macos.waitFor();
  check(await macos.count() === 1, `Notifications says whether macOS shows them (${await macos.textContent()})`);
  await shot(sw, "5-settings-notifications.png");
  await page("AI & Agents");

  // AI & Agents → Hooks: the fixture's Claude config, and Install writes cmd's hook into it.
  const claudeRow = sw.locator(".ui-row", { has: sw.locator(".ui-row-title", { hasText: "Claude Code" }) });
  await claudeRow.locator("button", { hasText: "Install" }).click();
  await claudeRow.locator("button", { hasText: "Remove" }).waitFor();
  const claudeSettings = await until(() => { try { return JSON.parse(fs.readFileSync(path.join(transcripts, ".claude", "settings.json"), "utf8")); } catch { return {}; } }, (c) => !!c.hooks);
  check(JSON.stringify(claudeSettings.hooks?.PreToolUse ?? []).includes("/hooks/cmd-hook' claude"), "Settings → AI & Agents installs cmd's hook into the Claude config");
  await shot(sw, "5-settings-agents.png");

  await page("Updates & About");
  await sw.waitForSelector(".ui-row:has-text('Status') .ui-text[data-select]");
  const status = await row("Status").locator(".ui-text[data-select]").textContent();
  check(/^pid \d+$/.test(status ?? ""), `About shows the running core (${status})`);

  await page("Terminal");
  const tags = await until(() => sw.locator(".ui-row-desc i").allTextContents(), (t) => t.filter((x) => x.includes("new terminals")).length === 3, 5000);
  check(tags.filter((t) => t.includes("new terminals")).length === 3, `settings that don't apply live say so (${tags.join(", ")})`);

  await page("Windows");
  await row("Show resource usage").locator(".ui-switch").click();
  await waitFor(() => saved()["ui.showResources"] === false, "a switch saves to settings.json");
  await row("Window corner radius").locator(".ui-number button[aria-label=Increase]").click();
  await waitFor(() => saved()["ui.windowRadius"] === 12, "+ steps a number field and saves");
  const radius = () => win.evaluate(() => document.documentElement.style.getPropertyValue("--window-radius"));
  check((await until(radius, (r) => r === "12px")) === "12px", "the app window applies it live");
  await row("Window corner radius").locator(".ui-reset").click();
  await shot(sw, "5-settings-interface.png");
  await row("Show resource usage").locator(".ui-reset").click();
  await waitFor(() => !("ui.showResources" in saved()), "restore default removes the override");

  await page("Appearance");
  const fontSize = row("Code font size").locator("input");
  await fontSize.fill("16");
  await fontSize.press("Enter");
  await waitFor(() => saved()["font.codeSize"] === 16, "the code font size saves");
  const codePx = () => win.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--font-code-size").trim());
  check((await until(codePx, (p) => p === "16px")) === "16px", "the app's file and Markdown windows get the code font size live (--font-code-size)");
  // The file rows and the prose may still be mounting: read until both are there.
  const fonts = await until(() => win.evaluate(() =>
    [".ui-tree .ui-tree-row", ".ui-doc", ".ui-doc code"].map((sel) => {
      const el = document.querySelector(sel);
      return el ? [sel, getComputedStyle(el).fontFamily, getComputedStyle(el).fontSize] : null;
    }),
  ), (f) => !!f[0] && !!f[1]);
  check(fonts[0] && !/Monaspace/.test(fonts[0][1]) && fonts[0][2] === "13px", `file browser rows use the UI font, like the Navigator (${fonts[0]})`);
  check(fonts[1] && /system-ui|-apple-system/.test(fonts[1][1]), `Markdown prose uses the text font (${fonts[1]})`);
  check(!fonts[2] || /Monaspace/.test(fonts[2][1]), `Markdown code uses the code font (${fonts[2]})`);
  await row("Code font size").locator(".ui-reset").click();

  await page("Terminal");
  await row("Renderer").locator(".ui-seg button", { hasText: "WebGL" }).click();
  await waitFor(() => saved()["terminal.renderer"] === "webgl", "a segmented control saves its option");
  await page("Appearance");
  const size = row("Code font size").locator("input");
  await size.fill("");
  await size.press("Enter");
  await until(() => size.inputValue(), (v) => v === "14", 5000);
  check((await size.inputValue()) === "14" && !("font.codeSize" in saved()), "an emptied number field reverts instead of saving 0");
  await size.fill("99");
  await size.press("Enter");
  await waitFor(() => saved()["font.codeSize"] === 32, "a number field clamps to the setting's range");
  await row("Code font size").locator(".ui-reset").click();
  await page("Terminal");
  await row("Line height").locator(".ui-number input").focus();
  await row("Line height").locator(".ui-number input").press("ArrowUp");
  await waitFor(() => Math.abs(saved()["terminal.lineHeight"] - 1.15) < 1e-9, "↑ steps a number field by its step");
  await sw.locator(".ui-form-actions .ui-button").click();
  await waitFor(() => !("terminal.lineHeight" in saved()) && !("terminal.renderer" in saved()), "Restore Defaults resets the page");

  await sw.locator(".ui-split-pane .ui-search input").fill("zoom");
  const found = await until(() => sw.locator(".ui-row-name").allTextContents(), (f) => ["Minimum zoom", "Maximum zoom"].every((t) => f.some((x) => x.startsWith(t))), 5000);
  check(["Minimum zoom", "Maximum zoom"].every((t) => found.some((f) => f.startsWith(t))), `search finds settings across pages (${found.join(", ")})`);
  await sw.locator(".ui-split-pane .ui-search input").fill("");

  await page("Keyboard Shortcuts");
  check((await until(() => sw.locator(".ui-row[data-compact] kbd").count(), (n) => n > 10, 5000)) > 10, "keyboard shortcuts are listed");
  // Recording a shortcut: the menu lets go of its keys meanwhile; it's saved to keybindings.json.
  const kbFile = path.join(home, "keybindings.json");
  const lastWorkspace = row("Last Workspace");
  await lastWorkspace.hover();
  await lastWorkspace.locator(".ui-shortcut-add").click();
  await waitFor(async () => (await accel("view.palette")) === null, "the menu has no shortcuts while one is recorded");
  await sw.keyboard.press("Control+Alt+L");
  await waitFor(() => fs.existsSync(kbFile) && fs.readFileSync(kbFile, "utf8").includes('"workspace.last": ["Ctrl+Alt+L"]'), "a recorded shortcut is saved to keybindings.json");
  await waitFor(async () => (await accel("workspace.last")) === "Ctrl+Alt+L" && (await accel("view.palette")) !== null, "the menu takes the new shortcut and its others back");
  await lastWorkspace.locator(".ui-reset").click();
  await waitFor(() => !fs.readFileSync(kbFile, "utf8").includes("workspace.last"), "Restore default removes the shortcut from keybindings.json");
  await lastWorkspace.hover();
  await lastWorkspace.locator(".ui-shortcut-add").click();
  await until(async () => (await accel("view.palette")) === null, Boolean); // recording: the keys go to Settings, not the menu
  await sw.keyboard.press("Control+Alt+L");
  await waitFor(() => fs.readFileSync(kbFile, "utf8").includes("workspace.last"), "a second recording is saved");
  await sw.locator(".ui-form-actions .ui-button", { hasText: "Restore Defaults" }).click();
  await waitFor(() => !fs.readFileSync(kbFile, "utf8").includes("workspace.last"), "Restore Defaults puts every shortcut back");
  await sw.locator(".ui-split-pane .ui-search input").fill("palette");
  const paletteRows = await until(() => sw.locator(".ui-row[data-compact] .ui-row-name").allTextContents(), (r) => r.includes("Command Palette"), 5000);
  check(paletteRows.includes("Command Palette"), `search finds shortcuts (${paletteRows.join(", ")})`);
  await sw.locator(".ui-split-pane .ui-search input").fill("");
  await shot(sw, "5-settings-shortcuts.png");
  await sw.close();
});

// Live remap via keybindings.json
await scenario("keybindings", async () => {
  fs.writeFileSync(path.join(home, "keybindings.json"), '// test\n{ "session.next": ["Ctrl+Tab"], "edit.clear": null }');
  const remapped = await until(() => accel("session.next"), (a) => a === "Ctrl+Tab");
  await until(() => accel("edit.clear"), (a) => a === null, 5000);
  check(remapped === "Ctrl+Tab", "keybindings.json remaps live");
  check((await accel("edit.clear")) === null, "null unbinds a shortcut");
});

// Closing the focused terminal returns to the previously used one (MRU), not a sidebar neighbour.
// Like tabs (lib/placement.ts): a new window goes right after the selected one, closing it
// right away goes back there, else to the next window; ui.afterClose "recent": the last one used.
await scenario("tabs", async () => {
  const n0 = await panes();
  const selectedTile = () => win.evaluate(() => document.querySelector(".tile.sel")?.dataset.pane);
  const selectPane = async (id) => {
    await win.evaluate((id) => window.__cmdSelect?.(id), id);
    await until(selectedTile, (s) => s === id, 5000);
  };
  // The board's order: grid.order (all of it once a window has come in), without what's in a sidebar.
  const tiles = () => win.evaluate(() => [...document.querySelectorAll(".windows-track > .tile")].map((t) => t.dataset.pane));
  const order = async () => {
    const on = await tiles();
    return ((await homeView())["grid.order"] ?? []).filter((id) => on.includes(id));
  };
  const opened = async () => {
    const ids = await win.evaluate(() => window.cmd.call("pane.list", {}).then((p) => p.map((x) => x.id)));
    await menu("file.newTerminal");
    await until(panes, (n) => n === ids.length + 1);
    const id = (await shellReady()).id;
    await until(selectedTile, (s) => s === id, 5000);
    return id;
  };
  const closeSelected = async () => {
    const n = await panes();
    await menu("file.close");
    await until(panes, (m) => m === n - 1);
  };
  const [first] = await tiles();
  await selectPane(first);
  const a = await opened();
  const o1 = await until(order, (o) => o.includes(a));
  check(o1.indexOf(a) === o1.indexOf(first) + 1, `a new terminal opens right after the selected one (${o1.indexOf(first)}, ${o1.indexOf(a)})`);
  await closeSelected();
  check((await until(selectedTile, (s) => s === first)) === first, "closing it right away goes back to the one it was opened from");
  const b = await opened();
  const o2 = await until(order, (o) => o.includes(b));
  const other = o2.find((id) => id !== b && id !== first);
  if (other) await selectPane(other);
  await selectPane(b);
  const next = o2[o2.indexOf(b) + 1] ?? o2[o2.indexOf(b) - 1];
  await closeSelected();
  check((await until(selectedTile, (s) => s === next)) === next, "after going elsewhere, closing it selects the next window");
  const set = (value) => win.evaluate((value) => window.cmd.call("settings.set", { key: "ui.afterClose", value }), value);
  await set("recent");
  await selectPane(first);
  const extra = await opened();
  if (other) await selectPane(other);
  await selectPane(first);
  const c = await opened();
  check(c !== first, "a third terminal opens");
  await closeSelected();
  check((await until(selectedTile, (s) => s === first)) === first, "with ui.afterClose set to recent, closing selects the last one used");
  await set("neighbour");
  await win.evaluate((id) => window.cmd.call("pane.kill", { paneId: id }), extra);
  await until(panes, (n) => n === n0);
});

// ⌘W on an idle shell closes it without asking
await scenario("close-idle", async () => {
  const before = await panes();
  await menu("file.close");
  const n = await until(panes, (n) => n === before - 1);
  check(n === before - 1, `⌘W closes an idle terminal (${before} → ${n})`);
});

// ⇧⌘T reopens the last closed window under its id, in its place: a terminal as a new shell
// in the folder it was in, with its old screen, running nothing again.
await scenario("reopen", async () => {
  const n0 = await panes();
  const made = [];
  for (let i = 0; i < 2; i++) {
    await menu("file.newTerminal");
    await until(panes, (n) => n === n0 + i + 1);
    made.push((await shellReady()).id);
  }
  const [id] = made;
  await select(id);
  await focusIn(id);
  await win.keyboard.type("cd /tmp && echo reopen-marker");
  await win.keyboard.press("Enter");
  await until(() => paneText(id), (t) => /^reopen-marker$/m.test(t));
  await until(() => win.evaluate((id) => window.cmd.call("pane.list", {}).then((ps) => ps.find((p) => p.id === id)?.cwd), id), (c) => /\/tmp$/.test(c ?? ""));
  await still();
  const rect = (id) => win.evaluate((id) => { const r = document.querySelector(`.tile[data-pane="${id}"]`)?.getBoundingClientRect(); return r && [r.x, r.y, r.width, r.height].map(Math.round).join(","); }, id);
  const before = await rect(id);
  await menu("file.close");
  await until(panes, (n) => n === n0 + 1);
  const recent = await until(() => win.locator(".navigator .ui-list-row.history[aria-description='Closed']").count(), (n) => n > 0);
  check(recent > 0, "a closed terminal is listed under Recent");
  await shot(win, "reopen-recent.png");
  check((await accel("file.reopenClosed")) === "Shift+Cmd+T", "⇧⌘T is Reopen Closed Window");
  await menu("file.reopenClosed");
  const back = await until(() => win.evaluate((id) => window.cmd.call("pane.list", {}).then((ps) => ps.find((p) => p.id === id) ?? null), id), Boolean);
  check(!!back && /\/tmp$/.test(back.cwd), `the terminal is back under its id, in /tmp (${back?.cwd})`);
  const text = await until(() => paneText(id), (t) => /Reopened/.test(t));
  check(/^reopen-marker$/m.test(text) && /Reopened/.test(text), "it shows its old screen and says it was reopened");
  await until(selected, (s) => s === id);
  await still();
  check((await rect(id)) === before, `it is back in its place (${before} → ${await rect(id)})`);
  for (const p of made) await win.evaluate((id) => window.cmd.call("pane.kill", { paneId: id }), p);
  await until(panes, (n) => n === n0);
});

// ── PaperWM-style strip ──
await scenario("strip", async () => {
  try {
  for (let i = 0; i < 3; i++) {
    const n0 = await panes();
    await menu("file.newTerminal");
    await until(panes, (n) => n === n0 + 1);
  }
  await menu("view.strip");
  await win.waitForSelector(".main.mode-strip");
  await still(500);
  const pane = await win.locator(".main.mode-strip").boundingBox();
  const tiles = win.locator(".windows-track > .tile");
  const n = await tiles.count();
  const heights = await tiles.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  check(n >= 4 && heights.every((h) => Math.abs(h - heights[0]) < 1 && h > pane.height - 40), `strip: ${n} windows, all full height (${heights.map(Math.round).join(", ")} in a ${Math.round(pane.height)} pane)`);
  // The strip is a native scroller: its content sits at -scrollLeft.
  const trackX = () => win.locator(".windows-scroller").evaluate((e) => -e.scrollLeft);

  // keyboard: walk to the last window; it must end up fully visible
  for (let i = 0; i < n; i++) await menu("session.next");
  await still(500);
  const sel = await win.locator(".windows-track > .tile.sel").boundingBox();
  check(sel && sel.x >= pane.x - 1 && sel.x + sel.width <= pane.x + pane.width + 1 && (await trackX()) < 0,
    "⌥⌘→ scrolls the strip to reveal the selected window");

  // trackpad: a horizontal swipe left stays where it stopped (no snapping)
  await win.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
  const before = -(await trackX());
  await win.mouse.wheel(-37, 0);
  await until(trackX, (x) => -x !== before, 3000);
  await still(700);
  check(Math.abs(-(await trackX()) - (before - 37)) < 1, "horizontal scroll moves freely and stays put");

  // pagination: a dot per window, in strip order; a dot brings its window into view
  await win.locator(".windows-scroller").evaluate((e) => (e.scrollLeft = e.scrollWidth));
  const dotIsCurrent = (i) => () => win.locator(".strip-dots button").nth(i).getAttribute("data-current", { timeout: 10_000 }).catch(() => null);
  await until(dotIsCurrent(n - 1), (c) => c === "true");
  check((await win.locator(".strip-dots button").count()) === n && (await win.locator(".strip-dots button[data-current]").count()) === 1
    && (await win.locator(".strip-dots button").last().getAttribute("data-current")) === "true",
    "the strip shows a pagination dot per window, the last one current at the end");
  // (Which dot is current after keys and swipes: currentDot in strip.test.ts.)
  await still(300);
  await win.locator(".strip-dots button").first().click();
  const atStart = await until(async () => [await trackX(), await dotIsCurrent(0)()], ([x, c]) => Math.abs(x) < 1 && c === "true");
  check(Math.abs(atStart[0]) < 1 && atStart[1] === "true", `clicking the first dot scrolls the strip to its start (at ${Math.round(atStart[0])}, first dot current: ${atStart[1]})`);

  // ⌘↩ into focus and back: the strip returns to exactly where it was
  await still(300);
  const scrolled = await trackX();
  const selX = (await win.locator(".windows-track > .tile.sel").boundingBox()).x;
  await menu("view.toggleFocus");
  await win.waitForSelector(".main.mode-focus");
  await still();
  await menu("view.toggleFocus");
  await win.waitForSelector(".main.mode-strip");
  await still(600);
  const selX2 = (await win.locator(".windows-track > .tile.sel").boundingBox()).x;
  check(Math.abs((await trackX()) - scrolled) < 1 && Math.abs(selX2 - selX) < 1,
    `toggling focus returns the strip to its scroll position (${Math.round(scrolled)} → ${Math.round(await trackX())})`);

  // resizing the app window keeps the strip where it was scrolled to, even with
  // the selected window out of view
  {
    await win.locator(".windows-scroller").evaluate((e) => (e.scrollLeft = 0));
    await until(trackX, (x) => x === 0, 3000);
    await still(300);
    const size = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize());
    for (const dw of [-120, -60, 0]) {
      await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, BrowserWindow.getAllWindows()[0].getSize()[1]), size[0] + dw);
      await win.waitForTimeout(50); // a live resize, step by step: a few frames each (not a read)
    }
    await still(400);
    check((await trackX()) === 0, `resizing the window keeps the strip scrolled to the start (${Math.round(-(await trackX()))})`);
  }

  // (How wide a window may get, presets included: strip.test.ts.)
  const first = (await visualTiles())[0];
  await select(await first.getAttribute("data-pane"));
  await still(500);
  const fb2 = await first.boundingBox();
  await menu("view.cycleWidth");
  await still(400);
  const fb3 = await first.boundingBox();
  check(Math.abs(fb3.width - fb2.width) > 1, `⌃⌘R cycles width presets (${Math.round(fb2.width)} → ${Math.round(fb3.width)})`);
  // Every window has a left edge too: it grows the window leftwards (its right edge stays, the strip scrolls).
  {
    const second = (await visualTiles())[1];
    await select(await second.getAttribute("data-pane"));
    await still(600);
    const b = await second.boundingBox();
    const h = await second.locator('.strip-resize[data-edge="left"]').boundingBox();
    await win.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await win.mouse.down();
    await win.mouse.move(h.x + h.width / 2 - 50, h.y + h.height / 2, { steps: 6 });
    await win.mouse.up();
    await still(400);
    const b2 = await second.boundingBox();
    check(Math.abs(b2.x + b2.width - (b.x + b.width)) <= 1 && b2.width >= b.width + 45,
      `a window's left edge resizes it leftwards, its right edge staying put (${Math.round(b.width)} → ${Math.round(b2.width)})`);
  }
  // drag a window along the strip: the others make room (insert-style)
  {
    await select(await (await visualTiles())[0].getAttribute("data-pane"));
    await still(500);
    const vt = await visualTiles();
    const movedId = await vt[0].getAttribute("data-pane");
    const nextId = await vt[1].getAttribute("data-pane");
    const s0 = await vt[0].locator(".tile-title").boundingBox();
    const d1 = await vt[1].boundingBox();
    await win.mouse.move(s0.x + 30, s0.y + 10);
    await win.mouse.down();
    await win.mouse.move(s0.x + 60, s0.y + 20, { steps: 3 });
    await win.mouse.move(Math.min(d1.x + d1.width / 2, pane.x + pane.width - 80), d1.y + 100, { steps: 12 });
    check((await until(() => countOf(".tile.lifted"), (n) => n === 1, 5000)) === 1, "dragging in the strip lifts the window");
    await shot(win, "8b-strip-drag.png");
    await win.mouse.up();
    const order = await until(async () => (await homeView())["grid.order"], (o) => o?.indexOf(movedId) === o?.indexOf(nextId) + 1);
    check(order.indexOf(movedId) === order.indexOf(nextId) + 1, "dropping on the next window swaps their places along the strip");
  }
  await menu("session.next");
  await still();
  await shot(win, "8-strip.png");
  const widths = await until(async () => (await homeView())["strip.widths"], (w) => w && Object.keys(w).length >= 1);
  check(widths && Object.keys(widths).length >= 1, "strip widths are remembered");
  } finally {
    await menu("view.grid");
  }
});

// A sideways swipe over a text window scrolls the strip, unless the editor
// scrolls that way itself (a long line, no wrap): then the editor takes it first.
await scenario("text-sideways", async () => {
  const call = (m, p = {}) => win.evaluate(([m, p]) => window.cmd.call(m, p), [m, p]);
  const dir = path.join(home, "sideways-fixture");
  fs.mkdirSync(dir, { recursive: true });
  const opened = [];
  const wrap = (await call("settings.get")).settings["editor.wordWrap"];
  try {
    for (const [name, text] of [["short.txt", "short\nlines\n"], ["long.txt", `${"a long line ".repeat(80)}\nshort\n`], ["other.txt", "x\n"]]) {
      fs.writeFileSync(path.join(dir, name), text);
      const w = await call("window.openTarget", { target: path.join(dir, name) });
      opened.push(w.id);
      await tileIn(w.id);
      await win.waitForSelector(`.tile[data-pane="${w.id}"] .cm-content`, { state: "attached", timeout: 10_000 });
    }
    await call("settings.set", { key: "editor.wordWrap", value: false });
    await menu("view.strip");
    await win.waitForSelector(".main.mode-strip");
    const strip = () => win.evaluate(() => document.querySelector(".windows-scroller").scrollLeft);
    const room = () => win.evaluate(() => { const s = document.querySelector(".windows-scroller"); return s.scrollWidth - s.clientWidth; });
    check((await until(room, (r) => r > 100)) > 100, "the strip is wider than the pane");
    const scroller = (id) => `.tile[data-pane="${id}"] .cm-scroller`;
    // Reveal the window, point at its text, and scroll sideways towards the side the strip has
    // room on. `ready(dx)` runs before the wheel.
    const swipe = async (id, ready = async () => {}) => {
      await select(id);
      await still(500);
      const b = await win.locator(scroller(id)).boundingBox();
      await win.mouse.move(b.x + b.width / 2, b.y + 12);
      const dx = (await strip()) < (await room()) - 100 ? 180 : -180;
      await ready(dx);
      const before = await strip();
      await win.mouse.wheel(dx, 0);
      return before;
    };
    const [short, long] = opened;
    let before = await swipe(short);
    const moved = await until(strip, (o) => Math.abs(o - before) > 1, 3000);
    check(Math.abs(moved - before) > 1, `sideways scrolling over a text window with short lines scrolls the strip (${Math.round(before)} → ${Math.round(moved)})`);

    // The long line: the editor starts at the end it can scroll away from.
    const editorX = () => win.evaluate((sel) => document.querySelector(sel).scrollLeft, scroller(long));
    let start = 0;
    before = await swipe(long, async (dx) => {
      await until(() => win.evaluate((sel) => { const s = document.querySelector(sel); return s.scrollWidth - s.clientWidth; }, scroller(long)), (w) => w > 200);
      start = await win.evaluate(([sel, end]) => { const s = document.querySelector(sel); s.scrollLeft = end ? s.scrollWidth : 0; return s.scrollLeft; }, [scroller(long), dx < 0]);
    });
    const ex = await until(editorX, (x) => Math.abs(x - start) > 1, 3000);
    await still(300);
    const after = await strip();
    check(Math.abs(ex - start) > 1 && Math.abs(after - before) <= 1, `with a long unwrapped line the editor scrolls sideways, not the strip (editor ${Math.round(start)} → ${Math.round(ex)}, strip ${Math.round(before)} → ${Math.round(after)})`);
  } finally {
    await call("settings.set", { key: "editor.wordWrap", value: wrap }).catch(() => {});
    await menu("view.grid");
    for (const id of opened) await call("window.close", { id }).catch(() => {});
  }
});

// Terminal content must survive re-attaching exactly once (no replayed duplicates): a
// marker now, read again after the restart below. Sidebars dock this terminal too.
let markerPane = null;
await scenario("marker", async () => {
  markerPane = (await win.evaluate(() => window.cmd.call("pane.list", {})))[0].id;
  // Mouse reporting on, then off, then a marker computed by the shell (PowerShell on Windows).
  // A short prompt first: CI's (runner@<long random host>) can wrap in a narrow tile, and when the
  // restart below resizes the terminal, zsh's redraw of a reflowed, wrapped prompt goes up too far
  // and erases the marker (on screen "% print", then the prompt), depending on the host's name.
  const markerCmd = process.platform !== "win32"
    ? "PS1='%% '; printf '\\033[?1000h\\033[?1000l'; echo MARKER-$((40+2))\r"
    : 'Write-Host -NoNewline "`e[?1000h`e[?1000l"; echo "MARKER-$(40+2)"\r';
  await win.evaluate(([id, data]) => window.cmd.call("pane.write", { paneId: id, data }), [markerPane, markerCmd]);
  const text = await until(() => paneText(markerPane, 500), (t) => t.includes("MARKER-42"));
  check(text.includes("MARKER-42"), "the terminal runs the re-attach marker");
});

// Window colours (docs/67): the title bar takes the theme's tint, kept with the workspace.
await scenario("window-colors", async () => {
  await select(markerPane);
  await until(selected, (s) => s === markerPane);
  const bar = `.tile[data-pane="${markerPane}"] .tile-title`;
  const look = () => win.locator(bar).evaluate((e) => ({ tint: e.dataset.tint ?? null, bg: getComputedStyle(e).backgroundColor }));
  const stored = async () => (await homeView())["window.colors"]?.[markerPane] ?? null;
  const plain = await look();
  await menu("window.color.teal");
  const teal = await until(look, (l) => l.tint === "teal", 5000);
  check(teal.tint === "teal" && teal.bg !== plain.bg && (await until(stored, (c) => c === "teal")) === "teal", `Window Colour: Teal colours the title bar and is saved (${plain.bg} → ${teal.bg})`);
  await shot(win, "9-window-colors.png");
  await menu("window.dockRight");
  const docked = await win.waitForSelector(`.dock-right ${bar}[data-tint="teal"]`, { timeout: 10_000 }).then(() => look());
  check(docked.bg === teal.bg, "a selected sidebar keeps its colour");
  await menu("window.undock");
  await win.waitForSelector(`.windows-track > ${bar}`, { timeout: 10_000 });
  await gone(".dock-right");
  await until(selected, (s) => s === markerPane);
  await menu("window.color.none");
  const none = await until(look, (l) => l.tint === null, 5000);
  check(none.tint === null && (await until(stored, (c) => c === null)) === null, "Window Colour: None takes it away");
});

// Sidebars (docs/21-sidebars.md): any window docks to a side and comes back to the board.
await scenario("sidebars", async () => {
  // A window to stay on the board once the marker's is docked (the canvas has nothing to show
  // without one): earlier scenarios usually leave some, close-idle may leave only the marker's.
  if ((await panes()) < 2) await tileIn((await win.evaluate(() => window.cmd.call("window.open", { kind: "terminal", input: {} }))).id);
  await select(markerPane);
  const onBoard = () => win.locator(`.windows-track > .tile[data-pane="${markerPane}"]`).count();
  await menu("window.dockRight");
  await win.waitForSelector(`.dock-right .tile[data-pane="${markerPane}"]`, { timeout: 10_000 });
  // The workspace's layout is saved debounced.
  const storedRight = await until(async () => (await homeView()).docks?.right?.id, (id) => id === markerPane);
  await until(onBoard, (n) => n === 0, 5000);
  check((await onBoard()) === 0 && storedRight === markerPane, "Attach as Right Sidebar docks the window, out of the board");
  await shot(win, "9-sidebars.png");
  await menu("view.rightSidebar");
  await gone(".dock-right");
  await until(() => countOf(".dock-right"), (n) => n === 0, 5000);
  check((await win.locator(".dock-right").count()) === 0 && (await onBoard()) === 0, "Show Right Sidebar hides the side; the window stays docked");
  await menu("view.rightSidebar");
  await win.waitForSelector(`.dock-right .tile[data-pane="${markerPane}"]`, { timeout: 10_000 });
  await still(200);
  // Show Sidebars hides both sides at once, then brings back the same ones.
  await menu("view.sidebars");
  await until(() => countOf(".dock-left, .dock-right"), (n) => n === 0, 5000);
  check((await countOf(".dock-left, .dock-right")) === 0, "Show Sidebars hides every side");
  await menu("view.sidebars");
  await win.waitForSelector(`.dock-right .tile[data-pane="${markerPane}"]`, { timeout: 10_000 });
  await win.waitForSelector(".dock-left", { timeout: 10_000 });
  await still(200);
  // Canvas: one canvas under the sidebars; fitting keeps the windows between them.
  await menu("view.canvas");
  await win.waitForSelector(".main.mode-canvas", { timeout: 10_000 }).catch(expired(".main.mode-canvas"));
  await still(400);
  const stage = await win.locator(".main.windows").boundingBox();
  const vw = await win.evaluate(() => window.innerWidth);
  await menu("view.canvasFit");
  await still(500);
  const leftEdge = (await win.locator(".dock-left").boundingBox()).width;
  const rightEdge = (await win.locator(".dock-right").boundingBox()).x;
  const tiles = await win.locator(".windows-track > .tile").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.right]));
  check(stage.x === 0 && Math.abs(stage.width - vw) < 1 && tiles.every(([l, r]) => l >= leftEdge - 1 && r <= rightEdge + 1),
    `the canvas spans the window under the sidebars, and Fit keeps windows between them (${stage.width} / ${vw})`);
  await menu("view.grid");
  await win.waitForSelector(".main.mode-grid", { timeout: 10_000 });
  await until(selected, (s) => s === markerPane); // what Detach Sidebar acts on
  await menu("window.undock");
  await win.waitForSelector(`.windows-track > .tile[data-pane="${markerPane}"]`, { timeout: 10_000 });
  await gone(".dock-right");
  await until(() => countOf(".dock-right"), (n) => n === 0, 5000);
  check((await win.locator(".dock-right").count()) === 0 && (await win.locator(".dock-left .navigator").count()) === 1, "Detach Sidebar brings it back; the Navigator stays on the left");
});

// ── remembered UI state across an app restart (the core keeps running) ──
await scenario("restart", async () => {
// A browser and a file window to come back (the browser and files scenarios leave one each;
// run alone, this opens them).
if (!(await countOf(".tile.kind-browser"))) await win.evaluate((url) => window.cmd.call("window.open", { kind: "browser", input: { url } }), `http://localhost:${port}/`);
if (!(await countOf(".tile.kind-files"))) await win.evaluate((p) => window.cmd.call("window.open", { kind: "files", input: { path: p } }), path.join(home, "files-fixture"));
await until(async () => (await countOf(".tile.kind-browser")) + (await countOf(".tile.kind-files")), (n) => n >= 2);
await menu("view.grid");
await win.click(".sb-windows .ui-list-heading"); // collapse a Navigator section
await menu("view.zoomIn");
await menu("view.zoomIn");
{
  // Drag the left sidebar's inner edge; the width is the workspace's layout.
  const edge = await win.locator(".dock-left .dock-resize").boundingBox();
  await win.mouse.move(edge.x + edge.width / 2, 300);
  await win.mouse.down();
  await win.mouse.move(300, 300, { steps: 4 });
  await win.mouse.move(340, 300, { steps: 4 });
  await win.mouse.up();
}
// Debounced writes reach the core before we read them back.
await until(async () => (await homeView()).docks?.left?.width, (w) => w > 300);
await until(() => win.evaluate(() => window.cmd.call("ui.get", {})), (u) => u["terminal.zoom"] === 2 && u["sidebar.sections"]?.windows === false);
step("reading the UI state before the restart");
// The selection is saved debounced too: the one shown, once the core has it.
const shownSel = await selected();
const selectedBefore = await until(async () => (await homeView())["selection.pane"], (s) => s === shownSel);
step("closing the app");
await closeApp();
step("relaunching the app");

({ app, win } = await launch());
await win.waitForSelector(".statusbar .core-status");
await win.waitForSelector(".dock-left .navigator");
check((await until(() => countOf(".main.mode-grid"), (n) => n === 1)) === 1, "view mode restored (grid)");
{
  const stored = (await homeView()).docks?.left?.width;
  const leftWidth = async () => (await win.locator(".dock-left").boundingBox()).width;
  const w = await until(leftWidth, (w) => Math.abs(w - stored) <= 1);
  check(stored > 300 && Math.abs(w - stored) <= 1, `dragged sidebar width restored (${w} / ${stored})`);
  await win.locator(".dock-left .dock-resize").dblclick();
  const reset = await until(leftWidth, (w) => Math.abs(w - 280) <= 1);
  check(Math.abs(reset - 280) <= 1, `double-clicking the edge resets the width (${reset})`);
}
check((await until(() => countOf('.sb-windows .ui-list-heading[aria-expanded="false"]'), (n) => n === 1)) === 1, "collapsed sidebar section restored");
const ui = await win.evaluate(() => window.cmd.call("ui.get", {}));
check(ui["terminal.zoom"] === 2, "terminal zoom restored (+2)");
const restored = await until(async () => (await homeView())["selection.pane"], (s) => s === selectedBefore, 5000);
check(restored === selectedBefore && !!selectedBefore, `selected terminal restored (${selectedBefore} → ${restored})`);
{
  const text = await win.evaluate((id) => window.cmd.call("pane.read", { paneId: id, lines: 500 }).then((r) => r.text), markerPane);
  await select(markerPane);
  await menu("view.focus");
  // WebGL draws to a canvas: read the screen through the DOM renderer (settings apply live).
  const settingsPath = path.join(home, "settings.json");
  const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8").replace(/^\/\/.*$/gm, ""));
  fs.writeFileSync(settingsPath, JSON.stringify({ ...settings, "terminal.renderer": "dom" }));
  // The terminal redraws through the DOM renderer once the setting reaches it: a moment on a laptop, seconds on CI.
  const rows = () => win.evaluate((id) => document.querySelector(`.tile[data-pane="${id}"] .xterm-rows`)?.textContent ?? "", markerPane);
  const shown = await until(rows, (t) => /MARKER-42/.test(t), 15_000);
  const count = (shown.match(/MARKER-42/g) ?? []).length;
  const seen = `core ${(text.match(/MARKER-42/g) ?? []).length}×; on screen: ${JSON.stringify(shown.replace(/\s+/g, " ").slice(-300))}`;
  check((text.match(/MARKER-42/g) ?? []).length === 1, `the re-attached terminal's output is recorded exactly once (${seen})`);
  // 0×: the view fitted before the snapshot was parsed and zsh's redraw wiped lines (packages/protocol/src/replay.ts).
  check(count === 1, `re-attached terminal shows its output exactly once (${count}×; ${seen})`);
  check(!/\[<\d+;\d+;\d+[mM]/.test(shown), "no stray mouse escape codes after re-attaching");
  await menu("view.grid");
}
check((await win.locator(".tile.kind-browser").count()) === 1 && (await win.locator(".tile.kind-files").count()) === 1, "browser and file windows survive an app restart");
await shot(win, "7-restored.png");
});

// The sidebar footer shows the core's health; its details restart the core, and the terminals live on.
await scenario("core-status", async () => {
  const button = win.locator(".core-status-button");
  await win.waitForFunction(() => document.querySelector(".core-status-button .ui-dot[data-state=\"success\"]") && document.querySelector(".core-status-usage .slot-v"), null, { timeout: 10_000 });
  check((await button.locator(".ui-dot[data-state=\"success\"]").count()) === 1, `core status is healthy (${await button.textContent()})`);
  await button.click();
  await win.waitForSelector(".core-details .ui-kv");
  const details = await until(() => win.locator(".core-details").textContent(), (d) => /Uptime/.test(d) && /Core\d/.test(d) && /PTY host\d/.test(d), 5000);
  await shot(win, "7b-core-status.png");
  check(/Uptime/.test(details) && /Core\d/.test(details) && /PTY host\d/.test(details), `core details show uptime and both processes (${details})`);
  const pidBefore = await win.evaluate(() => window.cmd.call("core.hello", {}).then((h) => h.pid));
  const clients = await win.evaluate(() => window.cmd.call("core.info", {}).then((i) => i.connections));
  const before = await panes();
  await win.locator(".core-details button", { hasText: "Restart Core" }).click();
  // A call can land while the old core shuts down and reject; that's "not yet".
  // A call sent as the old core shuts down can reject, or never be answered (its socket
  // closed under it): both are "not yet", so each try gives up after a second and asks again.
  const ask = (m) => win.evaluate((m) => Promise.race([window.cmd.call(m, {}).catch(() => null), new Promise((r) => setTimeout(() => r(null), 1000))]), m).catch(() => null);
  const hello = await until(() => ask("core.hello"), (h) => h && h.pid !== pidBefore, 45_000);
  check(hello && hello.pid !== pidBefore, `Restart Core starts a new core (pid ${pidBefore} → ${hello?.pid})`);
  await win.waitForFunction(() => document.querySelector(".core-status-button .ui-dot[data-state=\"success\"]") && document.querySelector(".core-status-usage .slot-v"), null, { timeout: 30_000 });
  // Every client (this window, main's workspace.show listener) is back before going on.
  await until(() => ask("core.info"), (i) => i?.connections >= clients, 20_000);
  await until(panes, (n) => n === before);
  check((await panes()) === before, `terminals survive Restart Core (${before} → ${await panes()})`);
  await win.keyboard.press("Escape");
  await gone(".core-details");
  check((await until(() => countOf(".core-details"), (n) => n === 0, 5000)) === 0, "Escape closes the core details");
});

// The core's thread blocked for good (docs/68; stopped here): a terminal in view still takes
// keys and shows output, straight from the PTY host. Then the core goes on, and so does all else.
await scenario("core-stopped", async () => {
  // This run's own core: named in its throwaway CMD_HOME, and the one this window talks to.
  const pid = corePid(home);
  const hello = await win.evaluate(() => window.cmd.call("core.hello", {}));
  if (!pid || hello.pid !== pid || fs.realpathSync(hello.stateDir) !== fs.realpathSync(home)) throw new Error(`not stopping pid ${pid}: this window's core is ${hello.pid} in ${hello.stateDir}`);
  const term = await win.evaluate(() => window.cmd.call("window.open", { kind: "terminal", input: {} }));
  const screen = () => win.evaluate((id) => window.__cmdTermScreen(id), term.id);
  // With what scrolled off: the window is small.
  const printedLines = () => win.evaluate((id) => {
    const b = window.__cmdTerm(id).buffer.active;
    return Array.from({ length: b.length }, (_, y) => b.getLine(y).translateToString(true)).join("\n");
  }, term.id);
  const line = (text) => (t) => t.split("\n").some((l) => l.trimEnd() === text);
  const run = async (command) => (await win.keyboard.type(command), await win.keyboard.press("Enter"));
  try {
    await tileIn(term.id);
    await select(term.id);
    await focusIn(term.id);
    await until(() => paneText(term.id, 5), (t) => /\S/.test(t));
    await until(() => win.evaluate(() => window.cmd.host?.up() ?? true)); // (a build without it goes on, and fails below)
    // A prompt as long as a CI machine's: it wraps, and what was printed scrolls off.
    await run("PS1='runner@sat12-bq161-b11b63ef-dd51-469c-aadd-8ce072222a2a-9AD3EDE2293C ~ %% '");
    await run("echo before-$((40+2))");
    await until(screen, line("before-42"));
    process.kill(pid, "SIGSTOP");
    let typed, printed;
    try {
      step("the core is stopped");
      await win.keyboard.type("for i in 1 2 3; do echo stopped-$((i*7)); sleep 0.1; done");
      typed = await until(screen, (t) => t.replaceAll("\n", "").includes("sleep 0.1; done"), 5000);
      await win.keyboard.press("Enter");
      printed = await until(screen, line("stopped-21"), 5000);
    } finally {
      process.kill(pid, "SIGCONT");
    }
    check(typed.replaceAll("\n", "").includes("sleep 0.1; done"), `typing echoes while the core is stopped (${JSON.stringify(typed.trimEnd().slice(-120))})`);
    check(line("stopped-21")(printed), `and output goes on (${JSON.stringify(printed.trimEnd().slice(-120))})`);
    await run("echo after-$((40+3))");
    const shown = await until(printedLines, line("after-43"));
    const counts = (t) => ["before-42", "stopped-7", "stopped-14", "stopped-21", "after-43"].map((w) => t.split("\n").filter((l) => l.trimEnd() === w).length);
    check(counts(shown).every((n) => n === 1), `after it goes on, the window shows each line once (${counts(shown)})`);
    const cores = await until(() => paneText(term.id, 50), line("after-43"));
    check(counts(cores).every((n) => n === 1), `and the core has each line once (${counts(cores)})`);
  } finally {
    await win.evaluate((id) => window.cmd.call("window.close", { id }), term.id);
    await gone(`.tile[data-pane="${term.id}"]`); // the next scenario counts windows
  }
});

// The core restarts, as after every update, under a terminal someone reads further up while it
// prints: the window's terminal isn't touched. Each line says whether a core ran when it was printed.
await scenario("core-restarted", async () => {
  const stop = path.join(home, "stop-printing");
  fs.rmSync(stop, { force: true });
  const term = await win.evaluate(() => window.cmd.call("window.open", { kind: "terminal", input: {} }));
  const read = () => win.evaluate((id) => {
    const b = window.__cmdTerm(id).buffer.active;
    return { cols: window.__cmdTerm(id).cols, top: b.viewportY, bottom: b.baseY, resets: window.__resets, screen: window.__cmdTermScreen(id), lines: Array.from({ length: b.length }, (_, y) => b.getLine(y).translateToString(true)) };
  }, term.id);
  const ticks = (lines) => lines.flatMap((l) => /^tick-(\d+)-(up|down)$/.exec(l)?.slice(1, 3).join(" ") ?? []);
  const filled = () => win.evaluate(() => performance.getEntriesByName("boot:terminals").length);
  const run = async (command) => (await win.keyboard.type(command), await win.keyboard.press("Enter"));
  try {
    await tileIn(term.id);
    await select(term.id);
    await focusIn(term.id);
    await until(() => paneText(term.id, 5), (t) => /\S/.test(t));
    await until(() => win.evaluate(() => window.cmd.host.up()));
    // A replay from a snapshot resets the terminal first (terminals.ts).
    await win.evaluate((id) => {
      const t = window.__cmdTerm(id);
      const reset = t.reset.bind(t);
      window.__resets = 0;
      t.reset = () => (window.__resets++, reset());
    }, term.id);
    await run(`seq -f 'known-%g' 1 200; i=0; while [ ! -e '${stop}' ]; do i=$((i+1)); if kill -0 "$(cat '${path.join(home, "core.pid")}' 2>/dev/null)" 2>/dev/null; then echo tick-$i-up; else echo tick-$i-down; fi; sleep 0.02; done`);
    await until(read, (r) => ticks(r.lines).length > 3);
    await win.evaluate((id) => window.__cmdTerm(id).scrollToLine(window.__cmdTerm(id).buffer.active.baseY - 60), term.id);
    const before = await until(read, (r) => r.top < r.bottom && /^known-\d+$/m.test(r.screen));
    const pid = corePid(home);
    const fills = await filled();
    await win.evaluate(() => window.cmd.restartCore());
    await until(() => corePid(home), (p) => p && p !== pid, 45_000);
    await until(filled, (n) => n > fills, 45_000); // the window has its terminals from the new core
    const at = ticks((await read()).lines).length;
    const after = await until(read, (r) => ticks(r.lines).length > at + 3);
    check(after.top === before.top && after.screen === before.screen, `a core restart leaves a terminal scrolled where it was (line ${before.top} → ${after.top}${after.screen === before.screen ? "" : `, showing ${JSON.stringify(before.screen)} → ${JSON.stringify(after.screen)}`})`);
    // It was fitted with the DOM renderer's cells and not again with WebGL's: the restart's settings did that, late.
    check(after.cols === before.cols, `at the width it had (${before.cols} → ${after.cols} columns)`);
    check(after.resets === 0, `and doesn't replay it from a snapshot (${after.resets}×)`);
    fs.writeFileSync(stop, "");
    await run("echo after-$((40+4))"); // the shell takes it once the loop has ended
    const end = await until(read, (r) => r.lines.includes("after-44"));
    const got = ticks(end.lines);
    const down = got.filter((t) => t.endsWith("down")).length;
    check(down > 0 && got.length > down, `it printed while no core was there (${down} of ${got.length} lines)`);
    check(got.every((t, i) => t.startsWith(`${i + 1} `)), `and shows each line once, in order (${got.length} lines)`);
    check(end.lines.filter((l) => l === "after-44").length === 1 && end.lines.filter((l) => l === "known-200").length === 1, "it takes keys afterwards");
  } finally {
    fs.writeFileSync(stop, ""); // a failed check leaves no loop behind
    await win.evaluate((id) => window.cmd.call("window.close", { id }), term.id);
    await gone(`.tile[data-pane="${term.id}"]`);
  }
});

// More terminals than WebGL contexts (webgl.ts): one shown again gets its context back. Its cells
// aren't the DOM renderer's, and each change of columns makes its program redraw: it keeps its size.
await scenario("webgl-pool", async () => {
  const call = (m, p) => win.evaluate(([m, p]) => window.cmd.call(m, p), [m, p]);
  const before = (await call("settings.get", {})).settings;
  const spaces = []; // { id, terms }: one terminal in the first, two in the second
  const terms = () => spaces.flatMap((s) => s.terms);
  // The workspace is shown and one of its terminals has the context: nothing more happens to their size.
  const show = async (space) => {
    await win.evaluate((id) => window.cmd.showWorkspace(id), space.id);
    const drawn = () => win.evaluate((ids) => {
      const els = ids.map((id) => window.__cmdTerm(id).element).filter((e) => e?.isConnected);
      return els.length === ids.length ? els.filter((e) => e.querySelector("canvas")).length : -1;
    }, space.terms);
    await until(drawn, (n) => n === 1);
    await still();
  };
  const sizes = () => win.evaluate((ids) => ids.map((id) => `${window.__cmdTerm(id).cols}x${window.__cmdTerm(id).rows}`).join(" "), terms());
  try {
    await call("settings.set", { key: "terminal.renderer", value: "webgl" });
    await call("settings.set", { key: "terminal.webglPool", value: 1 });
    for (const n of [1, 2]) {
      const dir = path.join(home, `pool-${n}`);
      fs.mkdirSync(dir, { recursive: true });
      const { workspace } = await call("workspace.open", { path: dir });
      const space = { id: workspace.id, terms: [] };
      spaces.push(space);
      await win.evaluate((id) => window.cmd.showWorkspace(id), space.id);
      for (let i = 0; i < n; i++) {
        const w = await call("window.open", { kind: "terminal", input: {}, workspaceId: space.id });
        space.terms.push(w.id);
        await tileIn(w.id);
        await until(() => paneText(w.id, 5), (t) => /\S/.test(t));
      }
      await show(space);
    }
    // Once around first: a terminal that keeps the DOM renderer settles at its size.
    for (const s of spaces) await show(s);
    const was = await sizes();
    await win.evaluate((ids) => {
      window.__resized = [];
      for (const id of ids) window.__cmdTerm(id).onResize((e) => window.__resized.push(`${ids.indexOf(id)}: ${e.cols}x${e.rows}`));
    }, terms());
    for (let round = 0; round < 3; round++) for (const s of spaces) await show(s);
    const resized = await win.evaluate(() => window.__resized);
    check(resized.length === 0 && (await sizes()) === was, `terminals shown in turn with one WebGL context keep their size (${was}; ${resized.length} resizes: ${resized.join(", ")})`);
  } finally {
    for (const key of ["terminal.webglPool", "terminal.renderer"]) await call("settings.set", { key, value: before[key] });
    await win.evaluate(() => window.cmd.showWorkspace("home"));
    for (const s of spaces) await call("workspace.close", { id: s.id });
    await until(() => win.evaluate((ids) => window.cmd.call("pane.list", {}).then((l) => l.some((p) => ids.includes(p.id))), terms()), (there) => !there);
  }
});

// Terminals change size with every view, some while out of sight (behind the focused one, far along the strip): while
// a program prints, one at the bottom goes on showing its newest line, and one scrolled up the
// line being read (windows/terminal/scroll.ts).
await scenario("terminal-follows", async () => {
  const call = (m, p) => win.evaluate(([m, p]) => window.cmd.call(m, p), [m, p]);
  const dir = path.join(home, "follows");
  fs.mkdirSync(dir, { recursive: true });
  const stop = path.join(dir, "stop-printing");
  fs.rmSync(stop, { force: true });
  const { workspace } = await call("workspace.open", { path: dir });
  const ids = [];
  const read = () => win.evaluate((ids) => ids.map((id) => {
    const t = window.__cmdTerm(id), b = t.buffer.active;
    const line = (y) => b.getLine(y)?.translateToString(true) ?? "";
    let newest = 0;
    for (let y = b.length - 1; y >= 0 && !newest; y--) newest = Number(/^tick-(\d+)-/.exec(line(y))?.[1] ?? 0);
    const shown = window.__cmdTermScreen(id).split("\n").flatMap((l) => /^tick-(\d+)-/.exec(l)?.[1] ?? []).map(Number);
    return { size: `${t.cols}x${t.rows}`, up: b.baseY - b.viewportY, top: line(b.viewportY), newest, shown: Math.max(0, ...shown) };
  }), ids);
  try {
    await win.evaluate((id) => window.cmd.showWorkspace(id), workspace.id);
    await menu("view.focus"); // the others are out of sight
    for (let i = 0; i < 5; i++) {
      const w = await call("window.open", { kind: "terminal", input: {}, workspaceId: workspace.id });
      ids.push(w.id);
      await tileIn(w.id);
      await until(() => paneText(w.id, 5), (t) => /\S/.test(t));
    }
    // Lines that wrap in a narrow window, so a new width moves all those above the view.
    const tail = "-".repeat(90);
    for (const paneId of ids) await call("pane.write", { paneId, data: `seq -f 'tick-%g-${tail}' 1 200; i=200; while [ ! -e '${stop}' ]; do i=$((i+1)); echo "tick-$i-${tail}"; sleep 0.02; done\r` });
    await until(read, (all) => all.every((t) => t.newest > 200));
    const reader = ids.length - 1; // the last one is read further up
    await win.evaluate((id) => {
      const t = window.__cmdTerm(id), b = t.buffer.active;
      let y = b.baseY - 60;
      while (!/^tick-/.test(b.getLine(y).translateToString(true))) y--;
      t.scrollToLine(y);
    }, ids[reader]);
    const line = (t) => /^tick-\d+-/.exec(t.top)?.[0];
    const reading = line((await until(read, (all) => all[reader].up > 0 && line(all[reader])))[reader]);
    const views = {
      grid: () => menu("view.grid"),
      strip: () => menu("view.strip"),
      canvas: () => menu("view.canvas"),
      focus: () => menu("view.focus"),
      "grid again": () => menu("view.grid"),
      "another workspace and back": async () => {
        await win.evaluate(() => window.cmd.showWorkspace("home"));
        await until(() => win.evaluate((id) => !document.querySelector(`.tile[data-pane="${id}"]`), ids[0]));
        await win.evaluate((id) => window.cmd.showWorkspace(id), workspace.id);
        await tileIn(ids[0]);
      },
      "a smaller app window": () => app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0], [x, y] = w.getSize(); w.setSize(x - 200, y - 150); }),
      "its old size": () => app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0], [x, y] = w.getSize(); w.setSize(x + 200, y + 150); }),
      "the strip again": () => menu("view.strip"),
    };
    for (const [name, go] of Object.entries(views)) {
      await go();
      await still();
      const from = (await read()).map((t) => t.newest);
      // Every one has printed on since; what it shows then is what counts.
      const all = await until(read, (all) => all.every((t, i) => t.newest > from[i] + 5));
      const follow = all.filter((_, i) => i !== reader);
      check(follow.every((t) => t.up === 0 && t.shown >= t.newest - 1), `${name}: terminals show their newest line (${follow.map((t) => `${t.size} ${t.shown}/${t.newest}${t.up ? `, ${t.up} up` : ""}`).join("; ")})`);
      check(all[reader].up > 0 && line(all[reader]) === reading, `${name}: one scrolled up stays at ${reading} (${all[reader].size}, ${JSON.stringify(all[reader].top.slice(0, 20))})`);
    }
  } finally {
    fs.writeFileSync(stop, "");
    await win.evaluate(() => window.cmd.showWorkspace("home"));
    await call("workspace.close", { id: workspace.id });
    await until(() => win.evaluate((ids) => window.cmd.call("pane.list", {}).then((l) => l.some((p) => ids.includes(p.id))), ids), (there) => !there);
  }
});

// Workspaces: `cmd .` (workspace.open with show) switches the window to a new, empty
// Workspace; new terminals start at its root; ⌃⌘[ goes back; closing ends its terminals.
await scenario("workspaces", async () => {
  const proj = path.join(home, "proj");
  fs.mkdirSync(proj, { recursive: true });
  const tilesInHome = await win.locator(".windows-track > .tile").count();
  const chip = () => win.locator(".workspace-trigger .workspace-name").textContent();
  const sp = await win.evaluate((p) => window.cmd.call("workspace.open", { path: p, show: true }).then((r) => r.workspace), proj);
  check((await until(chip, (c) => c === "proj")) === "proj", "workspace.open shows the new workspace in the switcher");
  check((await until(() => countOf(".windows-track > .tile"), (n) => n === 0)) === 0, "a new workspace starts empty");
  await menu("file.newTerminal");
  const inWorkspace = () => win.evaluate((id) => window.cmd.call("pane.list", {}).then((l) => l.filter((x) => x.workspaceId === id)), sp.id);
  const p = await until(inWorkspace, (p) => p.length === 1 && p[0].cwd === fs.realpathSync.native(proj));
  check(p.length === 1 && p[0].cwd === fs.realpathSync.native(proj), `new terminals start at the workspace's root (${p[0]?.cwd})`);
  check((await until(() => win.title(), (t) => t === "proj", 5000)) === "proj", "the app window is titled after its workspace");
  await shot(win, "8-workspace.png");
  await menu("workspace.prev");
  await until(chip, (c) => c === "Home");
  const backTiles = await until(() => countOf(".windows-track > .tile"), (n) => n === tilesInHome);
  check((await chip()) === "Home" && backTiles === tilesInHome, `⌃⌘[ switches back to Home and its windows (${await chip()}, ${backTiles}/${tilesInHome})`);
  const again = await win.evaluate((p) => window.cmd.call("workspace.open", { path: p + "/" }), proj);
  check(again.created === false && again.workspace.id === sp.id, "opening the folder again returns the same workspace");
  await win.locator(".workspace-trigger").click();
  await win.locator(".workspace-menu").waitFor();
  const workspaceItems = () => countOf(".workspace-menu .workspace-item:not(.workspace-item-open, .workspace-item-close)");
  const listed = await until(workspaceItems, (n) => n === 2, 5000);
  check(listed === 2, `the switcher's menu lists both workspaces (${listed})`);
  const rows = await win.locator(".workspace-menu .workspace-item:not(.workspace-item-open, .workspace-item-close)").allTextContents();
  check(rows[0]?.includes("Home") && rows[1]?.includes("proj"), `the switcher's menu keeps the switcher's order, not recency (${rows.join(" | ")})`);
  await shot(win, "8-workspace-menu.png");
  await win.keyboard.press("Escape");
  // Change Icon…: the grid picker sets a Phosphor icon on the workspace, shown in the switcher.
  await win.evaluate((id) => window.cmd.call("workspace.update", { id, icon: null }), "home");
  await menu("workspace.icon");
  await win.locator(".icon-picker").waitFor();
  await focused(".icon-picker input");
  await win.keyboard.type("leaf");
  await until(() => win.locator(".icon-picker input").inputValue(), (v) => v === "leaf"); // Enter picks from what it shows
  await shot(win, "8-workspace-icon.png");
  await win.keyboard.press("Enter");
  const icon = await until(() => win.evaluate(() => window.cmd.call("workspace.list", {}).then((l) => l.find((x) => x.home).icon)), (i) => i === "leaf");
  check(icon === "leaf", `Change Workspace Icon… sets the workspace's icon (${icon})`);
  await gone(".icon-picker");
  // The Enter that picks is the picker's: it doesn't also click the switcher that gets the focus back.
  check((await win.locator(".workspace-trigger").getAttribute("aria-expanded")) === "false" && (await countOf(".workspace-menu")) === 0, "Enter in the icon picker doesn't open the switcher's menu");
  await win.evaluate((id) => window.cmd.call("workspace.close", { id }), sp.id);
  const still = (await until(inWorkspace, (l) => l.length === 0)).length;
  await gone(".icon-picker");
  await win.locator(".workspace-trigger").click();
  await win.locator(".workspace-menu").waitFor();
  const left = await until(workspaceItems, (n) => n === 1, 5000);
  check(still === 0 && left === 1, `closing a workspace ends its terminals and leaves the switcher (${still} terminals, ${left} Workspaces)`);
  check((await countOf(".workspace-menu .workspace-item-close")) === 0, "Home's switcher menu has no Close entry");
  // A row's actions (its ⋯): a menu of their own; Home's has no Close.
  await win.locator(".workspace-menu .workspace-item[aria-checked=true]").hover();
  await win.locator(".workspace-menu .workspace-item[aria-checked=true] .ui-menu-more").click();
  await win.locator(".workspace-actions").waitFor();
  const acts = await win.locator(".workspace-actions .ui-menu-item").allTextContents();
  check(acts.some((t) => t.startsWith("Rename")) && acts.some((t) => t.startsWith("Copy Path")) && !acts.some((t) => t.startsWith("Close")) && !acts.includes("Show"),
    `the shown workspace's ⋯ opens its actions, without Show or Close for Home (${acts.join(" | ")})`);
  await win.keyboard.press("Escape");
  await gone(".workspace-actions");
  // → on the highlighted row opens them too (once the menu has the focus: it takes it on the next frame).
  await win.locator(".workspace-trigger").click();
  await until(() => win.evaluate(() => !!document.activeElement?.closest(".workspace-menu")), (x) => x);
  await win.keyboard.press("ArrowRight");
  await win.locator(".workspace-actions").waitFor();
  await win.keyboard.press("Escape");
  await gone(".workspace-actions");
  // Closed workspaces are reopened from ⌘O (Recent), not the switcher.
  await menu("file.openWorkspace");
  const recentRow = () => win.locator(".palette-list li[role=option]", { has: win.locator('.palette-label:text-is("proj")') });
  check((await until(() => recentRow().count(), (n) => n === 1, 5000)) === 1, "a closed workspace shows under Recent in ⌘O");
  await shot(win, "8-workspace-recent.png");
  await recentRow().click();
  check((await until(chip, (c) => c === "proj")) === "proj", "choosing a recent workspace reopens and shows it");
  // The switcher offers to close the shown workspace; closed, Remove from Recent forgets it.
  await win.locator(".workspace-trigger").click();
  const closeRow = await until(() => win.locator(".workspace-menu .workspace-item-close").allTextContents(), (t) => t.length === 1, 5000);
  check(closeRow[0]?.includes("proj"), `the switcher's menu closes the shown workspace (${closeRow.join(" | ")})`);
  await win.keyboard.press("Escape");
  await win.evaluate((id) => window.cmd.call("workspace.close", { id }), sp.id);
  await until(chip, (c) => c === "Home");
  await menu("file.openWorkspace");
  await until(() => recentRow().count(), (n) => n === 1, 5000);
  await recentRow().click({ button: "right" });
  await win.locator(".ui-menu-item", { hasText: "Remove from Recent" }).click();
  const forgotten = await until(() => win.evaluate((id) => window.cmd.call("workspace.list", { closed: true }).then((l) => l.some((x) => x.id === id)), sp.id), (x) => x === false, 5000);
  check(!forgotten && (await until(() => recentRow().count(), (n) => n === 0, 5000)) === 0, "Remove from Recent forgets a closed workspace and drops its row");
  await win.keyboard.press("Escape");
});

// `cmd …` from this checkout, talking to this run's core (not the pane's this runs in).
const cli = (...args) =>
  new Promise((resolve, reject) => {
    const env = { ...process.env, CMD_HOME: home };
    delete env.CMD_SOCKET;
    execFile(process.execPath, ["--no-warnings", path.join(root, "packages/cli/src/main.ts"), ...args], { env }, (err, stdout, stderr) => (err ? reject(new Error(`cmd ${args.join(" ")}: ${stderr || err.message}`)) : resolve(stdout)));
  });
const HELLO = path.join(root, "apps/desktop/test/fixtures/plugins/hello");
const pluginInfo = (id) => win.evaluate((id) => window.cmd.call("plugins.list", {}).then((l) => l.plugins.find((p) => p.id === id) ?? null), id);
const windowsOf = (kind) => win.evaluate((kind) => window.cmd.call("window.list", {}).then((l) => l.filter((w) => w.kind === kind)), kind);

// Plugins (docs/61): the test plugin, linked as a plugin author does, in every place the
// app shows it: the Library's widgets, its two windows (plain DOM and React with the kit) and
// their state, its commands in the Plugins menu (one run by the view half, one by the core half,
// which counts in its storage and tells the view), its setting in Settings → Plugins reaching the
// views live, its theme in Settings → Appearance, and turning it off and on again.
await scenario("plugins", async () => {
  const linked = await cli("plugin", "link", HELLO);
  const info = await until(() => pluginInfo("test.hello"), (p) => p?.state === "active");
  check(info?.source === "linked" && info.state === "active" && linked.includes("Hello"), `cmd plugin link loads the test plugin (${info?.state}, ${linked.trim()})`);

  // New…: the plugin's windows are windows like any other, a linked plugin's named by its title.
  await menu("file.new");
  await win.waitForSelector(".palette .palette-input", { timeout: 10_000 });
  const pluginRows = () => win.locator(".palette-list li[role=option]").evaluateAll((rows) => rows.map((r) => `${r.querySelector(".palette-label")?.textContent} | ${r.querySelector("kbd")?.textContent ?? ""}`));
  const offered = await until(pluginRows, (r) => r.includes("Hello Panel | Hello"));
  await win.mouse.move(0, 0);
  // Filtered to the plugin's windows, for the shot.
  await win.locator(".palette-input").fill("Hello");
  await until(() => win.locator(".palette-list .palette-label").allTextContents(), (l) => l.includes("Hello Panel") && l.includes("Hello"));
  await shot(win, "new-picker-plugin.png");
  check(offered.includes("Hello Panel | Hello") && offered.includes("Hello | Hello"), `the plugin's windows are in New…, each with the plugin's title (${offered.filter((r) => r.includes("Hello")).join(", ")})`);
  await win.locator(".palette-input").fill("Hello Panel");
  await win.waitForSelector(`.palette-list li.on .palette-label:text-is("Hello Panel")`, { timeout: 10_000 }).catch(expired("Hello Panel highlighted"));
  await win.keyboard.press("Enter");
  await gone(".palette");
  const [panel] = await until(() => windowsOf("plugin:test.hello/panel"), (l) => l.length === 1);
  const hello = await win.evaluate(() => window.cmd.call("window.open", { kind: "plugin:test.hello/hello", input: {} }));
  check(!!panel && hello?.kind === "plugin:test.hello/hello", "the plugin's window types open (one from New…, one over RPC)");

  const helloTile = win.locator(`.tile[data-pane="${hello.id}"] [data-plugin="test.hello"]`);
  const panelTile = win.locator(`.tile[data-pane="${panel.id}"] [data-plugin="test.hello"]`);
  const helloText = () => helloTile.locator(".hello-text").textContent().catch(() => "");
  const panelText = () => panelTile.textContent().catch(() => "");
  let t = await until(helloText, (x) => /^Hello from Hello/.test(x ?? ""));
  check(/^Hello from Hello/.test(t ?? ""), `the plain DOM window draws (${t})`);
  t = await until(panelText, (x) => /Hello, Home/.test(x ?? "") && /Clicked 0 times/.test(x ?? ""));
  check(/Hello, Home/.test(t) && /Clicked 0 times/.test(t), `the React window draws with the kit (${t})`);
  await panelTile.getByRole("button", { name: "Click" }).click();
  t = await until(panelText, (x) => /Clicked 1 times/.test(x ?? ""));
  const state = (await until(() => windowsOf("plugin:test.hello/panel"), (l) => l[0]?.state?.count === 1))[0]?.state;
  check(/Clicked 1 times/.test(t) && state?.count === 1, `the kit's button changes the window's state (${JSON.stringify(state)})`);

  // The core half: it counted the windows opened since it started, and Stamp Hello (its command) tells the view.
  const core = () => panelTile.locator("[data-hello-core]").textContent().catch(() => "");
  t = await until(core, (x) => /Core: [1-9]\d* opened, 0 stamped/.test(x ?? ""));
  check(/Core: [1-9]\d* opened, 0 stamped/.test(t ?? ""), `the view reads its core half's rpc method, which follows app events (${t})`);
  await menu("plugin:test.hello.stamp");
  t = await until(core, (x) => /1 stamped/.test(x ?? ""));
  const stats = JSON.parse(await cli("plugin", "call", "test.hello", "stats"));
  check(/1 stamped/.test(t ?? "") && stats.stamps === 1, `Plugins → Stamp Hello runs in the core half, kept in its storage, and its event reaches the view (${t}; cmd plugin call: ${JSON.stringify(stats)})`);
  await menu("plugin:test.hello.greet");
  const toasts = await until(() => win.locator(".ui-toast-text").allTextContents(), (l) => l.some((x) => x === "Hello from Home"));
  check(toasts.includes("Hello from Home"), `Plugins → Say Hello runs the view half's command (${toasts.join(" | ")})`);
  await menu("view.grid");
  await still();
  await shot(win, "plugins-windows.png");

  // Settings → Plugins: its setting, saved, reaches both windows live.
  const opened = app.waitForEvent("window");
  await menu("app.settings");
  const sw = await opened;
  await sw.waitForSelector(".ui-split-pane .ui-list-row");
  const page = (name) => sw.locator(".ui-split-pane .ui-list-row", { has: sw.getByText(name, { exact: true }) }).click();
  const row = (title) => sw.locator(".ui-row", { has: sw.locator(".ui-row-title", { hasText: title }) });
  await page("Plugins");
  const greeting = row("Greeting").locator("input");
  await greeting.waitFor();
  await shot(sw, "plugins-settings.png");
  await greeting.fill("Howdy");
  await greeting.press("Enter");
  const saved = await until(() => win.evaluate(() => window.cmd.call("settings.get", {})).then((s) => s.settings?.["plugins.test.hello.greeting"] ?? s["plugins.test.hello.greeting"]).catch(() => null), (v) => v === "Howdy");
  t = await until(helloText, (x) => /^Howdy from Hello/.test(x ?? ""));
  const p2 = await until(panelText, (x) => /Howdy, Home/.test(x ?? ""));
  check(saved === "Howdy" && /^Howdy/.test(t ?? "") && /Howdy, Home/.test(p2), `Settings → Plugins saves the plugin's setting and both windows follow it (${saved}; ${t}; ${p2.slice(0, 40)})`);

  // Off from its switch on the same page: its windows say so (and keep their state); Turn On in a window brings both back.
  await sw.getByRole("switch", { name: "Turn off Hello" }).click();
  const off = await until(() => win.locator(`.tile[data-pane="${hello.id}"], .tile[data-pane="${panel.id}"]`).filter({ hasText: "Hello is off" }).count(), (n) => n === 2);
  check(off === 2 && (await pluginInfo("test.hello"))?.state === "disabled", `turned off, each of its windows says so (${off})`);
  await sw.close();
  // (No still(): app.settings stays in main, so the board has no command to wait for, and nothing on it moved.)
  await shot(win, "plugins-off.png");
  await win.locator(`.tile[data-pane="${panel.id}"]`).getByRole("button", { name: "Turn On" }).click();
  t = await until(helloText, (x) => /^Howdy from Hello/.test(x ?? ""));
  const back = await until(panelText, (x) => /Clicked 1 times/.test(x ?? ""));
  check(/^Howdy/.test(t ?? "") && /Clicked 1 times/.test(back), `turned on again, both windows draw again with their state (${t}; ${back.slice(0, 40)})`);

  for (const id of [hello.id, panel.id]) await win.evaluate((id) => window.cmd.call("window.close", { id }), id);
  await win.evaluate(() => window.cmd.call("settings.reset", { key: "plugins.test.hello.greeting" }));
  await cli("plugin", "unlink", "test.hello");
  check((await until(() => pluginInfo("test.hello"), (p) => p === null)) === null, "cmd plugin unlink takes it away");
});

// Settings, opened on a page by a menu command (plugins.browse, themes.browse): the window it
// opens, or the one already open.
const settingsVia = async (id) => {
  const open = app.windows().find((p) => p !== win && /settings\.html/.test(p.url()));
  const opened = open ? null : app.waitForEvent("window");
  await menu(id);
  return open ?? (await opened);
};

// The store: a plugin packed with `cmd plugin pack`, listed by a community index (the
// CMD_PLUGINS_INDEX, a file: URL here), installed from Settings → Plugins' Browse Community
// through the trust confirmation, shown as installed, and uninstalled.
await scenario("plugin-store", async () => {
  const src = path.join(home, "greeter-src");
  fs.rmSync(src, { recursive: true, force: true });
  fs.cpSync(HELLO, src, { recursive: true, filter: (f) => !/^src(\/|$)/.test(path.relative(HELLO, f)) });
  const pkg = JSON.parse(fs.readFileSync(path.join(src, "package.json"), "utf8"));
  Object.assign(pkg, { name: "greeter", author: "e2e", repository: "https://github.com/e2e/greeter" });
  Object.assign(pkg.cmd, { id: "e2e.greeter", title: "Greeter" });
  fs.writeFileSync(path.join(src, "package.json"), JSON.stringify(pkg, null, 2));
  const web = path.join(home, "registry");
  fs.mkdirSync(web, { recursive: true });
  const tgz = path.join(web, "greeter-1.0.0.tgz");
  const report = await cli("plugin", "pack", src, "--out", tgz);
  const entry = JSON.parse(report.slice(report.indexOf("\n{") + 1));
  check(fs.existsSync(tgz) && entry.id === "e2e.greeter" && /^[0-9a-f]{64}$/.test(entry.sha256), `cmd plugin pack makes the .tgz and its index entry (${entry.id}, ${entry.sha256.slice(0, 8)}…)`);
  fs.mkdirSync(path.dirname(indexFile), { recursive: true });
  fs.writeFileSync(indexFile, JSON.stringify({ version: 1, plugins: [{ ...entry, asset: pathToFileURL(tgz).href }], blocked: [] }));
  await win.evaluate(() => window.cmd.call("plugins.registry", { refresh: true }));

  // Browse Plugins… opens Settings → Plugins.
  const sw = await settingsVia("plugins.browse");
  // The Community row names its author; the Installed one, once there, doesn't.
  const communityRow = sw.locator('[data-entry="e2e.greeter"]').filter({ hasText: "e2e · 1.0.0" });
  const installedRow = sw.locator('[data-entry="e2e.greeter"]').filter({ hasNotText: "e2e · 1.0.0" });
  await communityRow.getByRole("button", { name: "Install" }).click();
  const ask = sw.locator(".ui-dialog", { hasText: "Install Greeter?" });
  await ask.waitFor();
  const warns = (await ask.textContent()) ?? "";
  check(warns.includes("Plugins have cmd's full access to this Mac"), "Install asks first, and says what a plugin can do");
  await ask.getByRole("button", { name: "Install" }).click();
  const installed = await until(() => pluginInfo("e2e.greeter"), (p) => p?.state === "active");
  const badge = await until(() => communityRow.textContent(), (x) => /Installed/.test(x ?? ""));
  check(installed?.source === "installed" && fs.existsSync(path.join(pluginsHome, "e2e.greeter", "dist/view.js")) && /Installed/.test(badge ?? ""), `installed from Browse Community: active, in the plugins folder, and marked Installed (${installed?.state}, ${installed?.path})`);
  const rows = await until(() => installedRow.allTextContents(), (r) => r.length === 1);
  const sections = await sw.locator(".ui-form-section-title").allTextContents().catch(() => []);
  await shot(sw, "settings-plugins.png");
  check(["Included", "Installed", "Browse Community"].every((t) => sections.includes(t)), `Settings → Plugins has Included, Installed and Browse Community (${sections.join(", ")})`);

  // Uninstall… from its row's menu, confirmed.
  await app.evaluate(({ Menu }) => {
    const popup = Menu.prototype.popup;
    Menu.prototype.popup = function (o) {
      Menu.prototype.popup = popup;
      globalThis.__lastMenu = this.items.map((i) => i.label).filter(Boolean);
      this.items.find((i) => i.label === "Uninstall…")?.click();
      o?.callback?.();
    };
  });
  await installedRow.getByRole("button", { name: "More" }).click();
  await sw.locator(".ui-alert").getByRole("button", { name: "Uninstall", exact: true }).click();
  const gonePlugin = await until(() => pluginInfo("e2e.greeter"), (p) => p === null);
  const offered = await until(() => communityRow.getByRole("button", { name: "Install" }).count(), (n) => n === 1);
  check(gonePlugin === null && !fs.existsSync(path.join(pluginsHome, "e2e.greeter")) && offered === 1, `Uninstall… removes it, and Community offers it again (installed row was: ${rows[0]?.slice(0, 40)})`);
  await sw.close();
});

// Themes (docs/62): a theme file checked with `cmd theme validate`, listed by a community index
// (a file: URL), installed from Settings → Appearance's gallery with one press, chosen by pressing
// its card (the app's colours change), and uninstalled from its menu: the setting that named it falls back.
await scenario("theme-store", async () => {
  const web = path.join(home, "theme-registry");
  fs.mkdirSync(web, { recursive: true });
  const file = path.join(web, "test.sunrise.json");
  fs.copyFileSync(path.join(root, "apps/desktop/test/fixtures/themes/test.sunrise.json"), file);
  const report = await cli("theme", "validate", file);
  const entry = JSON.parse(report.slice(report.indexOf("\n{") + 1));
  check(entry.id === "test.sunrise" && entry.preview?.colors?.length === 8, `cmd theme validate prints its index entry with the preview (${entry.id}, ${entry.sha256?.slice(0, 8)}…)`);
  fs.mkdirSync(path.dirname(indexFile), { recursive: true });
  fs.writeFileSync(indexFile, JSON.stringify({ version: 1, plugins: [], themes: [{ ...entry, author: "e2e", description: "A warm light theme.", asset: pathToFileURL(file).href }], blocked: [] }));
  await win.evaluate(() => window.cmd.call("themes.registry", { refresh: true }));
  await win.evaluate(() => window.cmd.call("settings.set", { key: "theme.appearance", value: "light" }));
  await until(() => win.evaluate(() => document.documentElement.dataset.appearance), (a) => a === "light");
  const bg = () => win.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const themes = () => win.evaluate(() => window.cmd.call("themes.list", {}).then((l) => l.themes.map((t) => t.id)));

  // Browse Themes… opens Settings → Appearance, its gallery on the light themes (theme.appearance).
  const sw = await settingsVia("themes.browse");
  const card = sw.locator('.ui-theme-card[data-entry="test.sunrise"]');
  const look = await until(() => sw.locator(".themes-head [role=radio][aria-checked=true]").textContent().catch(() => ""), (t) => t === "Light");
  await card.getByRole("button", { name: "Install" }).click();
  const installed = await until(themes, (l) => l.includes("test.sunrise"));
  check(look === "Light" && installed.includes("test.sunrise") && fs.existsSync(path.join(themesHome, "test.sunrise.json")), `Install puts it in the themes folder with one press, from the Light gallery (${look}; ${installed.join(", ")})`);
  await card.getByRole("radio", { name: "Sunrise" }).click();
  const themed = await until(bg, (c) => c === "rgb(251, 243, 232)");
  const chosen = await win.evaluate(() => window.cmd.call("settings.get", {}).then((s) => s.settings?.["theme.light"] ?? s["theme.light"]));
  const inUse = await until(() => card.getAttribute("data-selected"), (x) => x === "true");
  check(themed === "rgb(251, 243, 232)" && chosen === "test.sunrise" && inUse === "true", `pressing its card makes it the light theme, and the app's colours change (${themed}, theme.light ${chosen})`);
  await shot(sw, "settings-themes.png");

  // Uninstall… from its row's menu, confirmed: the file goes, and the app goes back to the built-in light theme.
  await app.evaluate(({ Menu }) => {
    const popup = Menu.prototype.popup;
    Menu.prototype.popup = function (o) {
      Menu.prototype.popup = popup;
      this.items.find((i) => i.label === "Uninstall…")?.click();
      o?.callback?.();
    };
  });
  await card.getByRole("button", { name: "More" }).click();
  await sw.locator(".ui-alert").getByRole("button", { name: "Uninstall", exact: true }).click();
  const left = await until(themes, (l) => !l.includes("test.sunrise"));
  // theme.light still names it: a theme that's gone falls back to the built-in Light, as any unknown id does.
  const lightBg = "rgb(243, 243, 245)"; // the built-in Light's bg (packages/ui/src/themes/light.ts)
  const back = await until(bg, (c) => c === lightBg);
  check(!left.includes("test.sunrise") && !fs.existsSync(path.join(themesHome, "test.sunrise.json")) && back === lightBg, `Uninstall… removes it, and the app falls back to the built-in Light theme (${back})`);
  const offered = await until(() => card.getByRole("button", { name: "Install" }).count(), (n) => n === 1);
  check(offered === 1, "and Community offers it again");
  await sw.close();
  for (const key of ["theme.appearance", "theme.light"]) await win.evaluate((key) => window.cmd.call("settings.reset", { key }), key);
});

// The app window never leaves its page and opens no windows (it carries window.cmd): a web
// link that gets that far opens in a browser window instead (main/web-session.ts). Last:
// Playwright waits for good on the navigation that main prevented.
await scenario("app-window", async () => {
  const own = await win.evaluate(() => location.href);
  await win.evaluate((u) => void (location.href = u), "https://example.invalid/?away");
  const popup = await win.evaluate((u) => window.open(u) === null, "https://example.invalid/?popup");
  const forwarded = await until(() => win.evaluate(() => window.cmd.call("window.list", {})).then((l) => l.filter((w) => w.kind === "browser" && /\?(away|popup)/.test(JSON.stringify(w.state)))), (f) => f.length >= 2);
  const stayed = (await win.evaluate(() => location.href)) === own && (await win.evaluate(() => typeof window.cmd?.call)) === "function";
  check(stayed && popup && forwarded.length === 2, `an app window stays on its page and sends web links and pop-ups to browser windows (${stayed}, ${popup}, ${forwarded.length})`);
  for (const w of forwarded) await win.evaluate((id) => window.cmd.call("window.close", { id }), w.id);
  // Playwright still waits for the navigation the app refused (every locator would, in the scenarios after this one); a
  // same-document one ends that wait.
  await win.evaluate(() => history.replaceState(history.state, "", location.href));
});

// Claude's workers (docs/66), from real hook events: e2e/fake-workers.mjs in a terminal sends a host's
// events through the instance's own hook script, in steps (Enter for the next).
await scenario("workers", async () => {
  const term = await win.evaluate(() => window.cmd.call("window.open", { kind: "terminal", input: {} }));
  await tileIn(term.id);
  await until(() => paneText(term.id, 5), (t) => /\S/.test(t));
  const write = (data) => win.evaluate(([id, data]) => window.cmd.call("pane.write", { paneId: id, data }), [term.id, data]);
  const q = (s) => `'${s.replaceAll("'", "'\\''")}'`;
  await write(`${q(process.execPath)} ${q(path.join(root, "e2e", "fake-workers.mjs"))}\r`);
  const agents = () => win.evaluate(() => window.cmd.call("agent.list", {}));
  const byName = (list, name) => list.find((a) => a.name === name);
  // A row's status is its accessible description (SessionRow).
  const status = (name) => win.locator(`.navigator [role="treeitem"][aria-label^="${name}"]`).first().getAttribute("aria-description").catch(() => null);
  const host = () => win.locator(`.navigator [role="treeitem"][aria-level="1"][aria-description*="workers running"]`).first().getAttribute("aria-description").catch(() => null);

  // 1: three workers (one launched by another), all working; the host's turn ended.
  let list = await until(agents, (l) => ["Find the tracker's callers", "Build the worker sheet", "Check the tests"].every((n) => byName(l, n)?.state === "working"));
  const nested = byName(list, "Check the tests");
  check(nested?.parentId === byName(list, "Find the tracker's callers")?.id && nested?.spawn.agentType === "Explore", `a worker launched by a worker sits under it, named and typed (${nested?.parentId}, ${nested?.spawn.agentType})`);
  const one = await until(host, (s) => s === "Done · 3 workers running");
  check(one === "Done · 3 workers running", `the host whose turn ended says its workers run (${one})`);
  await shot(win, "workers-1-running.png");

  // 2: one asks: its row and its host need you.
  await write("\r");
  const asks = await until(() => status("Build the worker sheet"), (s) => s === "Allow Bash?");
  const needs = await until(() => win.locator(`.navigator [role="treeitem"][aria-level="1"][aria-description="Allow Bash?"]`).count(), (n) => n === 1);
  check(asks === "Allow Bash?" && needs === 1, `the worker that asks says so, and so does its host (${asks}, ${needs})`);
  await shot(win, "workers-2-asking.png");

  // 3: it fails; another finishes and the host reads its result in a turn of its own.
  await write("\r");
  list = await until(agents, (l) => byName(l, "Build the worker sheet")?.state === "failed" && byName(l, "Find the tracker's callers")?.state === "done");
  const failed = await until(() => status("Build the worker sheet"), (s) => /^Failed: /.test(s ?? ""));
  const done = await until(() => status("Find the tracker's callers"), (s) => /^Done /.test(s ?? ""));
  const three = await until(host, (s) => s === "Done · 1 of 3 workers running");
  check(/^Failed: .*529/.test(failed ?? "") && /^Done /.test(done ?? "") && three === "Done · 1 of 3 workers running", `failed and done workers say so, the host counts the one left (${failed} | ${done} | ${three})`);
  await shot(win, "workers-3-ended.png");

  // Show Worker: the worker itself, with its answer and its steps from its own transcript.
  await win.locator(`.navigator [role="treeitem"][aria-label^="Find the tracker's callers"]`).first().hover();
  await win.locator(`.navigator [role="treeitem"][aria-label^="Find the tracker's callers"] [aria-label="Show Worker"]`).first().click();
  const sheet = win.locator(".ui-dialog");
  const text = await until(() => sheet.textContent().catch(() => ""), (t) => t.includes("Three callers") && t.includes("Grep"));
  check(text.includes("Explore") && text.includes("Three callers") && text.includes("Grep"), `Show Worker shows its type, answer and steps (${text.slice(0, 120)})`);
  await shot(win, "workers-4-sheet.png");
  await win.keyboard.press("Escape");
  await gone(".ui-dialog");

  await write("\x03");
  await win.evaluate((id) => window.cmd.call("pane.kill", { paneId: id }), term.id);
});

server.close();
step("closing");
await Promise.race([closeApp(), new Promise((r) => setTimeout(r, 30_000))]);
await stopCore(home, { terminals: true });
// An exception main didn't catch is a bug even when every check passed (0.32.1: bundled ws broke the inspector's relay).
for (const line of mainCrashes(home)) failures.push({ scenario: "(main process)", error: line.replace(/^\S+ /, "") });
// Merged into what other shards and runs wrote (a part of a shard's time is its needs, run there too).
try {
  const tmp = `${timesFile}.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify({ ...readTimes(), ...took }, null, 1));
  fs.renameSync(tmp, timesFile);
} catch {}
report();
if (failures.length) console.log(`screenshots in ${shots}`);
else console.log(`all checks passed${process.env.E2E_SHOTS ? `; screenshots in ${shots}` : " (E2E_SHOTS=1 for screenshots)"}`);
// Done: don't let a handle Playwright leaves open keep us alive until the watchdog fires.
process.exit(failures.length ? 1 : 0);
