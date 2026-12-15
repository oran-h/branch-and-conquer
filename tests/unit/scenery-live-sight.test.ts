/**
 * The scenarios of scenery.test.ts that differ with live sight (#358), every
 * game created with it on (`createLiveGame`); scenery.test.ts keeps the
 * permanent shroud's, unchanged. The ones live sight does not change run
 * there only.
 */
import { describe, expect, test } from "vitest";
import {
  sceneryLayout,
  visibleScenery,
} from "../../apps/web/src/rendering/scenery";
import { createLiveGame } from "../../packages/testing/src/explore";

describe("battlefield scenery, with live sight", () => {
  test("is always drawn, explored or not, like the rest of the terrain (#358)", () => {
    const state = createLiveGame();
    // At the start no piece is near either base, so none is explored or in
    // sight; the fog blurs it there, but it is drawn.
    for (const piece of sceneryLayout(state.map)) {
      const tile = piece.tileY * state.map.width + piece.tileX;
      expect(state.explored[0][tile]).toBe(0);
      expect(state.visible[0][tile]).toBe(0);
    }
    expect(visibleScenery(state)).toEqual(sceneryLayout(state.map));
    expect(visibleScenery(state)).toHaveLength(8);
  });
});
