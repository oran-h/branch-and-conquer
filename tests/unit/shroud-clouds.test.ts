import { describe, expect, it } from "vitest";
import {
  CLOUD_DARK,
  CLOUD_LIGHT,
  cloudCover,
  cloudDensity,
  CLOUD_PIXELS_PER_TILE,
  paintCloudTile,
} from "../../apps/web/src/rendering/ShroudRenderer";

/** Paints a whole map's shroud, as the renderer does on a fresh match. */
function paintMap(
  width: number,
  height: number,
  explored: (x: number, y: number) => boolean,
) {
  const n = CLOUD_PIXELS_PER_TILE;
  const pixels = {
    data: new Uint8ClampedArray(width * n * height * n * 4),
    width: width * n,
    height: height * n,
  } as ImageData;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) paintCloudTile(pixels, explored, x, y);
  return pixels;
}

/** One tile's pixels, as RGBA rows. */
function tilePixels(pixels: ImageData, tileX: number, tileY: number) {
  const n = CLOUD_PIXELS_PER_TILE,
    out: number[] = [];
  for (let py = 0; py < n; py++) {
    const start = ((tileY * n + py) * pixels.width + tileX * n) * 4;
    out.push(...pixels.data.slice(start, start + n * 4));
  }
  return out;
}

/** cloudDensity at two fixed points, recorded when the clouds were made. */
const PINNED_A = 0.6551596188213791,
  PINNED_B = 0.48755728931375514;

/** Explored ground: everything left of x = 5. */
const explored = (x: number) => x < 5;
const samples = [0.05, 0.25, 0.5, 0.75, 0.95];

describe("cloudy shroud (#51 phase 2)", () => {
  it("never clouds explored ground, so nothing visible is dimmed", () => {
    for (let x = 0; x < 5; x++)
      for (const u of samples)
        for (const v of samples)
          expect(cloudCover(explored, x, 3, u, v)).toBe(0);
  });

  it("is solid cloud deep in the shroud", () => {
    for (let x = 7; x < 12; x++)
      for (const u of samples)
        for (const v of samples)
          expect(cloudCover(explored, x, 3, u, v)).toBe(1);
  });

  it("thickens gradually from the edge of explored ground", () => {
    // Along the row, from the edge at x = 5 into the shroud.
    const along = Array.from({ length: 20 }, (_, i) =>
      cloudCover(
        explored,
        5 + Math.floor(i / 10),
        3,
        (i % 10) / 10 + 0.05,
        0.5,
      ),
    );
    expect(along[0]).toBeLessThan(0.2);
    expect(along.at(-1)).toBeGreaterThan(0.9);
    // Soft: several in-between values, not a hard step.
    expect(along.filter((c) => c > 0.1 && c < 0.9).length).toBeGreaterThan(4);
  });

  it("draws the same clouds every match", () => {
    expect(cloudDensity(12.3, 7.8)).toBe(cloudDensity(12.3, 7.8));
    // Fixed values: a change between matches or versions would show here.
    expect(cloudDensity(12.3, 7.8)).toBeCloseTo(PINNED_A, 10);
    expect(cloudDensity(30.1, 2.4)).toBeCloseTo(PINNED_B, 10);
    expect(cloudDensity(12.3, 7.8)).not.toBe(cloudDensity(30.1, 2.4));
  });

  it("stays blue-grey: never the bright green of crystal highlights", () => {
    for (const shade of [CLOUD_DARK, CLOUD_LIGHT]) {
      const [r, g, b] = shade;
      expect(b).toBeGreaterThan(r);
      expect(b).toBeGreaterThanOrEqual(g);
      expect(g).toBeLessThan(175);
    }
    for (let i = 0; i < 200; i++) {
      const d = cloudDensity(i * 0.37, i * 0.53);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(1);
    }
  });

  it("is the same fog on every map, whatever its size", () => {
    // A small and a large map, both with the same corner explored.
    const corner = (x: number, y: number) => x < 3 && y < 3;
    const small = paintMap(12, 8, corner),
      large = paintMap(72, 48, corner);
    for (const [x, y] of [
      [0, 0],
      [3, 1],
      [5, 5],
      [9, 6],
    ] as const)
      expect(tilePixels(small, x, y)).toEqual(tilePixels(large, x, y));
    // Deep in the shroud, every pixel blocks the view completely.
    const alphas = tilePixels(large, 40, 30).filter((_, i) => i % 4 === 3);
    expect(new Set(alphas)).toEqual(new Set([255]));
    // Explored ground is not covered at all.
    const clear = tilePixels(large, 1, 1).filter((_, i) => i % 4 === 3);
    expect(new Set(clear)).toEqual(new Set([0]));
  });
});
