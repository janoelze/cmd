// Which plan serves a call when several are on (docs/65): ai.plan.provider names the one that
// serves first, the others follow in Claude, ChatGPT, Gemini order, a plan that is limited,
// signed out or off is skipped, and with none able to serve the first that's on says why.
// Three fake CLIs (fake-claude.mjs, fake-codex.mjs, fake-gemini.mjs) answer, each in its own model.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { planOrder } from "@cmd/protocol";
import { Core } from "../src/kernel/core.ts";
import { fakeFactory } from "./fake-pty.ts";

const here = import.meta.dirname;
const FAKES = { claude: path.join(here, "fake-claude.mjs"), codex: path.join(here, "fake-codex.mjs"), gemini: path.join(here, "fake-gemini.mjs") };
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cmd-ai-routing-")));
const home = path.join(dir, "home");
let core: Core;

const set = (key: string, value: unknown) => core.call("settings.set", { key, value } as never);
const who = async (purpose = "cockpit.name") => (await core.ai.complete({ tier: "fast", purpose, prompt: "[echo] hi" })).model;
const MODELS = { claude: "claude-haiku-5-5", codex: "gpt-5.6-luna", gemini: "gemini-3.5-flash" };

beforeAll(async () => {
  for (const f of Object.values(FAKES)) fs.chmodSync(f, 0o755);
  fs.mkdirSync(path.join(home, ".gemini"), { recursive: true });
  fs.writeFileSync(path.join(home, ".gemini", "google_accounts.json"), JSON.stringify({ active: "someone@example.com", old: [] }));
  core = new Core({ socketPath: path.join(dir, "core.sock"), dbPath: null, settingsPath: null, terminals: fakeFactory().factory, pollMs: 0 });
  core.ai.usePlans({
    root: null,
    socketPath: null,
    home,
    find: { "claude-code": () => FAKES.claude, codex: () => FAKES.codex, "gemini-cli": () => FAKES.gemini },
    mcp: () => null,
    env: () => ({ ...process.env, FAKE_CLAUDE_STATE: path.join(dir, "c"), FAKE_CODEX_STATE: path.join(dir, "x"), FAKE_GEMINI_STATE: path.join(dir, "g") }),
  });
  await core.listen();
  await core.call("ai.plans.check", {});
});
afterAll(async () => {
  await core.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("the order", () => {
  it("is the preferred plan, then the others as Claude, ChatGPT, Gemini", () => {
    expect(planOrder(undefined)).toEqual(["claude-code", "codex", "gemini-cli"]);
    expect(planOrder("codex")).toEqual(["codex", "claude-code", "gemini-cli"]);
    expect(planOrder("gemini-cli")).toEqual(["gemini-cli", "claude-code", "codex"]);
    expect(planOrder("nonsense")).toEqual(["claude-code", "codex", "gemini-cli"]);
  });
});

describe("routing", () => {
  it("has no plan until one is switched on, and says all three in the status", async () => {
    expect(core.ai.ready("cockpit.name")).toBe(false);
    expect(Object.keys(core.ai.status().plans!)).toEqual(["claude-code", "codex", "gemini-cli"]);
    expect(core.ai.status().plans!["gemini-cli"]).toMatchObject({ state: "off", account: "someone@example.com" });
  });

  it("goes to the one plan that's on", async () => {
    await set("ai.plan.purposes", "cockpit");
    await set("ai.codex.enabled", true);
    expect(await who()).toBe(MODELS.codex);
    await set("ai.codex.enabled", false);
    await set("ai.geminiCli.enabled", true);
    expect(await who()).toBe(MODELS.gemini);
  });

  it("goes to the preferred plan, Claude by default, and the rest follow when it can't", async () => {
    await set("ai.claudeCode.enabled", true);
    await set("ai.codex.enabled", true);
    await set("ai.geminiCli.enabled", true);
    expect(await who()).toBe(MODELS.claude);
    await set("ai.plan.provider", "codex");
    expect(await who()).toBe(MODELS.codex);
    await set("ai.plan.provider", "gemini-cli");
    expect(await who()).toBe(MODELS.gemini);
    // Not a purpose of the plans' own: no plan.
    expect(core.ai.ready("journal.day")).toBe(false);
    // The preferred one is off: the next in order.
    await set("ai.geminiCli.enabled", false);
    expect(await who()).toBe(MODELS.claude);
    await set("ai.claudeCode.enabled", false);
    expect(await who()).toBe(MODELS.codex);
  });

  it("skips a plan at its limit and says why when every plan is", async () => {
    await set("ai.claudeCode.enabled", true);
    await set("ai.codex.enabled", true);
    await set("ai.geminiCli.enabled", true);
    await set("ai.plan.provider", "codex");
    await expect(core.ai.complete({ tier: "fast", purpose: "cockpit.name", prompt: "[limit] hi" })).rejects.toThrow(/ChatGPT plan hit its limit/);
    expect(core.ai.status().plans!.codex.state).toBe("limited");
    // Codex is limited: Claude (first in order) serves.
    expect(await who()).toBe(MODELS.claude);
    await expect(core.ai.complete({ tier: "fast", purpose: "cockpit.name", prompt: "[limittext] hi" })).rejects.toThrow(/Claude plan hit its session limit/);
    expect(await who()).toBe(MODELS.gemini);
    await expect(core.ai.complete({ tier: "fast", purpose: "cockpit.name", prompt: "[limit] hi" })).rejects.toThrow(/Gemini plan hit its limit/);
    expect(core.ai.ready("cockpit.name")).toBe(false);
    // The preferred plan's own refusal.
    expect(() => core.ai.complete({ tier: "fast", purpose: "cockpit.name", prompt: "x" })).toThrow(/ChatGPT plan hit its limit/);
  });
});
