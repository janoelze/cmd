// The plugin API's core half (plugins/api.ts): every member of PluginContext, through a
// plugin that hands its context to the test, against an in-memory core. If a member is
// added to @cmd/api, add it here (the last test checks every namespace is listed).
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Change, PluginContext, Window } from "@cmd/api";
import { pluginKind, type AppNotification, type Pane } from "@cmd/protocol";
import { toWorkspace } from "../src/plugins/api.ts";
import type { Connection } from "../src/kernel/connection.ts";
import { rig, startPlugins, tempDir, tick, writePlugin, type Rig } from "./plugin-fixtures.ts";

const ID = "test.all";
const KIND = pluginKind(ID, "note");
const g = globalThis as unknown as { pluginCtx?: Record<string, PluginContext> };

let r: Rig;
let cmd: PluginContext;
let dir: string;

beforeAll(async () => {
  r = rig();
  dir = writePlugin(r.home, ID, {
    cmd: {
      main: "main.js",
      view: "view.js",
      contributes: {
        windows: [{ name: "note", title: "Note", icon: "note", opens: { extensions: ["note"] } }],
        commands: [{ name: "hello", title: "Say Hello" }, { name: "later", title: "Not Handled" }],
        settings: [
          { key: "greeting", title: "Greeting", type: "string", default: "hi", description: "What it says." },
          { key: "loud", title: "Loud", type: "boolean", default: false, description: "Shout it." },
        ],
      },
    },
    files: { "view.js": "", "main.js": `export default { activate(cmd) { (globalThis.pluginCtx ??= {})[cmd.plugin.id] = cmd; } };` },
  });
  await startPlugins(r);
  cmd = g.pluginCtx![ID]!;
});
afterAll(() => r.core.close());

