import type { Battlefield } from "@bac/shared";
import { TILE_PIXELS } from "../rendering/metrics";

/** Terrain codes (see `content/src/maps/terrain.ts`). */
const WATER = 2,
  BRIDGE = 3;

/** A rectangle of tiles, both ends included. */
export interface SpanBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function spanBounds(tiles: readonly number[], width: number) {
  const bounds: SpanBounds = { x0: width, y0: Infinity, x1: 0, y1: 0 };
  for (const tile of tiles) {
    const x = tile % width,
      y = (tile - x) / width;
    bounds.x0 = Math.min(bounds.x0, x);
    bounds.x1 = Math.max(bounds.x1, x);
    bounds.y0 = Math.min(bounds.y0, y);
    bounds.y1 = Math.max(bounds.y1, y);
  }
  return bounds;
}

/** A fixed hash in [0, 1), so a broken bridge always looks the same. */
function hash(n: number): number {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/**
 * Whether the span carried traffic east-west: more of its tiles touch land
 * on their west and east sides than on their north and south sides.
 */
function crossesEastWest(map: Battlefield, tiles: readonly number[]): boolean {
  const land = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
    const t = map.terrain[y * map.width + x];
    return t !== WATER && t !== BRIDGE;
  };
  let eastWest = 0,
    northSouth = 0;
  for (const tile of tiles) {
    const x = tile % map.width,
      y = (tile - x) / map.width;
    eastWest += Number(land(x - 1, y)) + Number(land(x + 1, y));
    northSouth += Number(land(x, y - 1)) + Number(land(x, y + 1));
  }
  return eastWest >= northSouth;
}

/**
 * A collapsed bridge (#594): river water over the whole span, so the intact
 * deck baked into the battlefield texture disappears, then a jagged concrete
 * stub on each bank with snapped rebar, and broken slabs in the gap. Drawn in
 * battlefield pixels; the caller translates `c` to its canvas.
 */
