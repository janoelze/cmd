// The Timer's view half: the window (view/Timer.tsx) and its menu, Start or Pause, and Reset.
// The core half keeps the state and rings it (main.ts).

import { defineView } from "@cmd/api/view";
import { reactView } from "@cmd/api/react";
import { TimerView } from "./view/Timer.tsx";

export default defineView({
  activate(cmd) {
    const act = (id: string, action: string) => void cmd.windows.setState(id, { action });
    cmd.subscriptions.push(
      cmd.windows.registerView("timer", {
        mount: reactView(TimerView),
        describe: () => ({ kind: null }),
        menu: (w) => [
          { label: w.state.endsAt ? "Pause" : "Start", run: () => act(w.id, w.state.endsAt ? "pause" : "start") },
          { label: "Reset", run: () => act(w.id, "reset") },
        ],
      }),
    );
  },
});
