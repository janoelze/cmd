// {{title}}'s core half: runs in cmd's background process, starts with cmd.
// The API: `cmd` below (types from @cmd/api; cmd provides it at run time).
import { definePlugin } from "@cmd/api";

export default definePlugin({
  activate(cmd) {
    let count = 0;
    cmd.subscriptions.push(
      // The window from package.json's contributes.windows: what a new one starts with.
      cmd.windows.registerType("panel", { create: () => ({ state: {}, title: "{{title}}" }) }),
      // Say Hello, from the command palette and the Plugins menu.
      cmd.commands.register("hello", async () => {
        count++;
        const greeting = await cmd.settings.get<string>("greeting");
        await cmd.notifications.notify({ title: "{{title}}", body: `${greeting} (${count})` });
        cmd.rpc.emit("count", count);
      }),
      // What the view half asks for (cmd.rpc.call in view.tsx, or `cmd plugin call {{id}} count`).
      cmd.rpc.handle("count", () => count),
    );
    cmd.log.info("{{title}} is on");
  },
});
