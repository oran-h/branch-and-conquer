import { describe, expect, test } from "vitest";
import {
  createGame,
  hashState,
  serialize,
  walkable,
} from "../../packages/simulation/src/index";
import {
  sceneryLayout,
  visibleScenery,
} from "../../apps/web/src/rendering/scenery";

describe("battlefield scenery", () => {
  test("Verdant Divide has a mirrored set of craters and wrecks", () => {
    const state = createGame();
    const pieces = sceneryLayout(state.map);
    expect(pieces.length).toBe(8);
    expect(pieces.filter((p) => p.kind === "crater")).toHaveLength(4);
    expect(pieces.filter((p) => p.kind === "wreck")).toHaveLength(4);
    const { width, height } = state.map;
    // Every piece has its point mirror, the same kind, on the other side.
    for (const piece of pieces) {
      const mirror = pieces.find(
        (p) =>
          p.tileX === width - 1 - piece.tileX &&
          p.tileY === height - 1 - piece.tileY,
      );
      expect(mirror?.kind).toBe(piece.kind);
    }
  });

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

  test("other battlefields have none yet", () => {
    const state = createGame(2026, "copper-spring");
    expect(sceneryLayout(state.map)).toEqual([]);
  });

  test("is presentation only: the game state does not contain it", () => {
    const state = createGame();
    // `wrecks` is the gameplay list of falling helicopters (#328), not
    // scenery. It starts empty, and only its key is left out of the check.
    expect(state.wrecks).toEqual([]);
    expect(serialize(state).replace('"wrecks":[]', "")).not.toMatch(
      /crater|wreck|scenery/,
    );
    expect(hashState(state)).toBe(hashState(createGame()));
  });
});
