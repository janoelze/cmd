// Settings → Appearance's Themes section (pages.tsx) until it lists the themes itself (docs/63, task T3).

import { Button, FormRow } from "@cmd/ui";
import { cmd } from "../lib/bridge.ts";

export function MoreThemesRow() {
  return (
    <FormRow title="More themes" description="Install themes people share, from the Library.">
      <Button icon="palette" onClick={() => cmd.openSettingsPage("appearance")}>
        Get More Themes…
      </Button>
    </FormRow>
  );
}
