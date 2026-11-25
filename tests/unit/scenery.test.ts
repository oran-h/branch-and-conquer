import { describe, expect, test } from "vitest";
import { createGame, walkable } from "../../packages/simulation/src/index";
import {
  sceneryLayout,
  visibleScenery,
} from "../../apps/web/src/rendering/scenery";

describe("battlefield scenery", () => {
  test("sits only on open, walkable ground, away from crystals and bases", () => {
    const state = createGame();
    for (const piece of sceneryLayout(state.map)) {
      expect(walkable(state, piece.tileX, piece.tileY)).toBe(true);
      for (const e of state.entities)
        expect(
          Math.hypot(e.x / 1000 - piece.tileX, e.y / 1000 - piece.tileY),
        ).toBeGreaterThan(3);
      for (const d of state.map.deposits)
        expect(
          Math.hypot(d.x / 1000 - piece.tileX, d.y / 1000 - piece.tileY),
        ).toBeGreaterThan(2);
    }
  });

  test("is hidden on unexplored tiles and shown once explored", () => {
    const state = createGame();
    // At the start no piece is near either base, so none is explored.
    expect(visibleScenery(state)).toEqual([]);
    state.explored[0] = state.explored[0].map(() => 1);
    expect(visibleScenery(state)).toEqual(sceneryLayout(state.map));
    // Only the human player's exploration counts.
    state.explored[0] = state.explored[0].map(() => 0);
    state.explored[1] = state.explored[1].map(() => 1);
    expect(visibleScenery(state)).toEqual([]);
  });
});
