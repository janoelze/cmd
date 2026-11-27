// The palette (⌘K) and the pickers built on it, with their footers' key hints: arrows drawn as icons, keys and words centred on one line.
// The command palette's tabs search with a stand-in for searchAll: files, past sessions and history arrive one after another, as the core's do.
import { Keys, Palette, type PaletteItem } from "./Palette.tsx";
import { PALETTE_TABS } from "./palette.ts";

const noop = () => {};
const items: PaletteItem[] = [
  { id: "next", label: "Next Session", group: "Commands", hint: "⌥⌘→", run: noop },
  { id: "find", label: "Find Next", group: "Commands", hint: "⌘G", run: noop },
  { id: "prompt", label: "Jump to Next Prompt", group: "Commands", run: noop },
  { id: "text", label: "New Text Editor", group: "Commands", hint: "⇧⌘E", run: noop },
  { id: "pal", label: "Show Command Palette Tips", group: "Commands", run: noop },
  { id: "a-test", label: "test", group: "Actions", icon: "play", meta: "pnpm vitest run", run: noop },
  { id: "s-1", label: "claude — cmd-palette-tabs", group: "Windows", run: noop },
];

const found: PaletteItem[] = [
  { id: "f-1", group: "Files", icon: "file", label: "Palette.tsx", meta: "apps/desktop/src/renderer/src/shell", run: noop },
  { id: "f-2", group: "Files", icon: "file", label: "palette.ts", meta: "apps/desktop/src/renderer/src/shell", run: noop },
  { id: "f-3", group: "Files", icon: "file", label: "Palette.story.tsx", meta: "apps/desktop/src/renderer/src/shell", run: noop },
  { id: "l-1", group: "Files", icon: "text-align-left", label: "App.tsx:190", snippet: "<\x01Palette\x02", meta: "apps/desktop/src/renderer/src/shell", run: noop },
  { id: "l-2", group: "Files", icon: "text-align-left", label: "palette.ts:22", snippet: "export function commandItems(c: CommandContext, bindings: Keybindings): \x01Palette\x02Item[] {", meta: "apps/desktop/src/renderer/src/shell", run: noop },
  { id: "l-3", group: "Files", icon: "text-align-left", label: "33-search.md:12", snippet: "The \x01palette\x02's search lists files, sessions and history…", meta: "docs", run: noop },
  { id: "h-1", group: "Past sessions", icon: "clock-counter-clockwise", label: "Make the palette's search tabbed", meta: "claude · ~/src/cmd · palette-tabs · 2h", snippet: "…I'd prefer to type and then have compact tabs to switch between Files, Sessions… the \x01palette\x02 search feels messy…", run: noop },
  { id: "h-2", group: "Past sessions", icon: "clock-counter-clockwise", label: "Palette fades out instead of snapping", meta: "claude · ~/src/cmd · 3d", snippet: "…usePresence keeps the \x01palette\x02 mounted while it fades, so the last query stays…", run: noop },
  { id: "h-3", group: "Past sessions", icon: "clock-counter-clockwise", label: "Theme tokens for the command palette", meta: "codex · ~/src/cmd · 2w", snippet: "…the \x01palette\x02-key cap reads --control-bg and --control-edge…", run: noop },
  { id: "c-1", group: "Terminal", icon: "terminal-window", label: "pnpm vitest run apps/desktop/test/palette-actions.test.ts", meta: "~/src/cmd · 4×  · 1d", run: noop },
  { id: "p-1", group: "Pages", icon: "globe", label: "Command palette — UX patterns", meta: "uxpatterns.dev · 5d", run: noop },
  { id: "o-1", group: "Opened files", icon: "file", label: "palette-notes.md", meta: "~/notes · 1w", run: noop },
];

/** A stand-in for searchAll: files at once, sessions and history a little later. */
const search = async (text: string, show: (items: PaletteItem[]) => void) => {
  const q = text.toLowerCase();
  const hits = found.filter((it) => `${it.label} ${it.snippet ?? ""} ${it.meta ?? ""}`.toLowerCase().includes(q));
  const files = hits.filter((it) => it.group === "Files");
  show(files);
  await new Promise((r) => setTimeout(r, 300));
  return hits;
};
const status = { sessions: 3836, files: 412, indexing: false, done: 0, total: 0 };
const tabbed = { items, onClose: noop, search, tabs: PALETTE_TABS, searchStatus: status } as const;

/** The command palette, nothing typed: commands first, the recent ones on top. */
export const Commands = () => <Palette {...tabbed} />;
/** "palette" typed: Commands has matches; Files, Sessions and History count theirs. ⇥ moves between them. */
export const Typed = () => <Palette {...tabbed} initialQuery="palette" />;
/** Nothing among the commands: the first tab with results is shown (Files). */
export const NoCommands = () => <Palette {...tabbed} initialQuery="search" />;
/** Files: names, then lines, the matched text of every line starting at one x. */
export const Files = () => <Palette {...tabbed} initialQuery="palette" initialTab="files" />;
/** Past sessions: the passage that matched under each. */
export const Sessions = () => <Palette {...tabbed} initialQuery="palette" initialTab="sessions" />;
/** History: commands run, pages and files opened. */
export const History = () => <Palette {...tabbed} initialQuery="palette" initialTab="history" />;
/** ⇧⌘F, nothing typed yet: what the tab searches. */
export const SessionsEmpty = () => <Palette {...tabbed} initialTab="sessions" />;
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
