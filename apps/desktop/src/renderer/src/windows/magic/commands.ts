// A Magic window's commands (View menu): change it, stop a build; through its window
// actions (MagicView).

import { registerCommands } from "../../shell/commands/registry.ts";

registerCommands({
  "view.magicChange": { when: (c) => !!c.actions?.change, run: (c) => c.actions?.change?.() },
  "view.magicStop": { when: (c) => !!c.actions?.stop, run: (c) => c.actions?.stop?.() },
});
