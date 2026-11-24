import type Phaser from "phaser";
import type { Entity, GameState } from "@bac/shared";
import { TILE_PIXELS } from "./metrics";

type Graphics = Phaser.GameObjects.Graphics;

/** The four sides of a tile and the unit step towards each. */
const SIDES = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;

const WATER = 2;
const BRIDGE = 3;

/**
 * The side of a port that faces the water: the one whose neighbour is water
 * and that has the longest run of water beyond it (up to three tiles), the
 * first in a fixed order on a tie. Undefined when no side touches water (the
 * simulation does not allow such a port).
 */
export function waterSide(
  state: Pick<GameState, "map">,
  tileX: number,
  tileY: number,
): readonly [number, number] | undefined {
  const { width, height, terrain } = state.map;
  const wet = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < width &&
    y < height &&
    (terrain[y * width + x] === WATER || terrain[y * width + x] === BRIDGE);
  let best: readonly [number, number] | undefined;
  let bestRun = 0;
  for (const [dx, dy] of SIDES) {
    let run = 0;
    while (run < 3 && wet(tileX + dx * (run + 1), tileY + dy * (run + 1)))
      run++;
    if (run > bestRun) {
      best = [dx, dy];
      bestRun = run;
    }
  }
  return best;
}

/** Fills a closed polygon in the current fill style. */
function fillPolygon(g: Graphics, points: { x: number; y: number }[]): void {
  g.beginPath();
  points.forEach(({ x, y }, i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fillPath();
}

/**
 * A timber pier that runs from the port out over the water, so it reads as a
 * harbor and a ship has a place to moor. It is drawn on the ground layer, below
 * the ships, so a boat built at the port lies alongside it.
 */
export function drawPortPier(
  g: Graphics,
  state: Pick<GameState, "map">,
  port: Entity,
  x: number,
  y: number,
): void {
  const tileX = Math.floor(port.x / 1000),
    tileY = Math.floor(port.y / 1000);
  const side = waterSide(state, tileX, tileY);
  if (!side) return;
  const [dx, dy] = side;
  // Along the pier and across it (screen pixels): a short jetty that starts
  // under the quay and reaches only into the first water tile, so it never
  // looks like it closes the river, which is two tiles wide at its narrowest.
  const start = TILE_PIXELS * 0.25,
    length = TILE_PIXELS * 1.3,
    half = TILE_PIXELS * 0.2;
  const point = (along: number, across: number) => ({
    x: x + dx * along - dy * across,
    y: y + dy * along + dx * across,
  });
  const corners = [
    point(start, -half),
    point(length, -half),
    point(length, half),
    point(start, half),
  ];
  // Shadow on the water, the deck, and the planks across it.
  g.fillStyle(0x06100e, 0.28);
  fillPolygon(g, [
    point(start, -half - 3),
    point(length + 3, -half - 3),
    point(length + 3, half + 5),
    point(start, half + 5),
  ]);
  g.fillStyle(0x8a7650, 1);
  fillPolygon(g, corners);
  g.lineStyle(1, 0x4d4030, 0.9);
  for (let along = start + 6; along < length; along += 8) {
    const a = point(along, -half),
      b = point(along, half);
    g.lineBetween(a.x, a.y, b.x, b.y);
  }
  // Edge beams and the mooring posts along both sides and at the end.
  g.lineStyle(2.5, 0x4d4030, 1);
  for (const across of [-half, half]) {
    const a = point(start, across),
      b = point(length, across);
    g.lineBetween(a.x, a.y, b.x, b.y);
  }
  g.fillStyle(0x2f271d, 1);
  for (let along = start + 8; along <= length; along += 16)
    for (const across of [-half, half]) {
      const post = point(along, across);
      g.fillCircle(post.x, post.y, 3);
    }
  // A lamp at the end of the pier.
  const lamp = point(length, 0);
  g.fillStyle(0xf3d88a, 1);
  g.fillCircle(lamp.x, lamp.y, 3.5);
}
