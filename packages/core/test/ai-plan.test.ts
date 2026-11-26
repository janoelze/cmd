// The Claude plan as an AI provider (docs/65; ai/cli/): a core on a socket, a fake `claude`
// (fake-claude.mjs) and the real `cmd mcp`, so a tool call goes the whole way: the CLI starts
// cmd's MCP server with the run's token, the server asks the core, the core's bridge calls the
// run's exec. Routing by purpose, the environment, sessions, limits, a key refused, abort, and
// the one-shot calls. One live run against the real `claude` with CMD_LIVE_CLAUDE=1.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { planServes } from "@cmd/protocol";
import type { ModelMessage } from "ai";
import { Core } from "../src/kernel/core.ts";
import { findClaude, misfit, planEnv } from "../src/ai/cli/claude.ts";
import { limitInText, parseResetTime, promptOf, readRateLimit } from "../src/ai/cli/stream.ts";
import type { ToolSpec } from "../src/magic/tools.ts";
import { fakeFactory } from "./fake-pty.ts";

const MAIN = path.join(import.meta.dirname, "../../cli/src/main.ts");
const FAKE = path.join(import.meta.dirname, "fake-claude.mjs");
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cmd-ai-plan-")));
const state = path.join(dir, "fake");
let core: Core;

const ADD: ToolSpec = { name: "add", description: "Add two numbers", schema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"] }, explores: false };
const runs = () => (fs.existsSync(path.join(state, "runs.jsonl")) ? fs.readFileSync(path.join(state, "runs.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { argv: string[]; env: string[]; prompt: string; cwd: string; pid: number }) : []);
const user = (content: string): ModelMessage => ({ role: "user", content });

beforeAll(async () => {
  fs.chmodSync(FAKE, 0o755);
  core = new Core({
    socketPath: path.join(dir, "core.sock"),
    dbPath: null,
    settingsPath: null,
    terminals: fakeFactory().factory,
    pollMs: 0,
  });
  core.ai.usePlans({
    root: null,
    socketPath: path.join(dir, "core.sock"),
    find: { "claude-code": () => FAKE },
    mcp: () => ({ command: process.execPath, args: ["--no-warnings", MAIN, "mcp"] }),
    // What must not reach the CLI: another home, a key, another provider, a pane.
    env: () => ({ ...process.env, FAKE_CLAUDE_STATE: state, CLAUDE_CONFIG_DIR: "/elsewhere", ANTHROPIC_API_KEY: "sk-ant-x", ANTHROPIC_BASE_URL: "http://proxy", CLAUDE_CODE_USE_BEDROCK: "1", CMD_PANE_ID: "p1", CMD_PANE_TOKEN: "t" }),
  });
  await core.listen();
  await core.call("settings.set", { key: "ai.claudeCode.enabled", value: true });
});
afterAll(async () => {
  await core.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => fs.rmSync(path.join(state, "runs.jsonl"), { force: true }));

describe("the plan's status", () => {
  it("finds the CLI and the account it's signed in to", async () => {
    const st = await core.call("ai.plans.check", {});
    expect(st.plans?.["claude-code"]).toMatchObject({ state: "ready", enabled: true, path: FAKE, version: "2.1.332", account: "someone@example.com", plan: "Max 5x", models: { smart: { id: "sonnet" }, fast: { id: "haiku" } } });
    expect(st.ready).toBe(true);
  });

  it("serves only the purposes the setting names, by prefix", () => {
    expect(planServes("cockpit, magic", "cockpit")).toBe(true);
    expect(planServes("cockpit, magic", "cockpit.name")).toBe(true);
    expect(planServes("cockpit, magic", "magic.lab")).toBe(true);
    expect(planServes("cockpit, magic", "magicx")).toBe(false);
    expect(planServes("cockpit, magic", "journal.day")).toBe(false);
    expect(planServes("*", "journal.day")).toBe(true);
    expect(core.ai.ready("cockpit")).toBe(true);
    // Not the plan's, and no key: nothing to run on.
    expect(core.ai.ready("journal.day")).toBe(false);
    expect(() => core.ai.complete({ tier: "fast", purpose: "journal.day", prompt: "x" })).toThrow(/No AI provider/);
  });
});

describe("agent runs", () => {
  it("runs a tool through cmd mcp and the run's bridge, streams text and steps, counts usage", async () => {
    const calls: { name: string; input: unknown }[] = [];
    let text = "";
    let steps = 0;
    const r = await core.ai.agent({
      tier: "smart",
      purpose: "cockpit",
      system: "You add numbers.",
      messages: [user("[tool] add 2 and 3")],
      tools: [ADD],
      exec: async (c) => (calls.push({ name: c.name, input: c.input }), { output: String((c.input.a as number) + (c.input.b as number)), isError: false }),
      maxSteps: 4,
      onText: (d) => (text += d),
      onStep: () => steps++,
    });
    expect(calls).toEqual([{ name: "add", input: { a: 2, b: 3 } }]);
    expect(r.messages.at(-1)).toEqual({ role: "assistant", content: "tools: add; add said 5" });
    expect(text).toBe("tools: add; add said 5");
    expect(steps).toBe(2);
    expect(r.model).toBe("claude-sonnet-5");
    expect(r.usage).toMatchObject({ input: 10, output: 5, cacheRead: 100, cacheWrite: 20, estimateUSD: 0.0003 });
    expect(r.usage.costUSD).toBeUndefined();

    const [run] = runs();
    const a = run!.argv;
    // cmd's folder, the plan's home, cmd's tools only.
    expect(path.basename(run!.cwd)).toBe("claude");
    // Empty but for the mark that keeps its sessions out of transcript search.
    expect(fs.readdirSync(run!.cwd)).toEqual([".cmd-ai"]);
    expect(run!.env.filter((k) => !k.startsWith("CMD_"))).toEqual([]);
    expect(run!.env).not.toContain("CMD_PANE_ID");
    for (const [flag, value] of [["--model", "sonnet"], ["--tools", ""], ["--setting-sources", "project"], ["--permission-prompts", "none"], ["--disallowedTools", "Agent"], ["--allowedTools", "mcp__cmd__add"], ["--max-turns", "5"], ["--input-format", "stream-json"], ["--output-format", "stream-json"]]) expect(a[a.indexOf(flag!) + 1]).toBe(value);
    for (const flag of ["-p", "--strict-mcp-config", "--verbose", "--include-partial-messages", "--no-session-persistence", "--system-prompt-file", "--mcp-config"]) expect(a).toContain(flag);
    expect(a).not.toContain("--bare");
    // The per-run files are gone, and the token with them: a late call finds no run.
    expect(fs.existsSync(a[a.indexOf("--mcp-config") + 1]!)).toBe(false);
    const late = await core.call("tools.call", { run: "not-a-run", name: "add", input: {} });
    expect(late).toMatchObject({ isError: true });
    expect((await core.call("tools.list", { run: "not-a-run" })).tools).toEqual([]);
  });

  it("keeps a conversation in one CLI session: the first run names it, later ones resume it with only the newest message", async () => {
    const run = (messages: ModelMessage[]) => core.ai.agent({ tier: "smart", purpose: "cockpit", session: "conv-1", system: "s", messages, tools: [], exec: async () => ({ output: "", isError: false }), maxSteps: 2, onText: () => {}, onStep: () => {} });
    const first = await run([user("[echo] first")]);
    expect(first.messages.at(-1)!.content).toBe("[echo] first");
    const second = await run([user("[echo] first"), ...first.messages, user("[echo] second")]);
    expect(second.messages.at(-1)!.content).toBe("[echo] second");
    const [a, b] = runs();
    const id = a!.argv[a!.argv.indexOf("--session-id") + 1]!;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(b!.argv[b!.argv.indexOf("--resume") + 1]).toBe(id);
    expect(b!.argv).not.toContain("--session-id");

    // The CLI lost it: a new session, with the conversation so far as a transcript.
    fs.rmSync(path.join(state, `session-${id}`));
    const third = await run([user("[echo] first"), ...first.messages, user("second"), ...second.messages, user("third")]);
    const r = runs();
    expect(r).toHaveLength(4);
    expect(r[3]!.argv).toContain("--session-id");
    expect(r[3]!.argv[r[3]!.argv.indexOf("--session-id") + 1]).not.toBe(id);
    expect(third.messages.at(-1)!.content).toContain("<conversation_so_far>");
    expect(third.messages.at(-1)!.content).toMatch(/third$/);
  });

  it("stops a run that would bill an API key", async () => {
    await expect(core.ai.agent({ tier: "smart", purpose: "cockpit", system: "s", messages: [user("[key] hi")], tools: [], exec: async () => ({ output: "", isError: false }), maxSteps: 2, onText: () => {}, onStep: () => {} })).rejects.toThrow(/would bill an API key \(ANTHROPIC_API_KEY\)/);
  });

  it("kills the CLI when the run is stopped", async () => {
    const ac = new AbortController();
    let text = "";
    const p = core.ai.agent({ tier: "smart", purpose: "cockpit", system: "s", messages: [user("[slow] wait")], tools: [], exec: async () => ({ output: "", isError: false }), maxSteps: 2, signal: ac.signal, onText: (d) => (text += d), onStep: () => {} });
    await expect.poll(() => text).toBe("Thinking");
    ac.abort(new Error("stopped by the person"));
    await expect(p).rejects.toThrow("stopped by the person");
    const pid = runs()[0]!.pid;
    await expect.poll(() => alive(pid)).toBe(false);
  });

  it("marks the plan limited from a refusing rate_limit_event, and fails fast after", async () => {
    await expect(core.ai.agent({ tier: "smart", purpose: "cockpit", system: "s", messages: [user("[limit] hi")], tools: [], exec: async () => ({ output: "", isError: false }), maxSteps: 2, onText: () => {}, onStep: () => {} })).rejects.toThrow(/session limit; it resets/);
    const st = core.ai.status().plans!["claude-code"];
    expect(st.state).toBe("limited");
    expect(st.limit).toMatchObject({ window: "five_hour", resetsAt: 4102444800_000 });
    expect(st.used).toMatchObject({ five_hour: 1, seven_day: 0.19 });
    expect(core.ai.ready("cockpit")).toBe(false);
    const before = runs().length;
    expect(() => core.ai.complete({ tier: "fast", purpose: "cockpit.name", prompt: "x" })).toThrow(/session limit/);
    expect(runs()).toHaveLength(before);
  });
});

describe("one-shot calls", () => {
  // Each on a core of its own: the limit from the test before stays with that one.
  it("answers text and objects on haiku without tools or a session, and asks again once for a misfit", async () => {
    const plan = await freshPlan();
    const t = await plan.ai.complete({ tier: "fast", purpose: "cockpit.name", system: "Be brief.", prompt: "say hi" });
    expect(t.value).toBe("Hello from the plan.");
    expect(t.model).toBe("claude-haiku-5-5");
    const o = await plan.ai.object<{ name: string }>({ tier: "fast", purpose: "cockpit.name", prompt: "[json] name it", schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } });
    expect(o.value).toEqual({ name: "Login loop" });
    const bad = await plan.ai.object<{ name: string }>({ tier: "fast", purpose: "cockpit.name", prompt: "[badjson] name it", schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } });
    expect(bad.value).toEqual({ name: "Login loop" });
    const r = runs();
    expect(r).toHaveLength(4);
    for (const x of r) {
      expect(x.argv[x.argv.indexOf("--model") + 1]).toBe("haiku");
      expect(x.argv).toContain("--no-session-persistence");
      expect(x.argv).not.toContain("--mcp-config");
      expect(x.argv).not.toContain("--input-format");
    }
    expect(r[1]!.argv).toContain("--json-schema");
    expect(r[3]!.prompt).toMatch(/didn't fit the schema \(no "name"\)/);
    await plan.close();
  });

  it("reads a limit from the CLI's message too", async () => {
    const plan = await freshPlan();
    await expect(plan.ai.complete({ tier: "fast", purpose: "magic", prompt: "[limittext] hi" })).rejects.toThrow(/session limit/);
    expect(plan.ai.status().plans!["claude-code"]).toMatchObject({ state: "limited", limit: { window: "five_hour" } });
    await plan.close();
  });
});

describe("reading the stream", () => {
  it("reads the windows and a refusal from rate_limit_event", () => {
    const info = { status: "allowed", resetsAt: 1795677600, rateLimitType: "five_hour", unifiedWindows: { five_hour: { utilization: 0.04, resetsAt: 1795677600, status: "allowed" }, seven_day: { utilization: 0.19, resetsAt: 1796173200, status: "allowed" } } };
    expect(readRateLimit(info)).toEqual({ used: { five_hour: 0.04, seven_day: 0.19 }, limit: null });
    expect(readRateLimit({ ...info, status: "rejected", rateLimitType: "seven_day", resetsAt: 1796173200 }).limit).toEqual({ window: "seven_day", resetsAt: 1796173200_000, message: "You've hit your weekly limit" });
  });

  it("finds limits and reset times in the CLI's words", () => {
    const now = new Date(2026, 10, 26, 14, 0).getTime();
    expect(parseResetTime("resets 6pm", now)).toBe(new Date(2026, 10, 26, 18, 0).getTime());
    expect(parseResetTime("resets 1:30pm (Europe/Berlin)", now)).toBe(new Date(2026, 10, 27, 13, 30).getTime());
    expect(parseResetTime("resets Oct 7 at 3am", now)).toBe(new Date(2027, 9, 7, 3, 0).getTime());
    expect(limitInText("You've hit your weekly limit · resets Dec 1 at 3am", now)).toMatchObject({ window: "seven_day", resetsAt: new Date(2026, 11, 1, 3, 0).getTime() });
    expect(limitInText("Claude AI usage limit reached|1795677600", now)).toMatchObject({ resetsAt: 1795677600_000 });
    expect(limitInText("Something else went wrong", now)).toBeNull();
  });

  it("sends the newest message, or the conversation before it when there's no session", () => {
    expect(promptOf([user("hi")])).toBe("hi");
    const conv: ModelMessage[] = [user("a"), { role: "assistant", content: [{ type: "text", text: "b" }, { type: "tool-call", toolCallId: "1", toolName: "look", input: { why: "x" } }] }, user("c")];
    expect(promptOf(conv, true)).toBe("c");
    expect(promptOf(conv)).toBe('<conversation_so_far>\nPerson: a\n\nYou: b\n[called look {"why":"x"}]\n</conversation_so_far>\n\nc');
  });

  it("checks an object's top level against its schema", () => {
    const schema = { type: "object", properties: { name: { type: "string" }, n: { type: "number" } }, required: ["name"] };
    expect(misfit(schema, { name: "x", n: 2 })).toBeNull();
    expect(misfit(schema, { n: 2 })).toBe('no "name"');
    expect(misfit(schema, { name: 1 })).toBe('"name" is integer, not string');
    expect(misfit(schema, undefined)).toBe("no JSON");
  });

  it("keeps the plan's home and drops keys, other homes and other providers from the CLI's environment", () => {
    const env = planEnv({ PATH: "/bin", HOME: "/h", CLAUDE_CONFIG_DIR: "/x", ANTHROPIC_API_KEY: "k", ANTHROPIC_AUTH_TOKEN: "t", ANTHROPIC_BASE_URL: "u", CLAUDE_CODE_USE_VERTEX: "1", CLAUDE_CODE_USE_FOUNDRY: "1", CLAUDECODE: "1", CMD_PANE_TOKEN: "p", CMD_SOCKET: "s" });
    expect(env).toEqual({ PATH: "/bin", HOME: "/h", MCP_TOOL_TIMEOUT: "900000" });
    expect(findClaude({ PATH: path.dirname(FAKE) }, dir)).toBeNull(); // only a file named claude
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

/** A core of its own (a limit from another test doesn't carry over). */
async function freshPlan(): Promise<Core> {
  const c = new Core({ socketPath: path.join(dir, `c${Math.random().toString(36).slice(2, 6)}.sock`), dbPath: null, settingsPath: null, terminals: fakeFactory().factory, pollMs: 0 });
  c.ai.usePlans({ root: null, socketPath: null, find: { "claude-code": () => FAKE }, mcp: () => null, env: () => ({ ...process.env, FAKE_CLAUDE_STATE: state }) });
  await c.call("settings.set", { key: "ai.claudeCode.enabled", value: true });
  return c;
}

// ── live (CMD_LIVE_CLAUDE=1): the real, signed-in `claude` on haiku ─────

describe.skipIf(!process.env.CMD_LIVE_CLAUDE)("live: the real claude", () => {
  it("runs a two-tool task end to end through ai.agent()", async () => {
    const live = new Core({ socketPath: path.join(dir, "live.sock"), dbPath: null, settingsPath: null, terminals: fakeFactory().factory, pollMs: 0 });
    live.ai.usePlans({ root: null, socketPath: path.join(dir, "live.sock"), mcp: () => ({ command: process.execPath, args: ["--no-warnings", MAIN, "mcp"] }) });
    await live.listen();
    await live.call("settings.set", { key: "ai.claudeCode.enabled", value: true });
    const st = await live.call("ai.plans.check", {});
    console.log("plan:", JSON.stringify(st.plans?.["claude-code"]));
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
  }, 120_000);
});
