// Now Playing's view half: the window (view/NowPlaying.tsx, styled by view.css); the core half
// reads what is playing (main.ts).

import { defineView } from "@cmd/api/view";
import { reactView } from "@cmd/api/react";
import { NowPlayingView } from "./view/NowPlaying.tsx";

export default defineView({
  activate(cmd) {
    cmd.subscriptions.push(cmd.windows.registerView("nowplaying", { mount: reactView(NowPlayingView), describe: () => ({ kind: null }) }));
  },
});
