// {{title}}'s view half: draws its widget in the app with React and cmd's own controls.
// React and @cmd/api/* come from cmd at run time (build.mjs leaves them out of the bundle).
import { defineView } from "@cmd/api/view";
import { reactView, useRpc, useRpcEvent, useSetting } from "@cmd/api/react";
import { Button, Stack, Stat, Text, View } from "@cmd/api/ui";
import { useState } from "react";

function Panel() {
  const greeting = useSetting<string>("greeting");
  const first = useRpc<number>("count");
  const [count, setCount] = useState<number | null>(null);
  useRpcEvent("count", (n) => setCount(n as number));
  return (
    <View inset>
      <Stack gap={3}>
        <Stat label="Said hello" value={String(count ?? first.data ?? 0)} />
        <Text tone="dim">Run Say Hello from the command palette: it says “{greeting}”.</Text>
        <Button onClick={first.reload}>Refresh</Button>
      </Stack>
    </View>
  );
}

export default defineView({
  activate(cmd) {
    cmd.subscriptions.push(cmd.windows.registerView("panel", { mount: reactView(Panel) }));
  },
});
