// A colour swatch as pixels, for the native menus' rows of colours (menu-template.ts, Swatch):
// a filled circle, with a check cut into it when it is the current one; no colour is a ring with
// a line through it. Drawn here since a native menu takes only bitmaps. Pure, so a test can look at it.

/** Side in points, and pixels per point: menus are drawn on Retina screens, and scale down well. */
export const SWATCH_PT = 16;
export const SWATCH_SCALE = 2;

type Point = [number, number];
const CHECK: Point[] = [[5, 8.3], [7.2, 10.5], [11.2, 5.9]];
/** "None" and its line, readable on light and dark menus alike. */
const GREY: [number, number, number] = [0x8e, 0x8e, 0x93];

/** Distance from a point to the segment a–b. */
function toSegment(x: number, y: number, [ax, ay]: Point, [bx, by]: Point): number {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** Premultiplied BGRA, as nativeImage.createFromBitmap takes it. */
export function swatchBitmap(color: string | null, checked: boolean): Buffer {
  const side = SWATCH_PT * SWATCH_SCALE;
  const out = Buffer.alloc(side * side * 4);
  const [r, g, b] = color ? ([1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) as [number, number, number]) : GREY;
  // Coverage of a shape whose edge is `d` points away (negative: inside), softened over a pixel.
  const cover = (d: number) => Math.min(1, Math.max(0, 0.5 - d * SWATCH_SCALE));
  for (let py = 0; py < side; py++)
    for (let px = 0; px < side; px++) {
      const [x, y] = [(px + 0.5) / SWATCH_SCALE, (py + 0.5) / SWATCH_SCALE];
      const fromCentre = Math.hypot(x - SWATCH_PT / 2, y - SWATCH_PT / 2);
      let a: number;
      if (color) {
        a = cover(fromCentre - 6.5);
        if (checked) a *= 1 - cover(Math.min(toSegment(x, y, CHECK[0]!, CHECK[1]!), toSegment(x, y, CHECK[1]!, CHECK[2]!)) - 0.9);
      } else a = Math.max(cover(Math.abs(fromCentre - 5.9) - 0.6), cover(toSegment(x, y, [3.9, 12.1], [12.1, 3.9]) - 0.6));
      out.set([b * a, g * a, r * a, 255 * a].map(Math.round), (py * side + px) * 4);
    }
  return out;
}