describe("PluginContext", () => {
  it("api, plugin, log and subscriptions", () => {
    expect(cmd.api.version).toBe("1.0.0");
    expect(cmd.api.has("agents.start")).toBe(true);
    expect(cmd.api.has("agents.teleport")).toBe(false);
    expect(cmd.plugin).toEqual({ id: ID, version: "1.0.0", path: dir });
    expect(Array.isArray(cmd.subscriptions)).toBe(true);
    for (const level of ["debug", "info", "warn", "error"] as const) expect(() => cmd.log[level]("from the test")).not.toThrow();
  });

  it("commands: handled by name, run by app id from the CLI and from itself", async () => {
    const d = cmd.commands.register("hello", (who) => `hello ${String(who)}`);
    expect(() => cmd.commands.register("hello", () => 1)).toThrow("already has a handler");
    expect(() => cmd.commands.register("undeclared", () => 1)).toThrow(`"undeclared" isn't in contributes.commands of ${ID}'s package.json`);
    expect(await r.core.call("plugins.command", { id: `plugin:${ID}.hello`, args: ["you"] })).toBe("hello you");
    expect(await cmd.commands.execute("hello", "me")).toBe("hello me");
    expect(await cmd.commands.execute(`plugin:${ID}.hello`, "id")).toBe("hello id");
    await expect(cmd.commands.execute("later")).rejects.toThrow("Not Handled isn't ready in Plugin test.all");
    await expect(r.core.call("plugins.command", { id: "plugin:test.all.nope" })).rejects.toThrow('has no command "nope"');
    d.dispose();
    await expect(cmd.commands.execute("hello")).rejects.toThrow("isn't ready");
  });

  it("windows: a registered type makes and updates its state; list, get, open, update, close, onDidChange", async () => {
    const changes: Change<Window>[] = [];
    const listening = cmd.windows.onDidChange((c) => changes.push(c));
    const type = cmd.windows.registerType<{ text: string; edits: number }>("note", {
      create: (input) => {
        if (input.refuse) throw new Error("not that one");
        return { state: { text: String(input.text ?? input.path ?? ""), edits: 0 }, title: `Note: ${String(input.text ?? "")}` };
      },
      update: (s, patch) => ({ state: { ...s, ...(patch as { text?: string }), edits: s.edits + 1 }, title: `Note: ${String(patch.text ?? s.text)}` }),
      fromTarget: (t) => (t.type === "path" ? { text: `from ${t.ext}` } : { text: t.url }),
      remoteState: (s) => ({ edits: s.edits }),
    });
    expect(() => cmd.windows.registerType("note", { create: () => ({ state: {}, title: "" }) })).toThrow("already has a provider");
    expect(() => cmd.windows.registerType("other", { create: () => ({ state: {}, title: "" }) })).toThrow("isn't in contributes.windows");

    const w = await cmd.windows.open({ kind: "note", input: { text: "one" } });
    expect(w).toMatchObject({ kind: KIND, title: "Note: one", state: { text: "one", edits: 0 } });
    await expect(cmd.windows.open({ kind: "note", input: { refuse: true } })).rejects.toThrow("not that one");
    expect(byPlugin()).toBe("active"); // its throw was the caller's answer
    expect(await cmd.windows.update(w.id, { text: "two" })).toMatchObject({ title: "Note: two", state: { text: "two", edits: 1 } });
    // From the app, the same type.
    expect((await r.core.call("window.update", { id: w.id, state: { text: "three" } })).state).toEqual({ text: "three", edits: 2 });
    expect(r.core.windowTypes.get(KIND)!.remoteState!({ text: "x", edits: 7 })).toEqual({ edits: 7 });
    const file = path.join(tempDir("note"), "a.note");
    fs.writeFileSync(file, "");
    expect(await cmd.windows.open({ path: file })).toMatchObject({ kind: KIND, state: { text: "from note" } });
    expect(await cmd.windows.open({ url: "https://example.com/" })).toMatchObject({ kind: "browser" });
    await expect(cmd.windows.open({ path: "/nowhere/at/all.zzz" })).rejects.toThrow("Nothing in cmd opens");
    expect((await cmd.windows.list()).some((x) => x.id === w.id)).toBe(true);
    expect(await cmd.windows.get(w.id)).toMatchObject({ id: w.id, workspace: w.workspace });
    expect(await cmd.windows.get("nope")).toBeUndefined();
    await cmd.windows.close(w.id);
    expect(await cmd.windows.get(w.id)).toBeUndefined();
    await expect(cmd.windows.close(w.id)).rejects.toThrow(`No window ${w.id}`);
    expect(changes.some((c) => c.type === "updated" && c.value.id === w.id)).toBe(true);
    expect(changes.some((c) => c.type === "removed" && c.id === w.id)).toBe(true);

    // Without its provider the type is still there (from the manifest): state is the input.
    type.dispose();
    expect((await cmd.windows.open({ kind: "note", input: { text: "raw" } })).state).toMatchObject({ text: "raw" });
    listening.dispose();
  });

  it("workspaces: list, current and onDidChange", async () => {
    const seen: string[] = [];
    const d = cmd.workspaces.onDidChange((c) => seen.push(c.type === "updated" ? c.value.name : c.id));
    const ws = await cmd.workspaces.list();
    expect(ws.find((w) => w.home)).toMatchObject({ home: true, open: true, branch: null });
    const root = tempDir("ws");
    const { workspace } = r.core.workspaces.open(root);
    r.core.workspaces.update(workspace.id, { active: true });
    expect(await cmd.workspaces.current()).toMatchObject({ id: workspace.id, root, home: false, open: true });
    expect(seen).toContain(workspace.name);
    d.dispose();
  });

  it("terminals and agents: list, open, type, read, start, send, onDidChange", async () => {
    const terms: string[] = [];
    const agents: string[] = [];
    const d1 = cmd.terminals.onDidChange((c) => terms.push(c.type));
    const d2 = cmd.agents.onDidChange((c) => agents.push(c.type));
    const t = await cmd.terminals.open({ command: "echo hi" });
    expect(t).toMatchObject({ foreground: expect.any(String), agent: null, exitCode: null });
    expect((await cmd.terminals.list()).map((x) => x.id)).toContain(t.id);
    await cmd.terminals.type(t.id, "ls\r");
    expect(typeof (await cmd.terminals.read(t.id, { lines: 5 }))).toBe("string");
    const a = await cmd.agents.start({ kind: "claude", prompt: "hello" });
    expect(a).toMatchObject({ kind: "claude", terminal: expect.any(String), parent: null });
    expect((await cmd.agents.list()).map((x) => x.id)).toContain(a.id);
    await cmd.agents.send(a.id, "more", { submit: false });
    expect(terms).toContain("updated");
    expect(agents).toContain("updated");
    d1.dispose();
    d2.dispose();
  });

  it("settings: its own (get, onDidChange) and cmd's, read only", async () => {
    expect(await cmd.settings.get("greeting")).toBe("hi");
    await expect(cmd.settings.get("nope")).rejects.toThrow("isn't in contributes.settings");
    const got: unknown[] = [];
    const d = cmd.settings.onDidChange("greeting", (v) => got.push(v));
    expect(got).toEqual([]); // not at once
    r.core.settings.set("plugins.test.all.loud", true);
    r.core.settings.set("plugins.test.all.greeting", "hello");
    expect(got).toEqual(["hello"]);
    expect(await cmd.settings.get("greeting")).toBe("hello");
    d.dispose();
    r.core.settings.set("plugins.test.all.greeting", "hey");
    expect(got).toEqual(["hello"]);
    expect(await cmd.settings.getApp("theme.appearance")).toBe("dark");
    // Only the settings that are API (AppSettings): no other key of cmd's.
    for (const key of ["plugins.test.all.greeting", "remote.access", "shell.program"]) await expect(cmd.settings.getApp(key as never)).rejects.toThrow(`"${key}" isn't one of cmd's settings plugins read`);
  });

  it("notifications go through cmd's", async () => {
    const heard: AppNotification[] = [];
    const on = (n: AppNotification) => void heard.push(n);
    r.core.notifications.on("notification", on);
    await cmd.notifications.notify({ title: "Break", body: "5 min" });
    const w = await cmd.windows.open({ kind: "note", input: {} });
    await cmd.notifications.notify({ title: "Note", body: "for this window", window: w.id });
    r.core.notifications.off("notification", on);
    expect(heard).toEqual([expect.objectContaining({ title: "Break", body: "5 min" }), expect.objectContaining({ title: "Note", windowId: w.id })]);
  });

  it("storage and secrets: per plugin, kept under the state dir", async () => {
    await cmd.storage.set("count", 3);
    await cmd.storage.set("obj", { a: [1, "two"] });
    expect(await cmd.storage.get("count")).toBe(3);
    expect(await cmd.storage.get("obj")).toEqual({ a: [1, "two"] });
    expect(await cmd.storage.keys()).toEqual(["count", "obj"]);
    await cmd.storage.delete("count");
    expect(await cmd.storage.get("count")).toBeUndefined();
    expect(JSON.parse(fs.readFileSync(path.join(r.state, "storage", `${ID}.json`), "utf8"))).toEqual({ obj: { a: [1, "two"] } });
    await cmd.storage.secrets.set("token", "abc123");
    expect(await cmd.storage.secrets.get("token")).toBe("abc123");
    expect(fs.statSync(path.join(r.state, "secrets.json")).mode & 0o777).toBe(0o600);
    await cmd.storage.secrets.delete("token");
    expect(await cmd.storage.secrets.get("token")).toBeUndefined();
  });

  it("rpc: handle answers plugins.call with its caller (from the connection); emit reaches its views", async () => {
    const d = cmd.rpc.handle("echo", (params, caller) => ({ params, caller }));
    const client = (): Connection => ({ access: "local", send() {}, close() {} });
    const app = client();
    const cli = client();
    await r.core.handlers["core.hello"]({ client: "app" }, { conn: app });
    await r.core.handlers["core.hello"]({}, { conn: cli });
    expect(await r.core.handlers["plugins.call"]({ plugin: ID, method: "echo", params: { n: 1 } }, { conn: cli })).toEqual({ params: { n: 1 }, caller: { from: "cli" } });
    expect(await r.core.handlers["plugins.call"]({ plugin: ID, method: "echo" }, { conn: app })).toEqual({ params: null, caller: { from: "view" } });
    expect(await r.core.call("plugins.call", { plugin: ID, method: "echo" })).toEqual({ params: null, caller: { from: "core" } });
    expect(() => cmd.rpc.handle("echo", () => 1)).toThrow('already handles "echo"');
    cmd.rpc.emit("tick", { n: 2 });
    expect(r.events.at(-1)).toEqual({ type: "plugins.event", plugin: ID, event: "tick", data: { n: 2 } });
    d.dispose();
    await expect(r.core.call("plugins.call", { plugin: ID, method: "echo" })).rejects.toThrow('has no method "echo"');
  });

  it("events: the app's, mapped to the API's shapes", async () => {
    const got: string[] = [];
    const subs = [
      cmd.events.on("window.opened", (e) => got.push(`opened ${e.window.kind}`)),
      cmd.events.on("window.closed", (e) => got.push(`closed ${e.kind}`)),
      cmd.events.on("workspace.changed", (e) => got.push(`workspace ${e.workspace.name}`)),
      cmd.events.on("command.finished", (e) => got.push(`command ${e.command} ${e.exitCode}`)),
      cmd.events.on("agent.started", (e) => got.push(`started ${e.agent.kind}`)),
      cmd.events.on("agent.waiting", (e) => got.push(`waiting ${e.agent.id}`)),
      cmd.events.on("agent.stopped", (e) => got.push(`stopped ${e.agent.id}`)),
    ];
    expect(() => cmd.events.on("nope" as "window.opened", () => {})).toThrow('"nope" isn\'t an app event');
    const w = await cmd.windows.open({ kind: "browser", input: { url: "https://example.com" } });
    await cmd.windows.close(w.id);
    const { workspace } = r.core.workspaces.open(tempDir("ws2"));
    r.core.workspaces.update(workspace.id, { active: true });
    const t = await cmd.terminals.open();
    r.core.data.record({ id: "command:x", at: 1, until: 2, type: "command", source: "osc", paneId: t.id, data: { command: "make", cwd: "/", exitCode: 0 } });
    const a = await cmd.agents.start({ kind: "codex" });
    const agent = r.core.agents.get(a.id)!;
    r.core.agents.emit("updated", { ...agent, state: "needs_input" });
    r.core.agents.emit("updated", { ...agent, state: "exited" });
    expect(got).toEqual(expect.arrayContaining(["opened browser", "closed browser", `workspace ${workspace.name}`, "command make 0", "opened terminal", "started codex", `waiting ${a.id}`, `stopped ${a.id}`]));
    for (const s of subs) s.dispose();
  });

  it("everything it registered goes when it is turned off, and comes back clean", async () => {
    let calls = 0;
    cmd.events.on("window.opened", () => calls++);
    cmd.subscriptions.push(cmd.rpc.handle("still", () => 1));
    await r.core.call("plugins.setEnabled", { id: ID, enabled: false });
    expect(r.core.windowTypes.all().some((t) => t.plugin === ID)).toBe(false);
    expect(r.core.settings.contributed("plugins.test.all.greeting")).toBeUndefined();
    await r.core.call("window.open", { kind: "browser", input: { url: "https://example.com" } });
    expect(calls).toBe(0);
    // A late registration from the old context is undone at once.
    expect(() => cmd.rpc.handle("late", () => 1).dispose()).not.toThrow();
    cmd.rpc.emit("ignored");
    await tick();
    expect(r.events.some((e) => e.type === "plugins.event" && e.event === "ignored")).toBe(false);
    await r.core.call("plugins.setEnabled", { id: ID, enabled: true });
    const fresh = g.pluginCtx![ID]!;
    expect(fresh).not.toBe(cmd);
    await expect(r.core.call("plugins.call", { plugin: ID, method: "still" })).rejects.toThrow("has no method");
    expect(r.core.windowTypes.get(KIND)).toBeDefined();
  });

  it("covers every namespace of PluginContext", () => {
    const tested = ["api", "plugin", "subscriptions", "log", "commands", "windows", "workspaces", "agents", "terminals", "settings", "notifications", "storage", "rpc", "events"];
    expect(Object.keys(g.pluginCtx![ID]!).sort()).toEqual([...tested].sort());
  });
});

function byPlugin(): string {
  return r.core.plugins.info(ID).state;
}

describe("the API's shapes", () => {
  it("a workspace's branch comes from its terminals at its repository's top, as in the view half (workspaceBranch)", () => {
    const w = { id: "w1", name: "blog", root: "/nowhere/blog", home: false, icon: null, order: 0, closedAt: null, createdAt: 0, lastActiveAt: 0, view: {}, git: { project: "/nowhere/blog", top: "/nowhere/blog", linked: false } };
    const pane = (workspaceId: string, top: string, branch: string) => ({ workspaceId, git: { project: top, top, linked: false, branch } }) as Pane;
    expect(toWorkspace(w, [pane("w2", "/nowhere/blog", "other"), pane("w1", "/nowhere/blog/sub", "x"), pane("w1", "/nowhere/blog", "main")]).branch).toBe("main");
    expect(toWorkspace(w, []).branch).toBeNull();
    expect(toWorkspace({ ...w, git: null }, [pane("w1", "/nowhere/blog", "main")]).branch).toBeNull();
  });
});