export function drawBrokenBridge(
  c: CanvasRenderingContext2D,
  map: Battlefield,
  tiles: readonly number[],
  seed: number,
): void {
  const T = TILE_PIXELS;
  const b = spanBounds(tiles, map.width);
  c.save();
  // Water, a little past each tile where the deck and its rails overhung.
  const water = c.createLinearGradient(
    b.x0 * T,
    b.y0 * T,
    (b.x1 + 1) * T,
    (b.y1 + 1) * T,
  );
  water.addColorStop(0, "#174659");
  water.addColorStop(0.5, "#1b556b");
  water.addColorStop(1, "#123a4c");
  c.fillStyle = water;
  for (const tile of tiles) {
    const x = tile % map.width,
      y = (tile - x) / map.width;
    c.fillRect(x * T - 3, y * T - 9, T + 6, T + 13);
  }
  for (const [i, tile] of tiles.entries()) {
    const x = tile % map.width,
      y = (tile - x) / map.width;
    c.fillStyle = "rgba(146, 212, 228, 0.2)";
    c.beginPath();
    c.ellipse(
      x * T + 8 + hash(seed + i) * 22,
      y * T + 8 + hash(seed + i + 0.5) * 22,
      7 + hash(seed + i + 0.25) * 8,
      1.4,
      -0.25,
      0,
      Math.PI * 2,
    );
    c.fill();
  }

  // Draw east-west; a north-south span is the same picture mirrored across
  // the diagonal, so swap axes for it.
  const eastWest = crossesEastWest(map, tiles);
  if (!eastWest) c.transform(0, 1, 1, 0, 0, 0);
  const along0 = (eastWest ? b.x0 : b.y0) * T,
    along1 = ((eastWest ? b.x1 : b.y1) + 1) * T,
    across0 = (eastWest ? b.y0 : b.x0) * T + 2,
    across1 = ((eastWest ? b.y1 : b.x1) + 1) * T - 2;
  const stub = Math.min(T * 0.55, (along1 - along0) * 0.3);

  // `bank` is where the deck met land; `dir` points out over the water.
  const drawStub = (bank: number, dir: 1 | -1, salt: number) => {
    const teeth = 6;
    const edge: [number, number][] = [];
    for (let i = 0; i <= teeth; i++) {
      const across = across0 + ((across1 - across0) * i) / teeth;
      const reach = stub * (0.55 + 0.45 * hash(seed + salt + i));
      edge.push([bank + dir * reach, across]);
    }
    // Shadow on the water beyond the broken edge.
    c.fillStyle = "rgba(7, 22, 32, 0.45)";
    c.beginPath();
    c.moveTo(bank, across0 + 6);
    for (const [a, b2] of edge) c.lineTo(a + dir * 5, b2 + 6);
    c.lineTo(bank, across1 + 6);
    c.closePath();
    c.fill();
    // Concrete deck: dark rim, lighter roadway.
    c.fillStyle = "#484c45";
    c.beginPath();
    c.moveTo(bank - dir * 4, across0);
    for (const [a, b2] of edge) c.lineTo(a, b2);
    c.lineTo(bank - dir * 4, across1);
    c.closePath();
    c.fill();
    c.fillStyle = "#7a7d72";
    c.beginPath();
    c.moveTo(bank - dir * 2, across0 + 3);
    for (const [a, b2] of edge) c.lineTo(a - dir * 3, b2);
    c.lineTo(bank - dir * 2, across1 - 3);
    c.closePath();
    c.fill();
    // Guardrails along both water-facing sides, snapped short.
    c.fillStyle = "#242c2a";
    const railEnd = bank + dir * stub * 0.5;
    c.fillRect(Math.min(bank, railEnd), across0, Math.abs(railEnd - bank), 4);
    c.fillRect(
      Math.min(bank, railEnd),
      across1 - 4,
      Math.abs(railEnd - bank),
      4,
    );
    // Rebar poking out of the break.
    c.strokeStyle = "#5b3d2a";
    c.lineWidth = 1.2;
    for (let i = 1; i < teeth; i += 2) {
      const [a, b2] = edge[i]!;
      c.beginPath();
      c.moveTo(a - dir * 2, b2);
      c.lineTo(a + dir * (4 + hash(seed + salt + i * 3) * 5), b2 + 2);
      c.stroke();
    }
    // Cracks.
    c.strokeStyle = "rgba(36, 38, 34, 0.6)";
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(bank + dir * 4, across0 + (across1 - across0) * 0.3);
    c.lineTo(bank + dir * stub * 0.6, across0 + (across1 - across0) * 0.45);
    c.moveTo(bank + dir * 6, across0 + (across1 - across0) * 0.7);
    c.lineTo(bank + dir * stub * 0.5, across0 + (across1 - across0) * 0.62);
    c.stroke();
  };
  drawStub(along0, 1, 11);
  drawStub(along1, -1, 29);

  // Broken slabs breaking the surface in the gap, with a little foam.
  const gap0 = along0 + stub,
    gap1 = along1 - stub;
  for (let i = 0; i < 5; i++) {
    const a = gap0 + (gap1 - gap0) * hash(seed + 41 + i);
    const across = across0 + (across1 - across0) * hash(seed + 53 + i);
    const size = 4 + hash(seed + 67 + i) * 5;
    c.fillStyle = "rgba(156, 198, 192, 0.35)";
    c.beginPath();
    c.ellipse(a, across, size + 3, size * 0.6 + 2, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = i % 2 ? "#6a6d63" : "#555950";
    c.beginPath();
    c.moveTo(a - size, across);
    c.lineTo(a - size * 0.2, across - size * 0.7);
    c.lineTo(a + size, across - size * 0.2);
    c.lineTo(a + size * 0.4, across + size * 0.6);
    c.closePath();
    c.fill();
  }
  c.restore();
}
