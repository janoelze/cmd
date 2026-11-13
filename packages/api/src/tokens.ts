// @cmd/api/tokens: the CSS custom properties a plugin's own stylesheet may rely on.
// They follow the theme (dark, light, the person's own) and the app's sizes, so a plugin
// that draws with them looks like the rest of cmd. A named, documented subset of cmd's
// tokens (packages/ui/tokens): within API major 1 none is removed or changes meaning.
// packages/api/test/tokens.test.ts checks each is a real token.

/**
 * Every stable token, by its CSS name, with when to use it.
 * @since 1.0.0
 */
export const TOKENS = {
  // surfaces
  "--bg": "The window's background.",
  "--bg-sidebar": "A sidebar's or secondary pane's background.",
  "--bg-elevated": "Something raised above the window: a card, a popover.",
  "--well": "A recessed area: a field's or an empty media frame's background.",
  "--bg-hover": "A row or control under the pointer.",
  "--bg-selected": "The selected row.",
  "--code-bg": "Behind code and output.",
  "--popover-bg": "A popover's or menu's background.",
  // text
  "--text": "Body text.",
  "--text-dim": "Secondary text: details, labels, places.",
  "--text-faint": "Text that should recede: hints, placeholders, disabled.",
  "--icon": "Icons beside text.",
  "--link": "Links.",
  "--on-accent": "Text and icons on an accent fill.",
  // lines
  "--separator": "Lines between rows and sections.",
  "--pane-edge": "The edge between panes of a window.",
  "--focus-outline": "The outline of the focused control.",
  // accent and tones
  "--accent": "The theme's accent: the primary action, the selection, what is on.",
  "--success": "Something worked.",
  "--warning": "Something needs care.",
  "--danger": "Something failed or destroys.",
  "--info": "A neutral note.",
  // agent states (status dots and lights)
  "--state-needs": "Waits for you.",
  "--state-working": "Working.",
  "--state-done": "Done.",
  "--state-idle": "Idle.",
  // charts, in order
  "--chart-1": "A chart's first series.",
  "--chart-2": "A chart's second series.",
  "--chart-3": "A chart's third series.",
  "--chart-4": "A chart's fourth series.",
  "--chart-5": "A chart's fifth series.",
  "--chart-6": "A chart's sixth series.",
  "--chart-seq-0": "The empty part of a bar or meter (a TimeBar's track, a heatmap's empty cell); a box in its place.",
  // type
  "--font-ui": "The interface font.",
  "--font-mono": "The code font (the person's choice).",
  "--text-2xs": "The smallest text: counts in badges.",
  "--text-xs": "Small print: footers, captions.",
  "--text-sm": "Rows' details, toolbars.",
  "--text-md": "Controls and rows.",
  "--text-base": "Body text.",
  "--text-lg": "Headings in a window.",
  "--text-xl": "A view's title.",
  "--text-display": "A big number at a glance.",
  // spacing, multiples of 4px
  "--space-0-5": "2px.",
  "--space-1": "4px.",
  "--space-1-5": "6px.",
  "--space-2": "8px.",
  "--space-3": "12px.",
  "--space-4": "16px.",
  "--space-5": "20px.",
  "--space-6": "24px.",
  "--space-8": "32px.",
  "--space-10": "40px.",
  "--space-12": "48px.",
  "--inset": "The window's inset: the gap from its edges to its content.",
  // sizes
  "--control-h": "A control's height (a button, a field).",
  "--control-h-sm": "A small control's height.",
  "--row-h": "A list row's height.",
  // corners
  "--radius": "Controls and rows.",
  "--radius-xs": "The smallest corner: a badge, a mark.",
  "--radius-sm": "A small corner: a chip, a thumbnail.",
  "--radius-md": "A card.",
  "--radius-lg": "A panel or a popover.",
  "--radius-xl": "A sheet.",
  "--radius-pill": "Fully round ends.",
  // motion
  "--ease": "The easing of things that move.",
  "--dur-fast": "A quick change: hover, press.",
  "--dur": "A change of state: show, hide.",
} as const;

/** The name of a stable token ("--accent"). @since 1.0.0 */
export type Token = keyof typeof TOKENS;

/**
 * `var(--name)` for a stable token, for inline styles: `{ color: token("--text-dim") }`.
 * @since 1.0.0
 */
export function token(name: Token): string {
  return `var(${name})`;
}
