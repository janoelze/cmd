// The palette (⌘K) and the pickers built on it, with their footers' key hints: arrows drawn as icons, keys and words centred on one line.
import { Keys, Palette, type PaletteItem } from "./Palette.tsx";

const noop = () => {};
const items: PaletteItem[] = [
  { id: "next", label: "Next Session", group: "Commands", hint: "⌥⌘→", run: noop },
  { id: "find", label: "Find Next", group: "Commands", hint: "⌘G", run: noop },
  { id: "prompt", label: "Jump to Next Prompt", group: "Commands", run: noop },
  { id: "text", label: "New Text Editor", group: "Commands", hint: "⇧⌘E", run: noop },
];

/** The command palette: move, run, and the prefixes that switch what it lists. */
export const Commands = () => <Palette items={items} onClose={noop} />;
/** A picker with its own footer (the workspace switcher): ↵ and ⌘↵. */
export const PickerFooter = () => (
  <Palette
    items={items}
    onClose={noop}
    footer={
      <>
        <span><Keys k="↵" /> show</span>
        <span><Keys k="⌘↵" /> in a new window</span>
        <span>type a path to open a folder</span>
      </>
    }
  />
);
