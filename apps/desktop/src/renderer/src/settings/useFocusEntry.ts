// An entry on a Settings page brought into view: a cmd://plugin/<id> or cmd://theme/<id> link, or
// openSettingsPage(page, focus), names a plugin or theme, and its row is scrolled to the middle,
// outlined for a moment, and its first button focused (one press from Install; never pressed for
// you). Rows mark themselves with entryProps(id). The row may not exist yet (the community index
// is still loading), so the hook waits for it a while, then gives up quietly.

import { useEffect } from "react";

/** One request to show an entry; `n` grows with every request, so asking for the same entry again shows it again. */
export interface FocusAsk {
  id: string;
  n: number;
}

let asks = 0;
/** A new request for an entry (SettingsWindow, from a link or openSettingsPage). */
export const focusAsk = (id: string): FocusAsk => ({ id, n: ++asks });

/** What a row spreads onto its element so useFocusEntry finds it: `<div {...entryProps(p.id)}>`. */
export const entryProps = (id: string) => ({ "data-entry": id });

/** How long to wait for the row to appear (a slow community index). */
const WAIT_MS = 10_000;
const FLASH_MS = 1600;
/** Requests already shown: a page that mounts again (the person went back to it) doesn't scroll again. */
let shown = 0;

/** Bring the asked entry into view once it renders; call from the page that lists it. */
export function useFocusEntry(ask: FocusAsk | null | undefined): void {
  useEffect(() => {
    if (!ask || ask.n <= shown) return;
    const find = () => document.querySelector<HTMLElement>(`[data-entry="${CSS.escape(ask.id)}"]`);
    const show = (el: HTMLElement) => {
      shown = ask.n;
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
      el.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus({ preventScroll: true });
      // An outline in the accent that fades: no stylesheet, so any page's rows can be found.
      el.animate([{ boxShadow: "inset 0 0 0 2px var(--accent)" }, { boxShadow: "inset 0 0 0 2px var(--accent)", offset: 0.6 }, { boxShadow: "inset 0 0 0 2px transparent" }], { duration: FLASH_MS, easing: "ease-out" });
    };
    const now = find();
    if (now) return void show(now);
    const watch = new MutationObserver(() => {
      const el = find();
      if (!el) return;
      stop();
      show(el);
    });
    const timer = setTimeout(() => stop(), WAIT_MS);
    const stop = () => (watch.disconnect(), clearTimeout(timer));
    watch.observe(document.body, { childList: true, subtree: true });
    return stop;
  }, [ask]);
}
