// The view half of the test plugin "test.hello": a window drawn in plain DOM ("hello"), one drawn
// with React and cmd's kit ("panel", which shows what its core half counts: src/main.ts), and
// the command "greet".
import { defineView, type WindowHandle } from "@cmd/api/view";
import { reactView, useRpc, useRpcEvent, useSetting, useWindow, useWorkspace } from "@cmd/api/react";
import { Button, Stack, Text, View } from "@cmd/api/ui";

function Panel() {
  const win = useWindow();
  const greeting = useSetting<string>("greeting");
  const workspace = useWorkspace();
  const count = typeof win.state.count === "number" ? win.state.count : 0;
  const stats = useRpc<{ opened: number; stamps: number }>("stats");
  useRpcEvent("stats", () => stats.reload());
  return (
    <View inset>
      <Stack gap={2}>
        <Text size="lg" strong>
          {greeting}, {workspace.name || "you"}
        </Text>
        <Text tone="dim">Clicked {count} times</Text>
        <Text tone="dim">
          <span data-hello-core>{stats.data ? `Core: ${stats.data.opened} opened, ${stats.data.stamps} stamped` : "Core: …"}</span>
        </Text>
        <Button variant="primary" onClick={() => void win.setState({ count: count + 1 })}>
          Click
        </Button>
      </Stack>
    </View>
  );
}

function hello(container: HTMLElement, win: WindowHandle) {
  const cmd = win.context;
  const p = document.createElement("p");
  p.className = "hello-text";
  const draw = () => (p.textContent = `${cmd.settings.get<string>("greeting")} from ${win.title} (${win.focused ? "selected" : "not selected"})`);
  draw();
  container.append(p);
  const a = win.onDidChange(draw);
  const b = cmd.settings.onDidChange("greeting", draw);
  win.setStatus({ label: "Plain DOM" });
  return () => (a.dispose(), b.dispose(), p.remove());
}

export default defineView({
  activate(cmd) {
    cmd.subscriptions.push(
      cmd.windows.registerView("hello", {
        mount: hello,
        menu: () => [{ label: "Say Hello", run: () => cmd.ui.toast(`${cmd.settings.get<string>("greeting")}!`) }],
      }),
      cmd.windows.registerView("panel", { mount: reactView(Panel), describe: () => ({ kind: null }) }),
      cmd.commands.register("greet", { run: (c) => cmd.ui.toast(`${cmd.settings.get<string>("greeting")} from ${c.workspace?.name ?? "cmd"}`) }),
    );
  },
});
