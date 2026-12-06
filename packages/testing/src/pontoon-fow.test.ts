import { describe, expect, it } from "vitest";
import {
  PONTOON_BUILD_TICKS,
  PONTOON_HEALTH,
  TERRAIN_OPEN,
  TERRAIN_WATER,
} from "@bac/content";
import { createGame, observe } from "@bac/simulation";

describe("Pontoon Fog of War & observation (#684)", () => {
  it("hides unexplored enemy pontoons and reveals them once a span tile is explored", () => {
    const state = createGame(77);
    for (let x = 18; x <= 19; x++)
      state.map.terrain[20 * state.map.width + x] = TERRAIN_WATER;
    state.map.terrain[20 * state.map.width + 17] = TERRAIN_OPEN;
    state.map.terrain[20 * state.map.width + 20] = TERRAIN_OPEN;
    state.pontoons = [
      {
        id: 1,
        owner: 1,
        tiles: [
          { tileX: 18, tileY: 20 },
          { tileX: 19, tileY: 20 },
        ],
        nearBank: { tileX: 17, tileY: 20 },
        farBank: { tileX: 20, tileY: 20 },
        status: "active",
        progress: PONTOON_BUILD_TICKS,
        buildTicks: PONTOON_BUILD_TICKS,
        health: PONTOON_HEALTH,
        maxHealth: PONTOON_HEALTH,
        builderId: 99,
      },
    ];
    state.explored[0][20 * state.map.width + 18] = 0;
    state.explored[0][20 * state.map.width + 19] = 0;
    expect(observe(state, 0).pontoons).toHaveLength(0);
    expect(observe(state, 1).pontoons).toHaveLength(1);

    state.explored[0][20 * state.map.width + 18] = 1;
    expect(observe(state, 0).pontoons).toHaveLength(1);
  });
});
