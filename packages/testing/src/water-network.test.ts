import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import {
  createGame,
  findPath,
  headquarters,
  navigable,
  walkable,
} from "@bac/simulation";
import { TILE, type GameState, type Point } from "@bac/shared";

/** Connected water networks of a map, counting bridge tiles as water (a ship sails under them). */
function networks(state: GameState): number[][] {
  const { width, height } = state.map;
  const seen = new Set<number>();
  const found: number[][] = [];
  for (let start = 0; start < width * height; start++) {
    if (
      seen.has(start) ||
      !navigable(state, start % width, Math.floor(start / width))
    )
      continue;
    const tiles: number[] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const tile = stack.pop()!;
      tiles.push(tile);
      const x = tile % width,
        y = Math.floor(tile / width);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = x + dx,
          ny = y + dy,
          next = ny * width + nx;
        if (
          nx >= 0 &&
          ny >= 0 &&
          nx < width &&
          ny < height &&
          !seen.has(next) &&
          navigable(state, nx, ny)
        ) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    found.push(tiles);
  }
  return found;
}

const tile = (state: GameState, p: Point) =>
  state.map.terrain[
    Math.floor(p.y / TILE) * state.map.width + Math.floor(p.x / TILE)
  ];

describe("the water of each map is one network, so ships matter", () => {
  it("joins the canals of both bases to the main river on Verdant Divide", () => {
    const state = createGame(1);
    const all = networks(state);
    expect(all).toHaveLength(1);
    // Each canal lies near its own base: its water belongs to the same network as the river.
    const water = new Set(all[0]);
    const { width } = state.map;
    for (const owner of [0, 1] as const) {
      const hq = headquarters(state, owner)!;
      const near = [...water].filter(
        (t) =>
          Math.hypot(
            ((t % width) + 0.5) * TILE - hq.x,
            (Math.floor(t / width) + 0.5) * TILE - hq.y,
          ) <
          21 * TILE,
      );
      expect(
        near.length,
        `water within 21 tiles of the HQ of player ${owner}`,
      ).toBeGreaterThan(0);
    }
  });

  it("lets a ship sail from one base's canal to the other's, under the bridges on the way", () => {
    const state = createGame(1);
    const from = tileCenter(7, 16),
      to = tileCenter(64, 31);
    expect(navigable(state, 7, 16)).toBe(true);
    expect(navigable(state, 64, 31)).toBe(true);
    const route = findPath(state, from, to, undefined, "water");
    expect(route.length).toBeGreaterThan(0);
    expect(
      route.every((p) =>
        navigable(state, Math.floor(p.x / TILE), Math.floor(p.y / TILE)),
      ),
    ).toBe(true);
    expect(
      route.some((p) => tile(state, p) === 3),
      "passes under at least one bridge",
    ).toBe(true);
  });

  it("keeps the ground route between the headquarters open", () => {
    const state = createGame(1);
    const a = headquarters(state, 0)!,
      b = headquarters(state, 1)!;
    // From beside one headquarters to beside the other (their own tiles are blocked).
    const route = findPath(
      state,
      { x: a.x + 4 * TILE, y: a.y },
      { x: b.x - 4 * TILE, y: b.y },
    );
    expect(route.length).toBeGreaterThan(0);
    expect(
      route.every((p) =>
        walkable(state, Math.floor(p.x / TILE), Math.floor(p.y / TILE)),
      ),
    ).toBe(true);
    // The new channels are crossed on their own bridge.
    expect(walkable(state, 22, 16)).toBe(true);
    expect(walkable(state, 23, 17)).toBe(true);
    expect(walkable(state, 49, 31)).toBe(true);
  });

  it("is symmetric, and no crystal lies in the water", () => {
    const state = createGame(1);
    const { width, height, terrain } = state.map;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        expect(terrain[y * width + x]).toBe(
          terrain[(height - 1 - y) * width + (width - 1 - x)],
        );
    for (const deposit of state.map.deposits)
      expect(tile(state, deposit), `deposit ${deposit.id}`).not.toBe(2);
  });

  it("is one lake on Copper Spring", () => {
    expect(networks(createGame(1, "copper-spring"))).toHaveLength(1);
  });
});
