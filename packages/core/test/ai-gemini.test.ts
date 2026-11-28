// The Gemini CLI as an AI provider (docs/65; ai/cli/gemini.ts): a core on a socket, a fake
// `gemini` (fake-gemini.mjs) and the real `cmd mcp`, so a tool call goes the whole way. The
// environment, the settings file and policy that keep the person's settings and Gemini's own tools
// out, the sign-in check before every run, sessions, quota errors, abort, the one-shot calls.
// One live run against the real `gemini` with CMD_LIVE_GEMINI=1 (needs a Google sign-in and a
// writable ~/.gemini: not in the Agent Safehouse).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ModelMessage } from "ai";
import { Core } from "../src/kernel/core.ts";
import { BUILTIN_TOOLS, findGemini, geminiEnv, geminiFailure, geminiLimit, parseRetryDelay, POLICY, readActiveAccount, workspaceSettings } from "../src/ai/cli/gemini.ts";
import type { ToolSpec } from "../src/magic/tools.ts";
import { fakeFactory } from "./fake-pty.ts";

const MAIN = path.join(import.meta.dirname, "../../cli/src/main.ts");
const FAKE = path.join(import.meta.dirname, "fake-gemini.mjs");
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cmd-ai-gemini-")));
const state = path.join(dir, "fake");
const home = path.join(dir, "home");
let core: Core;

