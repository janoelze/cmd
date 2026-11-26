// The ChatGPT plan as an AI provider (docs/65; ai/cli/codex.ts): a core on a socket, a fake
// `codex` (fake-codex.mjs) and the real `cmd mcp`, so a tool call goes the whole way. The
// environment, the sign-in check before every run, the flags that keep the person's config and
// Codex's own tools out, sessions, limits, abort, the one-shot calls. One live run against the
// real `codex` with CMD_LIVE_CODEX=1 (needs a writable ~/.codex: not in the Agent Safehouse).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ModelMessage } from "ai";
import { Core } from "../src/kernel/core.ts";
import { codexEnv, codexFailure, codexLimit, findCodex, parseTryAgainAt, readLoginStatus, OFF_FEATURES } from "../src/ai/cli/codex.ts";
import type { ToolSpec } from "../src/magic/tools.ts";
import { fakeFactory } from "./fake-pty.ts";

const MAIN = path.join(import.meta.dirname, "../../cli/src/main.ts");
const FAKE = path.join(import.meta.dirname, "fake-codex.mjs");
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cmd-ai-codex-")));
const state = path.join(dir, "fake");
let auth: "chatgpt" | "apikey" | "none" = "chatgpt";
let core: Core;

const ADD: ToolSpec = { name: "add", description: "Add two numbers", schema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"] }, explores: false };
type Run = { argv: string[]; env: string[]; prompt: string; instructions: string | null; cwd: string; pid: number; token: string | null };
const runs = (): Run[] => (fs.existsSync(path.join(state, "runs.jsonl")) ? fs.readFileSync(path.join(state, "runs.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Run) : []);
const user = (content: string): ModelMessage => ({ role: "user", content });
const flag = (a: string[], name: string, value: string) => a.some((x, i) => x === name && a[i + 1] === value);
const override = (a: string[], key: string) => a.find((x, i) => a[i - 1] === "-c" && x.startsWith(`${key}=`))?.slice(key.length + 1);
const run = (c: Core, messages: ModelMessage[], over: Record<string, unknown> = {}) => c.ai.agent({ tier: "smart", purpose: "cockpit", system: "s", messages, tools: [], exec: async () => ({ output: "", isError: false }), maxSteps: 2, onText: () => {}, onStep: () => {}, ...over });

const planOptions = (socketPath: string | null) => ({
  root: null,
  socketPath,
  find: { codex: () => FAKE },
  mcp: () => ({ command: process.execPath, args: ["--no-warnings", MAIN, "mcp"] }),
  // What must not reach the CLI: another home, keys, another endpoint, a pane.
  env: () => ({ ...process.env, FAKE_CODEX_STATE: state, FAKE_CODEX_AUTH: auth, CODEX_HOME: "/elsewhere", OPENAI_API_KEY: "sk-x", CODEX_API_KEY: "sk-y", OPENAI_BASE_URL: "http://proxy", CMD_PANE_ID: "p1", CMD_PANE_TOKEN: "t" }),
});

async function freshCore(name: string): Promise<Core> {
  const c = new Core({ socketPath: path.join(dir, `${name}.sock`), dbPath: null, settingsPath: null, terminals: fakeFactory().factory, pollMs: 0 });
  c.ai.usePlans(planOptions(path.join(dir, `${name}.sock`)));
  await c.listen();
  await c.call("settings.set", { key: "ai.codex.enabled", value: true });
  return c;
}

beforeAll(async () => {
  fs.chmodSync(FAKE, 0o755);
  core = await freshCore("core");
});
afterAll(async () => {
  await core.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  auth = "chatgpt";
  fs.rmSync(path.join(state, "runs.jsonl"), { force: true });
});

describe("the plan's status", () => {
  it("finds the CLI and says it's signed in to ChatGPT (it doesn't say whose account)", async () => {
    const st = await core.call("ai.plans.check", {});
    expect(st.plans?.codex).toMatchObject({ state: "ready", enabled: true, path: FAKE, version: "0.144.5", models: { smart: { id: "gpt-5.6-terra" }, fast: { id: "gpt-5.6-luna" } } });
    expect(st.plans?.codex.account).toBeUndefined();
    expect(st.ready).toBe(true);
  });

  it("is signed out with an API key, and when nobody is signed in", async () => {
    auth = "apikey";
    const c = await freshCore("apikey");
    expect((await c.call("ai.plans.check", {})).plans?.codex).toMatchObject({ state: "signedOut", error: "Signed in with an API key, not a ChatGPT plan." });
    auth = "none";
    expect((await c.call("ai.plans.check", {})).plans?.codex).toMatchObject({ state: "signedOut", error: "Not signed in." });
    await c.close();
  });

  it("is off until switched on", async () => {
    const c = new Core({ socketPath: path.join(dir, "off.sock"), dbPath: null, settingsPath: null, terminals: fakeFactory().factory, pollMs: 0 });
    c.ai.usePlans(planOptions(null));
    expect((await c.call("ai.plans.check", {})).plans?.codex).toMatchObject({ state: "off", enabled: false });
    await c.close();
  });
});

describe("agent runs", () => {
  it("runs a tool through cmd mcp and the run's bridge, with the token in the environment and no config of the person's", async () => {
    const calls: { name: string; input: unknown }[] = [];
    let text = "";
    let steps = 0;
    const r = await run(core, [user("[tool] add 2 and 3")], {
      system: "You add numbers.",
      tools: [ADD],
      exec: async (c: { name: string; input: Record<string, unknown> }) => (calls.push({ name: c.name, input: c.input }), { output: String((c.input.a as number) + (c.input.b as number)), isError: false }),
      maxSteps: 4,
      onText: (d: string) => (text += d),
      onStep: () => steps++,
    });
    expect(calls).toEqual([{ name: "add", input: { a: 2, b: 3 } }]);
    expect(r.messages.at(-1)).toEqual({ role: "assistant", content: "tools: add; add said 5" });
    expect(text).toBe("tools: add; add said 5");
    expect(steps).toBe(1);
    // OpenAI counts cached tokens inside input_tokens; cmd counts them apart.
    expect(r.usage).toMatchObject({ input: 200, output: 7, cacheRead: 1000, cacheWrite: 0 });
    expect(r.model).toBe("gpt-5.6-terra");

    const [x] = runs();
    const a = x!.argv;
    expect(a.slice(0, 2)).toEqual(["exec", "--json"]);
    for (const f of ["--ignore-user-config", "--ignore-rules", "--skip-git-repo-check", "--ephemeral"]) expect(a).toContain(f);
    expect(a.at(-1)).toBe("-"); // the prompt comes on stdin
    expect(flag(a, "-m", "gpt-5.6-terra")).toBe(true);
    expect(override(a, "sandbox_mode")).toBe('"read-only"');
    expect(override(a, "approval_policy")).toBe('"never"');
    expect(override(a, "web_search")).toBe('"disabled"');
    for (const f of OFF_FEATURES) expect(flag(a, "--disable", f)).toBe(true);
    expect(OFF_FEATURES).toContain("shell_tool");
    expect(JSON.parse(override(a, "mcp_servers.cmd.command")!)).toBe(process.execPath);
    expect(JSON.parse(override(a, "mcp_servers.cmd.args")!).at(-1)).toBe("mcp");
    expect(override(a, "mcp_servers.cmd.env_vars")).toBe('["CMD_CALLER_TOKEN","CMD_SOCKET"]');
    // cmd's prompt instead of Codex's, from a file that's gone with the run.
    expect(x!.instructions).toBe("You add numbers.");
    expect(fs.existsSync(JSON.parse(override(a, "model_instructions_file")!))).toBe(false);
    // The token is in codex's environment, nowhere on a command line.
    expect(x!.token).toMatch(/^[\w-]{20,}$/);
    expect(a.join(" ")).not.toContain(x!.token!);
    // Its own folder, empty but for the mark; none of the keys, the other home, the other endpoint, a pane.
    expect(path.basename(x!.cwd)).toBe("codex");
    expect(fs.readdirSync(x!.cwd)).toEqual([".cmd-ai"]);
    expect(x!.env.filter((k) => !k.startsWith("CMD_"))).toEqual([]);
    expect(x!.env).toEqual(expect.arrayContaining(["CMD_CALLER_TOKEN", "CMD_SOCKET"]));
    expect(x!.env.filter((k) => /PANE/.test(k))).toEqual([]);
    // The run is over: a late call finds no run.
    expect(await core.call("tools.call", { run: x!.token!, name: "add", input: { a: 1, b: 1 } })).toMatchObject({ isError: true });
  });

  it("stops a run when the sign-in turned out to be an API key, before anything is sent", async () => {
    auth = "apikey";
    await expect(run(core, [user("[echo] hi")])).rejects.toThrow(/signed in with an API key.*would bill that instead of your ChatGPT plan/);
    expect(runs()).toHaveLength(0);
    expect(core.ai.status().plans!.codex.error).toMatch(/API key/);
    auth = "chatgpt";
    await run(core, [user("[echo] hi")]);
    expect(core.ai.status().plans!.codex.error).toBeUndefined();
  });

  it("keeps a conversation in one thread: the first run names it, later ones resume it with only the newest message", async () => {
    const conv = (messages: ModelMessage[]) => run(core, messages, { session: "conv-1" });
    const first = await conv([user("[echo] first")]);
    expect(first.messages.at(-1)!.content).toBe("[echo] first");
    const second = await conv([user("[echo] first"), ...first.messages, user("[echo] second")]);
    expect(second.messages.at(-1)!.content).toBe("[echo] second");
    const [a, b] = runs();
    // A conversation is kept in ~/.codex; a call without one leaves nothing.
    expect(a!.argv).not.toContain("--ephemeral");
    expect(a!.argv[1]).not.toBe("resume");
    expect(b!.argv.slice(0, 3)).toEqual(["exec", "resume", "--json"]);
    expect(b!.argv.at(-2)).toBe("019a0000-0000-7000-8000-000000000001");
    expect(b!.argv.at(-1)).toBe("-");
    for (const f of ["--ignore-user-config", "--ignore-rules"]) expect(b!.argv).toContain(f);
    expect(override(b!.argv, "sandbox_mode")).toBe('"read-only"');

    // Codex lost it: a new thread, with the conversation so far as a transcript.
    fs.rmSync(path.join(state, "thread-019a0000-0000-7000-8000-000000000001"));
    const third = await conv([user("[echo] first"), ...first.messages, user("second"), ...second.messages, user("third")]);
    const r = runs();
    expect(r).toHaveLength(4);
    expect(r[3]!.argv[1]).not.toBe("resume");
    expect(third.messages.at(-1)!.content).toContain("<conversation_so_far>");
    expect(third.messages.at(-1)!.content).toMatch(/third$/);
  });

  it("doesn't stop for a retry notice", async () => {
    const r = await run(core, [user("[retry] hi")]);
    expect(r.messages.at(-1)!.content).toBe("Back again.");
  });

  it("marks the plan signed out when the sign-in keeps failing with 401 (as recorded from a codex without one)", async () => {
    const c = await freshCore("auth401");
    await c.call("ai.plans.check", {});
    await expect(run(c, [user("[auth401] hi")])).rejects.toThrow(/isn't signed in/);
    expect(c.ai.status().plans!.codex.state).toBe("signedOut");
    await c.close();
  });

  it("kills the CLI when the run is stopped", async () => {
    const ac = new AbortController();
    let text = "";
    const p = run(core, [user("[slow] wait")], { signal: ac.signal, onText: (d: string) => (text += d) });
    await expect.poll(() => text).toBe("Thinking");
    ac.abort(new Error("stopped by the person"));
    await expect(p).rejects.toThrow("stopped by the person");
    const pid = runs()[0]!.pid;
    await expect.poll(() => alive(pid)).toBe(false);
  });

  it("marks the plan limited from the usage-limit message, and fails fast after", async () => {
    const c = await freshCore("limit");
    await expect(run(c, [user("[limit] hi")])).rejects.toThrow(/Your ChatGPT plan hit its limit; it resets/);
    const st = c.ai.status().plans!.codex;
    expect(st.state).toBe("limited");
    expect(new Date(st.limit!.resetsAt!).getHours()).toBe(15);
    expect(new Date(st.limit!.resetsAt!).getMinutes()).toBe(42);
    expect(st.limit!.resetsAt!).toBeGreaterThan(Date.now());
    expect(c.ai.ready("cockpit")).toBe(false);
    const before = runs().length;
    expect(() => c.ai.complete({ tier: "fast", purpose: "cockpit.name", prompt: "x" })).toThrow(/ChatGPT plan hit its limit/);
    expect(runs()).toHaveLength(before);
    await c.close();
  });
});

describe("one-shot calls", () => {
  it("answers text and objects on the fast model without tools or a thread, and asks again once for a misfit", async () => {
    const c = await freshCore("once");
    const t = await c.ai.complete({ tier: "fast", purpose: "cockpit.name", system: "Be brief.", prompt: "say hi" });
    expect(t.value).toBe("Hello from the plan.");
    const schema = { type: "object", properties: { name: { type: "string" } }, required: ["name"] };
    const o = await c.ai.object<{ name: string }>({ tier: "fast", purpose: "cockpit.name", prompt: "[json] name it", schema });
    expect(o.value).toEqual({ name: "Login loop" });
    const bad = await c.ai.object<{ name: string }>({ tier: "fast", purpose: "cockpit.name", prompt: "[json] bad name it", schema });
    expect(bad.value).toEqual({ name: "Login loop" });
    const r = runs();
    expect(r).toHaveLength(4);
    for (const x of r) {
      expect(flag(x.argv, "-m", "gpt-5.6-luna")).toBe(true);
      expect(x.argv).toContain("--ephemeral");
      expect(x.argv[1]).not.toBe("resume");
      expect(override(x.argv, "mcp_servers.cmd.command")).toBeUndefined();
    }
    expect(r[1]!.prompt).toContain(JSON.stringify(schema));
    expect(r[3]!.prompt).toMatch(/didn't fit the schema \(no "name"\)/);
    expect(r[0]!.instructions).toBe("Be brief.");
    await c.close();
  });
});

describe("reading what codex says", () => {
  it("reads the sign-in from `codex login status`", () => {
    expect(readLoginStatus("Logged in using ChatGPT")).toEqual({ signedIn: true, plan: true });
    expect(readLoginStatus("Logged in using an API key - sk-proj-***abcde")).toEqual({ signedIn: true, plan: false });
    expect(readLoginStatus("Not logged in")).toEqual({ signedIn: false, plan: false });
  });

  it("finds a limit and when it lifts in Codex's words", () => {
    const now = new Date(2026, 10, 26, 14, 0).getTime();
    expect(parseTryAgainAt("or try again at 3:42 PM.", now)).toBe(new Date(2026, 10, 26, 15, 42).getTime());
    expect(parseTryAgainAt("try again at 9:05 AM", now)).toBe(new Date(2026, 10, 27, 9, 5).getTime());
    expect(parseTryAgainAt("try again at Nov 28th, 2026 3:42 PM.", now)).toBe(new Date(2026, 10, 28, 15, 42).getTime());
    expect(codexLimit("You've hit your usage limit. Upgrade to Plus to continue using Codex (https://chatgpt.com/explore/plus), or try again at 3:42 PM.", now)).toMatchObject({ resetsAt: new Date(2026, 10, 26, 15, 42).getTime() });
    expect(codexLimit("You've hit your weekly usage limit. try again at Dec 1st 3:42 PM", now)).toMatchObject({ window: "seven_day" });
    expect(codexLimit("Something else went wrong", now)).toBeNull();
    expect(codexFailure("stream error: 401 Unauthorized").kind).toBe("auth");
    expect(codexFailure("Error: no saved session found with ID x").kind).toBe("resume");
    expect(codexFailure("boom").kind).toBe("failed");
  });

  it("drops keys, the other home and other endpoints from the environment, keeping the default home's sign-in", () => {
    const env = codexEnv({ PATH: "/bin", HOME: "/h", CODEX_HOME: "/x", CODEX_API_KEY: "k", OPENAI_API_KEY: "k", OPENAI_BASE_URL: "u", OPENAI_ORG_ID: "o", CMD_PANE_TOKEN: "p", CMD_SOCKET: "s", CMD_CALLER_TOKEN: "c" });
    expect(env).toEqual({ PATH: "/bin", HOME: "/h" });
    const bin = path.join(dir, "bin");
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, "codex"), "#!/bin/sh\n", { mode: 0o755 });
    expect(findCodex({ PATH: bin }, dir)).toBe(path.join(bin, "codex"));
    expect(findCodex({ PATH: path.dirname(FAKE) }, dir)).not.toContain(path.dirname(FAKE)); // only a file named codex
  });
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// ── live (CMD_LIVE_CODEX=1): the real, ChatGPT-signed-in `codex` ─────

describe.skipIf(!process.env.CMD_LIVE_CODEX)("live: the real codex", () => {
  it("runs a two-tool task end to end through ai.agent()", async () => {
    const live = new Core({ socketPath: path.join(dir, "live.sock"), dbPath: null, settingsPath: null, terminals: fakeFactory().factory, pollMs: 0 });
    live.ai.usePlans({ root: null, socketPath: path.join(dir, "live.sock"), mcp: () => ({ command: process.execPath, args: ["--no-warnings", MAIN, "mcp"] }) });
    await live.listen();
    await live.call("settings.set", { key: "ai.codex.enabled", value: true });
    const st = await live.call("ai.plans.check", {});
    console.log("plan:", JSON.stringify(st.plans?.codex));
    const tools: ToolSpec[] = [ADD, { name: "shout", description: "Upper-cases a text", schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] }, explores: false }];
    const calls: string[] = [];
    let text = "";
    const t0 = Date.now();
    const r = await live.ai.agent({
      tier: "fast",
      purpose: "cockpit.smoke",
      session: "live-smoke",
      system: "You are a test harness. Use the tools for every step; answer in one short line.",
      messages: [user("Add 19 and 23 with the add tool, then shout the sum written as English words (like \"forty-two\") with the shout tool. Reply with the shouted word only.")],
      tools,
      exec: async (c) => {
        calls.push(`${c.name}(${JSON.stringify(c.input)})`);
        if (c.name === "add") return { output: String(Number(c.input.a) + Number(c.input.b)), isError: false };
        return { output: String(c.input.text).toUpperCase(), isError: false };
      },
      maxSteps: 4,
      onText: (d) => (text += d),
      onStep: () => {},
    });
    console.log("calls:", calls, "\ntext:", JSON.stringify(text), "\nresult:", JSON.stringify(r), `\n${Date.now() - t0} ms`);
    expect(calls[0]).toMatch(/^add\(/);
    expect(calls.some((c) => c.startsWith("shout("))).toBe(true);
    expect(String(r.messages.at(-1)?.content)).toMatch(/FORTY/);
    await live.close();
  }, 180_000);
});
