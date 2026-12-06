import { describe, expect, it } from "vitest";
import {
  PONTOON_BUILD_TICKS,
  TERRAIN_OPEN,
  TERRAIN_WATER,
  tileCenter,
} from "@bac/content";
import {
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";

function setupReplayArena(seed = 101) {
  const state = createGame(seed);
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  for (let y = 14; y <= 24; y++) {
    for (let x = 14; x <= 24; x++) {
      const idx = y * state.map.width + x;
      state.map.terrain[idx] =
        x >= 18 && x <= 19 ? TERRAIN_WATER : TERRAIN_OPEN;
      if (state.map.elevation) state.map.elevation[idx] = 0;
    }
  }
  return state;
}

describe("Pontoon deterministic replay & save/restore (#684)", () => {
  it("replays identically across approach, construction, active crossing, and save/restore", () => {
    const run = (saveAtTick?: number) => {
      let state = setupReplayArena(101);
      const builder = spawnEntity(
        state,
        "pontoon-bridgelayer",
        0,
        tileCenter(15, 18),
      );
      const tank = spawnEntity(state, "tank", 0, tileCenter(14, 18));
      submitCommand(state, {
        type: "build-pontoon",
        playerId: 0,
        tick: state.tick,
        entityIds: [builder.id],
        tileX: 18,
        tileY: 18,
      });
      for (let t = 0; t < 50 + PONTOON_BUILD_TICKS; t++) {
        step(state);
        if (t === saveAtTick) state = restore(serialize(state));
      }
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: state.tick,
        entityIds: [tank.id],
        destination: tileCenter(21, 18),
      });
      for (let t = 0; t < 120; t++) step(state);
      return hashState(state);
    };

    const baseline = run();
    expect(run(15)).toBe(baseline); // mid-approach
    expect(run(55)).toBe(baseline); // mid-construction
    expect(run(140)).toBe(baseline); // active pontoon
  });
});
