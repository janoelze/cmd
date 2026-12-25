// A terminal's place in its scrollback through a resize: at the bottom it stays there and goes
// on following its output; scrolled up, the line at its top stays the one being read.
//
// xterm loses both. Out of view its renderer is paused and takes a new size when idle, so until
// then the scrollbar measures with the old height: fewer rows, and the bottom lies past what it
// lets one scroll to. It then moves the terminal up to there at its next line of output and takes
// that for the person scrolling (isUserScrolling), so it no longer follows. A strip's windows
// beside the visible ones, shown in a grid, stopped like that. And a new width wraps the lines
// above the view anew, which moves other text into it. No public API reaches either, hence Internals.

import type { Terminal } from "@xterm/xterm";

/** What this needs inside xterm 6.0 (the e2e scenario "terminal-follows" fails when it moves). */
interface Internals {
  _bufferService: { scrollLines(by: number, quiet: boolean): void };
  /** From open() on. */
  _renderService?: { _pausedResizeTask: { flush(): void } };
  _viewport?: { _latestYDisp: number | undefined; _sync(): void };
}

/** Run `resize`, which may resize the terminal, and keep its place. */
export function keepPlace(term: Terminal, resize: () => void): void {
  const { cols, rows } = term;
  const place = reading(term);
  try {
    resize();
    if (term.cols === cols && term.rows === rows) return;
    const core = (term as unknown as { _core: Internals })._core;
    core._renderService?._pausedResizeTask.flush();
    const b = term.buffer.active;
    const top = Math.min(place ? place.line() : b.baseY, b.baseY);
    core._bufferService.scrollLines(top - b.viewportY, true);
    // The scrollbar follows the buffer, not the last place it was scrolled to itself.
    if (core._viewport) (core._viewport._latestYDisp = undefined), core._viewport._sync();
  } finally {
    place?.end();
  }
}

/** The line at the top of a terminal that is scrolled up; null at the bottom. */
function reading(term: Terminal): { line(): number; end(): void } | null {
  const b = term.buffer.active;
  if (b.viewportY >= b.baseY) return null;
  // Marked where it starts: the rows it wraps onto come and go with the width.
  let start = b.viewportY;
  while (start > 0 && b.getLine(start)?.isWrapped) start--;
  const cells = (b.viewportY - start) * term.cols;
  const mark = term.registerMarker(start - b.baseY - b.cursorY);
  return { line: () => (mark.isDisposed ? 0 : mark.line + Math.floor(cells / term.cols)), end: () => mark.dispose() };
}
