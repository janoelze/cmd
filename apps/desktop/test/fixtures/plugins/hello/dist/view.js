// src/view.tsx
import { defineView } from "@cmd/api/view";
import { reactView, useRpc, useRpcEvent, useSetting, useWindow, useWorkspace } from "@cmd/api/react";
import { Button, Stack, Text, View } from "@cmd/api/ui";
import { jsx, jsxs } from "react/jsx-runtime";
function Panel() {
  const win = useWindow();
  const greeting = useSetting("greeting");
  const workspace = useWorkspace();
  const count = typeof win.state.count === "number" ? win.state.count : 0;
  const stats = useRpc("stats");
  useRpcEvent("stats", () => stats.reload());
  return /* @__PURE__ */ jsx(View, { inset: true, children: /* @__PURE__ */ jsxs(Stack, { gap: 2, children: [
    /* @__PURE__ */ jsxs(Text, { size: "lg", strong: true, children: [
      greeting,
      ", ",
      workspace.name || "you"
    ] }),
    /* @__PURE__ */ jsxs(Text, { tone: "dim", children: [
      "Clicked ",
      count,
      " times"
    ] }),
    /* @__PURE__ */ jsx(Text, { tone: "dim", children: /* @__PURE__ */ jsx("span", { "data-hello-core": true, children: stats.data ? `Core: ${stats.data.opened} opened, ${stats.data.stamps} stamped` : "Core: \u2026" }) }),
    /* @__PURE__ */ jsx(Button, { variant: "primary", onClick: () => void win.setState({ count: count + 1 }), children: "Click" })
  ] }) });
}
function hello(container, win) {
  const cmd = win.context;
  const p = document.createElement("p");
  p.className = "hello-text";
  const draw = () => p.textContent = `${cmd.settings.get("greeting")} from ${win.title} (${win.focused ? "selected" : "not selected"})`;
  draw();
  container.append(p);
  const a = win.onDidChange(draw);
  const b = cmd.settings.onDidChange("greeting", draw);
  win.setStatus({ label: "Plain DOM" });
  return () => (a.dispose(), b.dispose(), p.remove());
}
var view_default = defineView({
  activate(cmd) {
    cmd.subscriptions.push(
      cmd.windows.registerView("hello", {
        mount: hello,
        menu: () => [{ label: "Say Hello", run: () => cmd.ui.toast(`${cmd.settings.get("greeting")}!`) }]
      }),
      cmd.windows.registerView("panel", { mount: reactView(Panel), describe: () => ({ kind: null }) }),
      cmd.commands.register("greet", { run: (c) => cmd.ui.toast(`${cmd.settings.get("greeting")} from ${c.workspace?.name ?? "cmd"}`) })
    );
  }
});
export {
  view_default as default
};
