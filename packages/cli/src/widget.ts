// `cmd widget …`: the old name of `cmd window …` (docs/63), kept as a hidden alias so scripts
// keep working: same arguments, same output. Not in `cmd --help`.

export { windowCommand as widgetCommand } from "./window.ts";
