import { describe, expect, it } from "vitest";
import {
  cloudCover,
  CLOUD_PIXELS_PER_TILE,
  paintFogTile,
} from "../../apps/web/src/rendering/ShroudRenderer";
import {
  boxBlur,
  dim,
  FOG_KEEP,
  FOG_TINT,
} from "../../apps/web/src/rendering/fog-terrain";

// The fog over ground out of sight (#358): #313's soft cloud edge, measured
// from tiles in sight, over a blurred and dimmed copy of the terrain.

/** A terrain copy where each pixel's colour encodes where it is. */
function terrain(width: number, height: number) {
  const n = CLOUD_PIXELS_PER_TILE;
  const data = new Uint8ClampedArray(width * n * height * n * 4);
  for (let i = 0; i < data.length; i += 4) {
    const p = i / 4;
    data[i] = p % 251;
    data[i + 1] = (p * 7) % 253;
    data[i + 2] = (p * 13) % 255;
    data[i + 3] = 255;
  }
  return { data, width: width * n, height: height * n };
}

/** Paints a whole map's fog, as the renderer does on a fresh match. */
function paintMap(
  width: number,
  height: number,
  inSight: (x: number, y: number) => boolean,
  under = terrain(width, height),
) {
  const n = CLOUD_PIXELS_PER_TILE;
  const pixels = {
    data: new Uint8ClampedArray(width * n * height * n * 4),
    width: width * n,
    height: height * n,
  } as ImageData;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) paintFogTile(pixels, under, inSight, x, y);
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

/** Ground in sight: everything left of x = 5. */
const inSight = (x: number) => x < 5;
const samples = [0.05, 0.25, 0.5, 0.75, 0.95];

describe("fog over ground out of sight", () => {
  it("never covers ground in sight, so nothing seen is dimmed", () => {
    for (let x = 0; x < 5; x++)
      for (const u of samples)
        for (const v of samples)
          expect(cloudCover(inSight, x, 3, u, v)).toBe(0);
  });

  it("is solid deep out of sight", () => {
    for (let x = 7; x < 12; x++)
      for (const u of samples)
        for (const v of samples)
          expect(cloudCover(inSight, x, 3, u, v)).toBe(1);
  });

  it("thickens gradually from the edge of sight", () => {
    // Along the row, from the edge at x = 5 out of sight.
    const along = Array.from({ length: 20 }, (_, i) =>
      cloudCover(inSight, 5 + Math.floor(i / 10), 3, (i % 10) / 10 + 0.05, 0.5),
    );
    expect(along[0]).toBeLessThan(0.2);
    expect(along.at(-1)).toBeGreaterThan(0.9);
    // Soft: several in-between values, not a hard step.
    expect(along.filter((c) => c > 0.1 && c < 0.9).length).toBeGreaterThan(4);
  });

  it("shows the blurred terrain out of sight, opaque deep in, and nothing in sight", () => {
    const under = terrain(20, 8);
    const pixels = paintMap(20, 8, inSight, under);
    const deep = tilePixels(pixels, 12, 3),
      copy = tilePixels({ ...under } as ImageData, 12, 3);
    // Deep out of sight: exactly the blurred terrain's colour, fully opaque.
    deep.forEach((value, i) => {
      if (i % 4 === 3) expect(value).toBe(255);
      else expect(value).toBe(copy[i]);
    });
    // In sight: fully transparent, so the sharp battlefield shows.
    const clear = tilePixels(pixels, 1, 1).filter((_, i) => i % 4 === 3);
    expect(new Set(clear)).toEqual(new Set([0]));
  });
});

describe("the blurred terrain", () => {
  /** A 12×1 strip: black on the left half, white on the right. */
  const step = () => {
    const data = new Uint8ClampedArray(12 * 4);
    for (let x = 0; x < 12; x++) {
      const v = x < 6 ? 0 : 255;
      data.set([v, v, v, 255], x * 4);
    }
    return { data, width: 12, height: 1 };
  };

  it("softens a hard edge into a gradient, leaving flat areas unchanged", () => {
    const pixels = step();
    boxBlur(pixels, 2);
    const reds = Array.from({ length: 12 }, (_, x) => pixels.data[x * 4]!);
    expect(reds[0]).toBe(0);
    expect(reds[11]).toBe(255);
    // Several in-between shades around the edge, rising left to right.
    expect(reds.filter((r) => r > 0 && r < 255).length).toBeGreaterThanOrEqual(
      4,
    );
    for (let x = 1; x < 12; x++)
      expect(reds[x]).toBeGreaterThanOrEqual(reds[x - 1]!);
  });

  it("fades every colour toward the fog's blue-grey and makes it opaque", () => {
    const data = new Uint8ClampedArray([
      255, 255, 255, 10, 0, 0, 0, 0, 200, 40, 30, 255,
    ]);
    dim({ data, width: 3, height: 1 });
    const pixel = (i: number) => Array.from(data.slice(i * 4, i * 4 + 4));
    const expected = (rgb: number[]) => [
      ...rgb.map((c, k) =>
        Math.round(c * FOG_KEEP + FOG_TINT[k]! * (1 - FOG_KEEP)),
      ),
      255,
    ];
    for (const [i, rgb] of [
      [0, [255, 255, 255]],
      [1, [0, 0, 0]],
      [2, [200, 40, 30]],
    ] as const)
      pixel(i).forEach((v, k) =>
        expect(Math.abs(v - expected([...rgb])[k]!)).toBeLessThanOrEqual(1),
      );
    // White is dimmed, black lightened: out of sight never looks like night.
    expect(pixel(0)[0]).toBeLessThan(255);
    expect(pixel(1)[2]).toBeGreaterThan(0);
    // The tint itself is blue-grey, not green.
    expect(FOG_TINT[2]).toBeGreaterThan(FOG_TINT[0]);
    expect(FOG_TINT[2]).toBeGreaterThanOrEqual(FOG_TINT[1]);
  });
});
