// @vitest-environment happy-dom
// A terminal that changes size (windows/terminal): it keeps its place in the scrollback, following
// its output or read further up, and a fit that couldn't happen doesn't end those after it.
// Real xterm; happy-dom has no layout, so cells are 10x20 and a test says what is in view.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Terminal } from "@xterm/xterm";
import { DEFAULT_SETTINGS } from "@cmd/protocol";
import "@cmd/ui/themes/builtin";

vi.stubGlobal("__APP_VERSION__", "0.0.0");
vi.mock("../src/renderer/src/lib/bridge.ts", () => import("./silent-bridge.ts"));

/** Tells xterm whether it is in view, as the browser would. */
let inView: (on: boolean) => void = () => {};
vi.stubGlobal("IntersectionObserver", class {
  constructor(fn: (e: { isIntersecting: boolean }[]) => void) {
    inView = (on) => fn([{ isIntersecting: on }]);
  }
  observe() {}
  disconnect() {}
});
vi.stubGlobal("OffscreenCanvas", class {
  getContext = () => ({ measureText: () => ({ width: 10, fontBoundingBoxAscent: 15, fontBoundingBoxDescent: 5 }) });
});

const { allThemes, applyTheme } = await import("@cmd/ui/themes");
const { keepPlace } = await import("../src/renderer/src/windows/terminal/scroll.ts");
const { terminals } = await import("../src/renderer/src/windows/terminal/terminals.ts");

describe("a resize keeps a terminal's place", () => {
  let term: Terminal;
  const write = (text: string) => new Promise<void>((r) => term.write(text, r));
  const lines = (from: number, to: number, width = 0) => Array.from({ length: to - from }, (_, i) => `${`line-${from + i} `.padEnd(width, "x")}\r\n`).join("");
  const at = () => [term.buffer.active.viewportY, term.buffer.active.baseY];
  const top = () => term.buffer.active.getLine(term.buffer.active.viewportY)!.translateToString(true);
  const resize = (cols: number, rows: number) => keepPlace(term, () => term.resize(cols, rows));

  beforeEach(async () => {
    term = new Terminal({ cols: 80, rows: 40, allowProposedApi: true });
    const el = document.body.appendChild(document.createElement("div"));
    term.open(el);
    inView(true);
  });
  afterEach(() => term.dispose());

  it("following its output out of view, where xterm alone stops", async () => {
    await write(lines(0, 60));
    inView(false);
    term.resize(40, 10);
    await write(lines(60, 62));
    expect(at()[0]).toBeLessThan(at()[1]!); // xterm's own: when this fails, scroll.ts may not be needed any more

    term.reset();
    inView(true);
    term.resize(80, 40);
    await write(lines(0, 60));
    inView(false);
    resize(40, 10);
    await write(lines(60, 90));
    expect(at()[0]).toBe(at()[1]);
    resize(80, 40);
    await write(lines(90, 99));
    expect(at()[0]).toBe(at()[1]);
  });

  it.each([true, false])("scrolled up, at the line being read (in view: %s)", async (seen) => {
    await write(lines(0, 200, 70));
    term.scrollToLine(100);
    expect(top()).toMatch(/^line-100 /);
    inView(seen);
    for (const [cols, rows] of [[30, 10], [50, 25], [80, 40], [80, 12], [80, 40]] as const) {
      resize(cols, rows);
      expect(top()).toMatch(/^line-100 /);
      await write(lines(0, 5));
      expect(top()).toMatch(/^line-100 /);
    }
    term.scrollToBottom();
    await write(lines(0, 5));
    expect(at()[0]).toBe(at()[1]);
  });
});

describe("fitting", () => {
  afterEach(() => vi.useRealTimers());

  it("goes on after a fit that came while the terminal was out of the page", () => {
    vi.useFakeTimers();
    applyTheme(allThemes()[0]!);
    // Without WebGL: a terminal waiting for its context is fitted once more when it has it.
    terminals.configure({ ...DEFAULT_SETTINGS, "terminal.webglPool": 0 });
    const box = document.body.appendChild(document.createElement("div"));
    terminals.attach("p", box);
    const h = terminals.get("p");
    for (const side of ["clientWidth", "clientHeight"]) Object.defineProperty(h.el, side, { value: 400 });
    h.el.getBoundingClientRect = () => new DOMRect(0, 0, 400, 400);
    let size = { cols: 100, rows: 30 };
    h.fit.proposeDimensions = () => size;
    const report = (cols: number, rows: number) => ((size = { cols, rows }), terminals.resized("p"));
    const shown = () => [h.term.cols, h.term.rows];

    vi.advanceTimersByTime(1000);
    report(100, 30);
    expect(shown()).toEqual([100, 30]);
    report(60, 20); // too soon for a new width: it follows
    expect(shown()).toEqual([100, 20]);
    terminals.detach("p", box); // another workspace, before it did
    vi.advanceTimersByTime(1000);
    expect(shown()).toEqual([100, 20]);
    terminals.attach("p", box);
    report(21, 6);
    vi.advanceTimersByTime(1000);
    expect(shown()).toEqual([21, 6]);
  });
});