const ADD: ToolSpec = { name: "add", description: "Add two numbers", schema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"] }, explores: false };
type Run = { argv: string[]; env: string[]; prompt: string; settings: Record<string, any> | null; policy: string | null; system: string | null; cwd: string; pid: number; token: string | null };
const runs = (): Run[] => (fs.existsSync(path.join(state, "runs.jsonl")) ? fs.readFileSync(path.join(state, "runs.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Run) : []);
const user = (content: string): ModelMessage => ({ role: "user", content });
const arg = (a: string[], name: string) => a[a.indexOf(name) + 1];
const run = (c: Core, messages: ModelMessage[], over: Record<string, unknown> = {}) => c.ai.agent({ tier: "smart", purpose: "magic", system: "s", messages, tools: [], exec: async () => ({ output: "", isError: false }), maxSteps: 2, onText: () => {}, onStep: () => {}, ...over });
const signIn = (email: string | null) => {
  fs.mkdirSync(path.join(home, ".gemini"), { recursive: true });
  fs.writeFileSync(path.join(home, ".gemini", "google_accounts.json"), JSON.stringify({ active: email, old: [] }));
};

async function freshCore(name: string): Promise<Core> {
  const c = new Core({ socketPath: path.join(dir, `${name}.sock`), dbPath: null, settingsPath: null, terminals: fakeFactory().factory, pollMs: 0 });
  c.ai.usePlans({
    root: null,
    socketPath: path.join(dir, `${name}.sock`),
    home,
    silentMs: 1500,
    find: { "gemini-cli": () => FAKE },
    mcp: () => ({ command: process.execPath, args: ["--no-warnings", MAIN, "mcp"] }),
    // What must not reach the CLI: another home, keys, Vertex, another project, a pane.
    env: () => ({ ...process.env, FAKE_GEMINI_STATE: state, GEMINI_CLI_HOME: "/elsewhere", GEMINI_API_KEY: "k", GOOGLE_API_KEY: "k", GOOGLE_GENAI_USE_VERTEXAI: "true", GOOGLE_CLOUD_PROJECT: "p", GOOGLE_APPLICATION_CREDENTIALS: "/c.json", GEMINI_SYSTEM_MD: "/theirs.md", GEMINI_CLI_SYSTEM_SETTINGS_PATH: "/theirs.json", NO_BROWSER: "false", CMD_PANE_ID: "p1", CMD_PANE_TOKEN: "t" }),
  });
  await c.listen();
  await c.call("settings.set", { key: "ai.geminiCli.enabled", value: true });
  return c;
}

beforeAll(async () => {
  fs.chmodSync(FAKE, 0o755);
  signIn("someone@example.com");
  core = await freshCore("core");
});
afterAll(async () => {
  await core.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  signIn("someone@example.com");
  fs.rmSync(path.join(state, "runs.jsonl"), { force: true });
});

describe("the plan's status", () => {
  it("finds the CLI and the Google account it's signed in to", async () => {
    const st = await core.call("ai.plans.check", {});
    expect(st.plans?.["gemini-cli"]).toMatchObject({ state: "ready", enabled: true, path: FAKE, version: "0.62.0", account: "someone@example.com", models: { smart: { id: "pro" }, fast: { id: "flash" } } });
    expect(st.ready).toBe(true);
  });

  it("is signed out when the CLI has no active account", async () => {
    signIn(null);
    const c = await freshCore("out");
    expect((await c.call("ai.plans.check", {})).plans?.["gemini-cli"]).toMatchObject({ state: "signedOut", error: "Not signed in with Google." });
    await c.close();
  });
});

describe("agent runs", () => {
  it("runs a tool through cmd mcp and the run's bridge, with cmd's settings over the person's and only cmd's tools allowed", async () => {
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
    expect(r.messages.map((m) => m.content)).toEqual(["Adding. ", "tools: add; add said 5"]);
    expect(text).toBe("Adding. tools: add; add said 5");
    expect(steps).toBe(2);
    expect(r.usage).toMatchObject({ input: 200, output: 7, cacheRead: 1000, cacheWrite: 0 });
    expect(r.model).toBe("gemini-3.5-pro");

    const [x] = runs();
    const a = x!.argv;
    expect(a.slice(0, 2)).toEqual(["-p", " "]);
    expect(arg(a, "-o")).toBe("stream-json");
    expect(arg(a, "-m")).toBe("pro");
    expect(arg(a, "--approval-mode")).toBe("default");
    expect(arg(a, "--allowed-mcp-server-names")).toBe("cmdai");
    expect(a).toContain("--skip-trust");
    expect(a).toContain("--admin-policy");
    // cmd's workspace settings sit over the person's own (gemini refuses a system settings file outside a root-owned folder).
    expect(x!.settings).toMatchObject({
      security: { auth: { selectedType: "oauth-personal", enforcedType: "oauth-personal" } },
      mcp: { allowed: ["cmdai"] },
      hooksConfig: { enabled: false },
      skills: { enabled: false },
      tools: { exclude: BUILTIN_TOOLS },
    });
    expect(x!.settings!.mcpServers.cmdai).toMatchObject({ command: process.execPath, trust: true, env: { CMD_CALLER_TOKEN: "$CMD_CALLER_TOKEN", CMD_SOCKET: "$CMD_SOCKET" } });
    expect(a).toContain("-e");
    // The token is in gemini's environment, nowhere in a file or on a command line.
    expect(x!.token).toMatch(/^[\w-]{20,}$/);
    expect(a.join(" ")).not.toContain(x!.token!);
    expect(JSON.stringify(x!.settings)).not.toContain(x!.token!);
    expect(fs.readFileSync(path.join(x!.cwd, ".gemini", "settings.json"), "utf8")).not.toContain(x!.token!);
    expect(x!.policy).toBe(POLICY);
    expect(x!.system).toBe("You add numbers.");
    expect(x!.prompt).toContain("[tool] add 2 and 3");
    // Its own folder, empty but for the mark and its settings; none of the keys, the other home, Vertex, a pane.
    expect(path.basename(x!.cwd)).toBe("gemini");
    expect(fs.readdirSync(x!.cwd).sort()).toEqual([".cmd-ai", ".gemini"]);
    expect(x!.env).toEqual(expect.arrayContaining(["GEMINI_SYSTEM_MD", "GEMINI_CLI_TRUST_WORKSPACE", "NO_BROWSER", "CMD_CALLER_TOKEN", "CMD_SOCKET"]));
    expect(x!.env.filter((k) => !["GEMINI_SYSTEM_MD", "GEMINI_CLI_TRUST_WORKSPACE", "NO_BROWSER", "CMD_CALLER_TOKEN", "CMD_SOCKET"].includes(k) && !k.startsWith("CMD_LOG") && k !== "CMD_USAGE_URL")).toEqual([]);
    expect(x!.env.filter((k) => /PANE/.test(k))).toEqual([]);
    // The per-run files are gone, and the token with them: a late call finds no run.
    expect(fs.existsSync(arg(a, "--admin-policy")!)).toBe(false);
    expect(await core.call("tools.call", { run: x!.token!, name: "add", input: { a: 1, b: 1 } })).toMatchObject({ isError: true });
  });

  it("stops before a run when nobody is signed in, and finds the sign-in again afterwards", async () => {
    const c = await freshCore("signedout");
    await c.call("ai.plans.check", {});
    signIn(null);
    await expect(run(c, [user("[echo] hi")])).rejects.toThrow(/isn't signed in with Google/);
    expect(runs()).toHaveLength(0);
    expect(c.ai.status().plans!["gemini-cli"].state).toBe("signedOut");
    // Signed in since: the refusal asked the CLI again, so the next call goes through.
    signIn("someone@example.com");
    expect(() => run(c, [user("[echo] hi")])).toThrow(/isn't signed in/);
    await expect.poll(() => c.ai.status().plans!["gemini-cli"].state).toBe("ready");
    expect((await run(c, [user("[echo] hi")])).messages.at(-1)!.content).toContain("[echo] hi");
    await c.close();
  });

  it("keeps a conversation in one session: --session-id first, --resume after with only the newest message", async () => {
    const conv = (messages: ModelMessage[]) => run(core, messages, { session: "conv-1" });
    const first = await conv([user("[echo] first")]);
    expect(first.messages.at(-1)!.content).toContain("[echo] first");
    const second = await conv([user("[echo] first"), ...first.messages, user("[echo] second")]);
    const [a, b] = runs();
    const id = arg(a!.argv, "--session-id")!;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(arg(b!.argv, "--resume")).toBe(id);
    expect(b!.argv).not.toContain("--session-id");
    expect(b!.prompt).toBe("[echo] second");
    expect(second.messages.at(-1)!.content).toBe("[echo] second");

    // Gemini lost it: a new session, with the conversation so far as a transcript.
    fs.rmSync(path.join(state, `session-${id}`));
    const third = await conv([user("[echo] first"), ...first.messages, user("second"), ...second.messages, user("third")]);
    const r = runs();
    expect(r).toHaveLength(4);
    expect(r[3]!.argv).toContain("--session-id");
    expect(arg(r[3]!.argv, "--session-id")).not.toBe(id);
    expect(third.messages.at(-1)!.content).toContain("<conversation_so_far>");
  });

  it("stops a run that prints nothing, as one waiting for a Google sign-in", async () => {
    const c = await freshCore("silent");
    await expect(run(c, [user("[silent] hi")])).rejects.toThrow(/didn't start.*waiting for a Google sign-in/);
    expect(c.ai.status().plans!["gemini-cli"].state).toBe("signedOut");
    await expect.poll(() => alive(runs().at(-1)!.pid)).toBe(false);
    await c.close();
  });

  it("doesn't stop for a warning", async () => {
    const r = await run(core, [user("[retry] hi")]);
    expect(r.messages.at(-1)!.content).toBe("Back again.");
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

  it("marks the plan limited from a quota error, with when it lifts, and fails fast after", async () => {
    const c = await freshCore("limit");
    await expect(run(c, [user("[limit] hi")])).rejects.toThrow(/Your Gemini plan hit its limit/);
    const st = c.ai.status().plans!["gemini-cli"];
    expect(st.state).toBe("limited");
    // 3h45m12s from now.
    expect(st.limit!.resetsAt! - Date.now()).toBeGreaterThan((3 * 3600 + 45 * 60) * 1000);
    expect(st.limit!.resetsAt! - Date.now()).toBeLessThanOrEqual((3 * 3600 + 45 * 60 + 12) * 1000);
    expect(c.ai.ready("magic")).toBe(false);
    const before = runs().length;
    expect(() => c.ai.complete({ tier: "fast", purpose: "magic.name", prompt: "x" })).toThrow(/Gemini plan hit its limit/);
    expect(runs()).toHaveLength(before);
    await c.close();
  });

  it("marks the plan signed out when gemini fails its sign-in: exit 41 with nothing on stdout (as recorded), or an error result", async () => {
    for (const tag of ["authfail", "authresult"]) {
      const c = await freshCore(tag);
      await c.call("ai.plans.check", {});
      await expect(run(c, [user(`[${tag}] hi`)])).rejects.toThrow(/isn't signed in with Google/);
      expect(c.ai.status().plans!["gemini-cli"].state).toBe("signedOut");
      await c.close();
    }
  });
});

describe("one-shot calls", () => {
  it("answers text and objects on the fast model without tools or a session, and asks again once for a misfit", async () => {
    const c = await freshCore("once");
    const t = await c.ai.complete({ tier: "fast", purpose: "magic.name", system: "Be brief.", prompt: "say hi" });
    expect(t.value).toBe("Hello from the plan.");
    expect(t.model).toBe("gemini-3.5-flash");
    const schema = { type: "object", properties: { name: { type: "string" } }, required: ["name"] };
    const o = await c.ai.object<{ name: string }>({ tier: "fast", purpose: "magic.name", prompt: "[json] name it", schema });
    expect(o.value).toEqual({ name: "Login loop" });
    const bad = await c.ai.object<{ name: string }>({ tier: "fast", purpose: "magic.name", prompt: "[json] bad name it", schema });
    expect(bad.value).toEqual({ name: "Login loop" });
    const r = runs();
    expect(r).toHaveLength(4);
    for (const x of r) {
      expect(arg(x.argv, "-m")).toBe("flash");
      expect(x.argv).not.toContain("--session-id");
      expect(x.argv).not.toContain("--resume");
      expect(x.settings!.mcpServers).toEqual({});
      expect(path.basename(x.cwd)).toBe("gemini-once");
      expect(x.env).not.toContain("CMD_CALLER_TOKEN");
    }
    expect(r[1]!.prompt).toContain(JSON.stringify(schema));
    expect(r[3]!.prompt).toMatch(/didn't fit the schema \(no "name"\)/);
    expect(r[0]!.system).toBe("Be brief.");
    await c.close();
  });
});

describe("reading what gemini says", () => {
  it("reads the account list the CLI keeps, never a credential", () => {
    expect(readActiveAccount(home)).toBe("someone@example.com");
    signIn(null);
    expect(readActiveAccount(home)).toBeNull();
    expect(readActiveAccount(path.join(dir, "nowhere"))).toBeNull();
    signIn("someone@example.com");
  });

  it("finds quota errors and when they lift", () => {
    const now = 1_000_000;
    expect(parseRetryDelay("Your quota will reset after 3h45m12s.")).toBe((3 * 3600 + 45 * 60 + 12) * 1000);
    expect(parseRetryDelay("Suggested retry after 60s.")).toBe(60_000);
    expect(parseRetryDelay("reset after 2m")).toBe(120_000);
    expect(parseRetryDelay("nothing")).toBeUndefined();
    expect(geminiLimit("RESOURCE_EXHAUSTED: Quota exceeded. Suggested retry after 60s.", now)).toMatchObject({ resetsAt: now + 60_000 });
    expect(geminiLimit("Quota exceeded for requests per day", now)).toMatchObject({ window: "daily" });
    expect(geminiLimit("Loaded cached credentials.", now)).toBeNull();
    expect(geminiFailure("x", "FatalAuthenticationError").kind).toBe("auth");
    expect(geminiFailure("Manual authorization is required but the current session is non-interactive.").kind).toBe("auth");
    expect(geminiFailure("anything", undefined, 0, 41).kind).toBe("auth");
    expect(geminiFailure('Error resuming session: Invalid session identifier "x"').kind).toBe("resume");
    expect(geminiFailure("Loaded cached credentials.").kind).toBe("failed");
  });

  it("drops keys, Vertex, another home and settings overrides from the environment", () => {
    const env = geminiEnv({ PATH: "/bin", HOME: "/h", GEMINI_CLI_HOME: "/x", GEMINI_API_KEY: "k", GOOGLE_API_KEY: "k", GOOGLE_GENAI_USE_VERTEXAI: "1", GOOGLE_CLOUD_PROJECT: "p", GOOGLE_CLOUD_LOCATION: "l", GOOGLE_APPLICATION_CREDENTIALS: "/c", GEMINI_CLI_SYSTEM_SETTINGS_PATH: "/s", GEMINI_SYSTEM_MD: "/m", CMD_PANE_TOKEN: "p", CMD_SOCKET: "s" });
    expect(env).toEqual({ PATH: "/bin", HOME: "/h" });
    const bin = path.join(dir, "gbin");
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, "gemini"), "#!/bin/sh\n", { mode: 0o755 });
    expect(findGemini({ PATH: bin }, dir)).toBe(path.join(bin, "gemini"));
  });

  it("writes workspace settings that name no server when a run has no tools", () => {
    const s = JSON.parse(workspaceSettings(null));
    expect(s.mcpServers).toEqual({});
    expect(s.mcp.allowed).toEqual(["cmdai"]);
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

// ── live (CMD_LIVE_GEMINI=1): the real, Google-signed-in `gemini` ─────

describe.skipIf(!process.env.CMD_LIVE_GEMINI)("live: the real gemini", () => {
  it("runs a two-tool task end to end through ai.agent()", async () => {
    const live = new Core({ socketPath: path.join(dir, "live.sock"), dbPath: null, settingsPath: null, terminals: fakeFactory().factory, pollMs: 0 });
    live.ai.usePlans({ root: null, socketPath: path.join(dir, "live.sock"), mcp: () => ({ command: process.execPath, args: ["--no-warnings", MAIN, "mcp"] }) });
    await live.listen();
    await live.call("settings.set", { key: "ai.geminiCli.enabled", value: true });
    const st = await live.call("ai.plans.check", {});
    console.log("plan:", JSON.stringify(st.plans?.["gemini-cli"]));
    const tools: ToolSpec[] = [ADD, { name: "shout", description: "Upper-cases a text", schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] }, explores: false }];
    const calls: string[] = [];
    let text = "";
    const t0 = Date.now();
    const r = await live.ai.agent({
      tier: "fast",
      purpose: "magic.smoke",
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
