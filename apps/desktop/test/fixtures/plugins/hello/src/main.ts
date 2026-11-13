// The core half of the test plugin "test.hello": counts the windows opened while it runs (an app
// event) and the stamps its command "stamp" made (kept in its storage), answers "stats" for its
// views and the CLI (rpc.handle), and tells its views when either changes (rpc.emit).
import { definePlugin } from "@cmd/api";

export default definePlugin({
  activate(cmd) {
    let opened = 0;
    const stats = async () => ({ opened, stamps: (await cmd.storage.get<number>("stamps")) ?? 0, greeting: await cmd.settings.get<string>("greeting") });
    const tell = async () => cmd.rpc.emit("stats", await stats());
    cmd.subscriptions.push(
      cmd.events.on("window.opened", () => {
        opened++;
        void tell();
      }),
      cmd.commands.register("stamp", async () => {
        const n = ((await cmd.storage.get<number>("stamps")) ?? 0) + 1;
        await cmd.storage.set("stamps", n);
        await tell();
        return n;
      }),
      cmd.rpc.handle("stats", stats),
    );
    cmd.log.info("hello's core half is on");
  },
});
