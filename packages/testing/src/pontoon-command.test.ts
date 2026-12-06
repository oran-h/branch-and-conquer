import { describe, expect, it } from "vitest";
import {
  PONTOON_COST,
  TERRAIN_OPEN,
  TERRAIN_WATER,
  tileCenter,
} from "@bac/content";
import {
  createGame,
  spawnEntity,
  step,
  submitCommand,
  validateCommand,
} from "@bac/simulation";

function riverGame() {
  const state = createGame(33);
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

describe("build-pontoon command & validation (#684)", () => {
  it("rejects non-bridgelayer units, enemy units, and insufficient credits", () => {
    const state = riverGame();
    const soldier = spawnEntity(state, "soldier", 0, tileCenter(16, 18));
    const enemy = spawnEntity(
      state,
      "pontoon-bridgelayer",
      1,
      tileCenter(21, 18),
    );
    const builder = spawnEntity(
      state,
      "pontoon-bridgelayer",
      0,
      tileCenter(16, 18),
    );

    expect(
      validateCommand(state, {
        type: "build-pontoon",
        playerId: 0,
        tick: state.tick,
        entityIds: [soldier.id],
        tileX: 18,
        tileY: 18,
      }).ok,
    ).toBe(false);

    expect(
      validateCommand(state, {
        type: "build-pontoon",
        playerId: 0,
        tick: state.tick,
        entityIds: [enemy.id],
        tileX: 18,
        tileY: 18,
      }).ok,
    ).toBe(false);

    state.players[0].credits = PONTOON_COST - 1;
    expect(
      validateCommand(state, {
        type: "build-pontoon",
        playerId: 0,
        tick: state.tick,
        entityIds: [builder.id],
        tileX: 18,
        tileY: 18,
      }).ok,
    ).toBe(false);
  });

  it("accepts valid build-pontoon commands and assigns the build-pontoon order", () => {
    const state = riverGame();
    const builder = spawnEntity(
      state,
      "pontoon-bridgelayer",
      0,
      tileCenter(16, 18),
    );
    const res = submitCommand(state, {
      type: "build-pontoon",
      playerId: 0,
      tick: state.tick,
      entityIds: [builder.id],
      tileX: 18,
      tileY: 18,
    });
    expect(res.ok).toBe(true);
    step(state);
    expect(builder.order).toEqual({
      type: "build-pontoon",
      tileX: 18,
      tileY: 18,
    });
  });
});
