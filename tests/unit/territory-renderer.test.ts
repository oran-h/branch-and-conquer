import { describe, expect, it } from "vitest";
import {
  dirtyTiles,
  paintTerritoryTile,
  stripePhase,
  territoryContextual,
  territoryPaintAlphas,
  TERRITORY_BORDER_ALPHA,
  TERRITORY_DASH_PIXELS as DASH,
  TERRITORY_DISCONNECTED_TINT_ALPHA,
  TERRITORY_PIXELS_PER_TILE as N,
  TERRITORY_TINT_ALPHA,
  territorySignature,
} from "../../apps/web/src/rendering/TerritoryRenderer";

/**
 * The territory display (#365, #950): contour-first team edges, a faint fill,
 * and dashed cut-off borders. Pure painting helpers, tested without Phaser.
 */

function canvas(width: number, height: number): ImageData {
  return {
    data: new Uint8ClampedArray(width * N * height * N * 4),
    width: width * N,
    height: height * N,
    colorSpace: "srgb",
  } as ImageData;
}

/** RGBA of the texture pixel at (px, py) inside tile (tx, ty). */
function pixel(
  image: ImageData,
  tx: number,
  ty: number,
  px: number,
  py: number,
) {
  const o = ((ty * N + py) * image.width + tx * N + px) * 4;
  return [...image.data.slice(o, o + 4)];
}

const BLUE = [0x73, 0xc8, 0xf5];
const tint = Math.round(TERRITORY_TINT_ALPHA * 255);
const line = Math.round(TERRITORY_BORDER_ALPHA * 255);
const mid = N / 2;

describe("territory painting", () => {
  it("a neutral tile stays transparent", () => {
    const owner = [-1, -1, -1, -1];
    const image = canvas(2, 2);
    paintTerritoryTile(image, owner, 2, 2, 0, 0);
    for (let py = 0; py < N; py++)
      for (let px = 0; px < N; px++)
        expect(pixel(image, 0, 0, px, py)[3]).toBe(0);
  });

  it("an owned inner tile is tinted with its team color", () => {
    const owner = Array<number>(9).fill(0);
    const image = canvas(3, 3);
    paintTerritoryTile(image, owner, 3, 3, 1, 1);
    expect(pixel(image, 1, 1, mid, mid)).toEqual([...BLUE, tint]);
    expect(pixel(image, 1, 1, 0, mid)[3]).toBe(tint);
  });

  it("a tile beside a different owner gets a border strip on that side only", () => {
    // Row: blue, red.
    const owner = [0, 1];
    const image = canvas(2, 1);
    paintTerritoryTile(image, owner, 2, 1, 0, 0);
    expect(pixel(image, 0, 0, N - 1, mid)).toEqual([...BLUE, line]);
    expect(pixel(image, 0, 0, 0, mid)[3]).toBe(tint);
    expect(pixel(image, 0, 0, mid, mid)[3]).toBe(tint);
  });

  it("a tile beside neutral ground also gets a border strip", () => {
    const owner = [0, -1];
    const image = canvas(2, 1);
    paintTerritoryTile(image, owner, 2, 1, 0, 0);
    expect(pixel(image, 0, 0, N - 1, mid)[3]).toBe(line);
  });

  it("the map edge draws no border", () => {
    const owner = [0];
    const image = canvas(1, 1);
    paintTerritoryTile(image, owner, 1, 1, 0, 0);
    for (const [px, py] of [
      [0, mid],
      [N - 1, mid],
      [mid, 0],
      [mid, N - 1],
    ] as const)
      expect(pixel(image, 0, 0, px, py)[3]).toBe(tint);
  });

  it("dirtyTiles returns changed tiles and their neighbours", () => {
    // 3 × 3, the centre tile changes.
    const before = Array<number>(9).fill(-1);
    const after = [...before];
    after[4] = 0;
    expect([...dirtyTiles(before, after, 3, 3)].sort()).toEqual([
      1, 3, 4, 5, 7,
    ]);
    expect(dirtyTiles(before, before, 3, 3).size).toBe(0);
    expect(dirtyTiles(null, after, 3, 3).size).toBe(9);
  });

  it("the territory signature changes when one tile changes owner and not otherwise", () => {
    const owner = [0, 0, -1, 1];
    const same = territorySignature(owner);
    expect(territorySignature([...owner])).toBe(same);
    expect(territorySignature([0, 1, -1, 1])).not.toBe(same);
    expect(territorySignature([1, 0, -1, 0])).not.toBe(same);
  });
});

describe("territory states without color alone", () => {
  const cutTint = Math.round(TERRITORY_DISCONNECTED_TINT_ALPHA * 255);

  it("a cut-off own tile is drawn with a lighter tint and a dashed border", () => {
    // Row: blue (cut off), neutral.
    const owner = [0, -1];
    const cut = Uint8Array.from([1, 0]);
    const image = canvas(2, 1);
    paintTerritoryTile(image, owner, 2, 1, 0, 0, cut);
    expect(pixel(image, 0, 0, mid, mid)[3]).toBe(cutTint);
    // Along the east border: DASH pixels on, DASH pixels off, repeating.
    const column = Array.from(
      { length: N },
      (_, py) => pixel(image, 0, 0, N - 1, py)[3],
    );
    for (let py = 0; py < N; py++)
      expect(column[py], `row ${py}`).toBe(
        Math.floor(py / DASH) % 2 === 0 ? line : cutTint,
      );
  });

  it("a connected tile keeps the solid border", () => {
    const owner = [0, -1];
    const image = canvas(2, 1);
    paintTerritoryTile(image, owner, 2, 1, 0, 0, Uint8Array.from([0, 0]));
    for (let py = 0; py < N; py++)
      expect(pixel(image, 0, 0, N - 1, py)[3]).toBe(line);
  });

  it("stripePhase is constant with reduced motion and moves otherwise", () => {
    expect(stripePhase(0, true)).toBe(stripePhase(5000, true));
    expect(stripePhase(0, false)).not.toBe(stripePhase(500, false));
    for (const t of [0, 123, 99999]) {
      expect(stripePhase(t, false)).toBeGreaterThanOrEqual(0);
      expect(stripePhase(t, false)).toBeLessThan(1);
    }
  });

  it("minimal mode draws borders without a fill wash", () => {
    const owner = [0, -1];
    const image = canvas(2, 1);
    const alphas = territoryPaintAlphas("minimal", false);
    paintTerritoryTile(image, owner, 2, 1, 0, 0, undefined, alphas);
    expect(pixel(image, 0, 0, mid, mid)[3]).toBe(0);
    expect(pixel(image, 0, 0, N - 1, mid)[3]).toBe(
      Math.round(alphas.border * 255),
    );
  });

  it("standard alphas stay below the old heavy wash", () => {
    const calm = territoryPaintAlphas("standard", false);
    expect(calm.tint).toBeLessThan(0.1);
    expect(calm.border).toBeLessThan(0.75);
    expect(territoryPaintAlphas("standard", true).border).toBeGreaterThan(
      calm.border,
    );
  });

  it("contextual emphasis follows capture progress or placement", () => {
    const idle = {
      territory: { owner: [-1], progress: [0] },
    } as Parameters<typeof territoryContextual>[0];
    const capturing = {
      territory: { owner: [-1], progress: [12] },
    } as Parameters<typeof territoryContextual>[0];
    expect(territoryContextual(idle)).toBe(false);
    expect(territoryContextual(idle, true)).toBe(true);
    expect(territoryContextual(capturing)).toBe(true);
  });
});
