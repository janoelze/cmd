// Settings → Appearance, right under the theme popups: where more themes come from, the Library's
// Themes area in the front app window (docs/62-themes.md).

import { Button, FormRow } from "@cmd/ui";
import { cmd } from "../lib/bridge.ts";

export function MoreThemesRow() {
  return (
    <FormRow title="More themes" description="Install themes people share, from the Library.">
      <Button icon="palette" onClick={() => cmd.openLibrary("themes")}>
        Get More Themes…
      </Button>
    </FormRow>
  );
}
