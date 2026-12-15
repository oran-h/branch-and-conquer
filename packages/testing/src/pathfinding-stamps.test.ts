import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import {
  createGame,
  findPath,
  findPathTo,
  findPathToNearest,
  findRoute,
  headquarters,
  spawnEntity,
  walkable,
} from "@bac/simulation";

describe("pathfinding stamp scratch buffers", () => {
  it("never retains stale costs, parents, or blocked tiles across repeated searches", () => {
    const state = createGame(42);
    const blueHq = headquarters(state, 0)!;
    const redHq = headquarters(state, 1)!;
    const fromBlue = { ...tileCenter(12, 24), owner: 0 as const };
    const fromRed = { ...tileCenter(12, 24), owner: 1 as const };
    const dest = tileCenter(18, 24);

    // Warm searches with both mirrored and unmirrored heaps.
    const directBlue = findPath(state, fromBlue, dest);
    const directRed = findPath(state, fromRed, dest);
    expect(directBlue.length).toBeGreaterThan(0);
    expect(directRed.length).toBeGreaterThan(0);

    // Place a Turret across the midpoint and immediately re-search: stamp
    // increments must invalidate the previous search's passability/costs.
    const blockerTileX = Math.floor(
      directBlue[Math.floor(directBlue.length / 2)]!.x / 1000,
    );
    const blockerTileY = Math.floor(
      directBlue[Math.floor(directBlue.length / 2)]!.y / 1000,
    );
    if (walkable(state, blockerTileX, blockerTileY)) {
      spawnEntity(state, "turret", 0, tileCenter(blockerTileX, blockerTileY));
      const detoured = findRoute(state, fromBlue, dest, 160);
      expect(detoured.length).toBeGreaterThan(0);
      for (const wp of detoured) {
        expect(
          Math.floor(wp.x / 1000) === blockerTileX &&
            Math.floor(wp.y / 1000) === blockerTileY,
        ).toBe(false);
      }
    }

    // Re-running with different occupied tiles and nearest-goal queries stays consistent.
    const occupied = new Set([blockerTileY * state.map.width + blockerTileX]);
    const pathNearest = findPathToNearest(
      state,
      fromBlue,
      [Math.floor(dest.y / 1000) * state.map.width + Math.floor(dest.x / 1000)],
      occupied,
    );
    expect(pathNearest.length).toBeGreaterThan(0);

    // Nested area query and unreachable target return empty cleanly without leaving pool locked.
    const unreachable = findPathTo(state, blueHq, () => false);
    expect(unreachable).toEqual([]);
    expect(findPath(state, fromBlue, redHq).length).toBeGreaterThan(0);
  });
});
