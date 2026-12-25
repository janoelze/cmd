// @vitest-environment happy-dom
// Window colours (docs/67): kept per workspace by window id, following a window that moves, and
// offered as a row of swatches in right-click menus.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { contextTemplate } from "../src/main/menu-template.ts";
import { SWATCH_PT, SWATCH_SCALE, swatchBitmap } from "../src/main/swatch.ts";
import { COMMANDS } from "../src/shared/commands.ts";
import { TINTS } from "@cmd/ui/themes";

vi.stubGlobal("__APP_VERSION__", "0.0.0");
vi.mock("../src/renderer/src/lib/bridge.ts", () => ({ cmd: new Proxy({}, { get: () => () => new Promise(() => {}) }) }));

const { getState } = await import("../src/renderer/src/lib/store.ts");
const { setWindowColor, windowColor, withColor } = await import("../src/renderer/src/lib/window-colors.ts");

const colors = (ws: string) => getState().workspaces.get(ws)!.view["window.colors"];
beforeEach(() => {
  const s = getState();
  s.workspaces.clear(), s.panes.clear(), s.windows.clear();
  s.closed.length = 0;
  for (const id of ["w1", "w2"]) s.workspaces.set(id, { id, view: {} } as never);
  s.panes.set("p", { id: "p", workspaceId: "w1" } as never);
  s.windows.set("b", { id: "b", workspaceId: "w1" } as never);
});

describe("window colours", () => {
  it("are set on a window and taken away", () => {
    setWindowColor("p", "red");
    setWindowColor("b", "blue");
    expect(colors("w1")).toEqual({ p: "red", b: "blue" });
    setWindowColor("p", null);
    expect(windowColor(getState(), "p")).toBeNull();
    expect(windowColor(getState(), "b")).toBe("blue");
  });

  it("go along with a window that moves to another workspace", () => {
    setWindowColor("p", "green");
    getState().panes.set("p", { id: "p", workspaceId: "w2" } as never);
    expect(windowColor(getState(), "p")).toBe("green"); // from its first frame there
    setWindowColor("p", windowColor(getState(), "p")); // useColorsFollow
    expect([colors("w1"), colors("w2")]).toEqual([{}, { p: "green" }]);
  });

  it("are kept for a closed window that can be reopened, and dropped once it can't", () => {
    expect(withColor({ shut: "red", gone: "blue" }, "p", "teal", (id) => id === "shut")).toEqual({ shut: "red", p: "teal" });
  });

  it("ignore a name this version doesn't have", () => {
    getState().workspaces.set("w1", { id: "w1", view: { "window.colors": { p: "mauve" } } } as never);
    expect(windowColor(getState(), "p")).toBeNull();
  });

  it("have a command for every tint", () => {
    expect(COMMANDS.filter((c) => c.menu === "Window/color").map((c) => c.id.replace("window.color.", ""))).toEqual(["none", ...TINTS]);
  });
});

describe("swatches in a context menu", () => {
  const item = { id: "0", label: "Window Colour", swatches: [{ id: "0.0", label: "None", color: null, checked: false }, { id: "0.1", label: "Red", color: "#ff0000", checked: true }] };

  it("are a palette where the system has one, else a submenu with a checkmark", () => {
    const chosen: string[] = [];
    const [row] = contextTemplate([item], (id) => chosen.push(id), { row: true });
    expect(row).toMatchObject({ type: "palette", submenu: [{ label: "None" }, { label: "Red" }] });
    (row!.submenu as { click: () => void }[])[1]!.click();
    expect(chosen).toEqual(["0.1"]);
    const [sub] = contextTemplate([item], () => {});
    expect(sub!.type).toBeUndefined();
    expect(sub).toMatchObject({ submenu: [{ checked: false }, { type: "checkbox", checked: true }] });
  });

  it("draw the colour (BGRA), a check cut out of the current one", () => {
    const side = SWATCH_PT * SWATCH_SCALE;
    const at = (b: Buffer, x: number, y: number) => [...b.subarray((y * SWATCH_SCALE * side + x * SWATCH_SCALE) * 4).subarray(0, 4)];
    expect(at(swatchBitmap("#ff8000", false), 7, 10)).toEqual([0, 128, 255, 255]);
    expect(at(swatchBitmap("#ff8000", true), 7, 10)[3]).toBeLessThan(80);
    expect(at(swatchBitmap("#ff8000", false), 0, 0)).toEqual([0, 0, 0, 0]);
    expect(at(swatchBitmap(null, false), 5, 6)[3]).toBe(0); // "None" is a ring
  });
});
