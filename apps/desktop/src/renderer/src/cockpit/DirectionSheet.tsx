// The Direction sheet (docs/64, "Direction"): what the person told the Cockpit about where the
// work should go, as it keeps it, in their words. Each entry can be reworded (Return keeps it),
// ended (it stays, so decisions that cite it still read) or deleted; a line at the top adds one.
// Drawn from props; CockpitPage saves through cockpit.setDirection.

import { useState } from "react";
import type { DirectionEntry } from "@cmd/protocol";
import { Button, Dialog, IconButton, List, ListGroup, ListRow, ListRowActions, ListRowContent, ListRowIcon, Stack, Text, TextField } from "@cmd/ui";

export interface DirectionSheetProps {
  open: boolean;
  /** null while it loads. */
  entries: DirectionEntry[] | null;
  onClose: () => void;
  onAdd: (text: string) => void;
  onEdit: (id: string, text: string) => void;
  onEnd: (id: string) => void;
  onDelete: (id: string) => void;
}

/** "Tactical · cmd-tours · until done". */
function detail(e: DirectionEntry): string {
  const until = e.until === "done" ? "until done" : e.until === "agent-exits" ? "until the agent exits" : typeof e.until === "number" ? `until ${new Date(e.until).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}` : null;
  return [e.kind === "strategic" ? "Strategic" : "Tactical", e.about ?? "everything", until].filter(Boolean).join(" · ");
}

export function DirectionSheet(p: DirectionSheetProps) {
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const add = () => {
    if (!draft.trim()) return;
    p.onAdd(draft.trim());
    setDraft("");
  };
  return (
    <Dialog open={p.open} onClose={p.onClose} title="Direction" width={520} actions={<Button onClick={p.onClose}>Done</Button>}>
      <Stack gap={3}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <TextField fill value={draft} onChange={setDraft} placeholder="Where should the work go?" aria-label="New direction" />
        </form>
        {p.entries && p.entries.length === 0 && <Text tone="dim">Nothing yet. Tell the Cockpit what matters, or add it here.</Text>}
        {p.entries && p.entries.length > 0 && (
          <List>
            <ListGroup>
              {p.entries.map((e) =>
                editing === e.id ? (
                  <form
                    key={e.id}
                    onSubmit={(ev) => {
                      ev.preventDefault();
                      setEditing(null);
                    }}
                  >
                    <TextField fill autoFocus value={e.text} onCommit={(text) => (setEditing(null), text.trim() && text !== e.text && p.onEdit(e.id, text.trim()))} aria-label="Direction" />
                  </form>
                ) : (
                  <ListRow key={e.id} flipKey={e.id} dim={!!e.endedAt} onDoubleClick={() => setEditing(e.id)}>
                    <ListRowIcon icon={e.endedAt ? "check-circle" : "compass"} />
                    <ListRowContent title={e.text} detail={e.endedAt ? `${detail(e)} · ended` : detail(e)} />
                    <ListRowActions>
                      <IconButton size="sm" icon="pencil-simple" label="Edit" onClick={() => setEditing(e.id)} />
                      {!e.endedAt && <IconButton size="sm" icon="stop-circle" label="End" onClick={() => p.onEnd(e.id)} />}
                      <IconButton size="sm" icon="trash" label="Delete" onClick={() => p.onDelete(e.id)} />
                    </ListRowActions>
                  </ListRow>
                ),
              )}
            </ListGroup>
          </List>
        )}
      </Stack>
    </Dialog>
  );
}
