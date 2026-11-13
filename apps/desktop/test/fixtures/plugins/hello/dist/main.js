// src/main.ts
import { definePlugin } from "@cmd/api";
var main_default = definePlugin({
  activate(cmd) {
    let opened = 0;
    const stats = async () => ({ opened, stamps: await cmd.storage.get("stamps") ?? 0, greeting: await cmd.settings.get("greeting") });
    const tell = async () => cmd.rpc.emit("stats", await stats());
    cmd.subscriptions.push(
      cmd.events.on("window.opened", () => {
        opened++;
        void tell();
      }),
      cmd.commands.register("stamp", async () => {
        const n = (await cmd.storage.get("stamps") ?? 0) + 1;
        await cmd.storage.set("stamps", n);
        await tell();
        return n;
      }),
      cmd.rpc.handle("stats", stats)
    );
    cmd.log.info("hello's core half is on");
  }
});
export {
  main_default as default
};
