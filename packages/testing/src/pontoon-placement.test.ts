import { describe, expect, it } from "vitest";
import {
  ELEVATION_HIGH_GROUND,
  MAX_ACTIVE_PONTOONS_PER_PLAYER,
  MAX_PONTOON_SPAN_TILES,
  PONTOON_BUILD_TICKS,
  PONTOON_HEALTH,
  TERRAIN_OPEN,
  TERRAIN_ROCK,
  TERRAIN_WATER,
  tileCenter,
} from "@bac/content";
import {
  createGame,
  resolvePontoonCrossing,
  spawnEntity,
} from "@bac/simulation";

function setupRiver(width = 3) {
  const state = createGame(21);
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  for (let y = 14; y <= 24; y++) {
    for (let x = 14; x <= 24; x++) {
      const idx = y * state.map.width + x;
      state.map.terrain[idx] = TERRAIN_OPEN;
      if (state.map.elevation) state.map.elevation[idx] = 0;
    }
  }
  for (let y = 14; y <= 24; y++) {
    for (let x = 18; x < 18 + width; x++) {
      state.map.terrain[y * state.map.width + x] = TERRAIN_WATER;
    }
  }
  return state;
}

describe("Pontoon crossing detection & placement rules (#684)", () => {
  it("accepts valid 1..5 tile orthogonal crossings for both owners", () => {
    for (const owner of [0, 1] as const) {
      const state = setupRiver(MAX_PONTOON_SPAN_TILES);
      const res = resolvePontoonCrossing(
        state,
        owner,
        19,
        18,
        tileCenter(16, 18),
      );
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.tiles).toHaveLength(MAX_PONTOON_SPAN_TILES);
        expect(res.nearBank).toEqual({ tileX: 17, tileY: 18 });
        expect(res.farBank).toEqual({ tileX: 23, tileY: 18 });
      }
    }
  });

  it("rejects spans wider than MAX_PONTOON_SPAN_TILES", () => {
    const state = setupRiver(MAX_PONTOON_SPAN_TILES + 1);
    const res = resolvePontoonCrossing(state, 0, 19, 18);
    expect(res.ok).toBe(false);
  });

  it("rejects non-water tiles, blocked banks, and elevation mismatches", () => {
    const state = setupRiver(2);
    expect(resolvePontoonCrossing(state, 0, 16, 18).ok).toBe(false);

    state.map.terrain[18 * state.map.width + 17] = TERRAIN_ROCK;
    expect(resolvePontoonCrossing(state, 0, 18, 18).ok).toBe(false);

    state.map.terrain[18 * state.map.width + 17] = TERRAIN_OPEN;
    state.map.elevation![18 * state.map.width + 17] = ELEVATION_HIGH_GROUND;
    expect(resolvePontoonCrossing(state, 0, 18, 18).ok).toBe(false);
  });

  it("rejects crossings occupied by a gunboat, an existing pontoon, unexplored FoW, or past active cap", () => {
    const state = setupRiver(2);
    const boat = spawnEntity(state, "gunboat", 1, tileCenter(18, 18));
    expect(resolvePontoonCrossing(state, 0, 18, 18).ok).toBe(false);
    boat.health = 0;
    expect(resolvePontoonCrossing(state, 0, 18, 18).ok).toBe(true);

    // Unexplored water tile
    state.explored[0][18 * state.map.width + 18] = 0;
    expect(resolvePontoonCrossing(state, 0, 18, 18).ok).toBe(false);
    state.explored[0][18 * state.map.width + 18] = 1;

    // Active pontoon cap
    state.pontoons = [];
    for (let i = 0; i < MAX_ACTIVE_PONTOONS_PER_PLAYER; i++) {
      state.pontoons.push({
        id: i + 1,
        owner: 0,
        tiles: [{ tileX: 18, tileY: 15 + i }],
        nearBank: { tileX: 17, tileY: 15 + i },
        farBank: { tileX: 20, tileY: 15 + i },
        status: "active",
        progress: PONTOON_BUILD_TICKS,
        buildTicks: PONTOON_BUILD_TICKS,
        health: PONTOON_HEALTH,
        maxHealth: PONTOON_HEALTH,
        builderId: 1,
      });
    }
    expect(resolvePontoonCrossing(state, 0, 18, 20).ok).toBe(false);
    // Opponent still has full cap available
    expect(resolvePontoonCrossing(state, 1, 18, 20).ok).toBe(true);
  });

  it("rejects every living naval hull at placement for either owner", () => {
    for (const owner of [0, 1] as const) {
      for (const kind of ["gunboat", "jet-ski", "warship"] as const) {
        const state = setupRiver(2);
        spawnEntity(state, kind, owner === 0 ? 1 : 0, tileCenter(18, 18));
        expect(resolvePontoonCrossing(state, owner, 18, 18).ok).toBe(false);
      }
    }
  });
});
