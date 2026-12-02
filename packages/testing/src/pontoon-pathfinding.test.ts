import { describe, expect, it } from "vitest";
import {
  PONTOON_BUILD_TICKS,
  PONTOON_HEALTH,
  TERRAIN_OPEN,
  TERRAIN_WATER,
  tileCenter,
} from "@bac/content";
import {
  canStand,
  createGame,
  spawnEntity,
  step,
  submitCommand,
  walkable,
} from "@bac/simulation";

function riverArena() {
  const state = createGame(55);
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  for (let y = 10; y <= 26; y++) {
    for (let x = 10; x <= 28; x++) {
      const idx = y * state.map.width + x;
      state.map.terrain[idx] =
        x >= 18 && x <= 19 ? TERRAIN_WATER : TERRAIN_OPEN;
      if (state.map.elevation) state.map.elevation[idx] = 0;
    }
  }
  return state;
}

describe("Pontoon ground/naval pathfinding & dynamic replanning (#684)", () => {
  it("blocks ground units while building, allows crossing once active, and blocks ships", () => {
    const state = riverArena();
    state.pontoons = [
      {
        id: 1,
        owner: 0,
        tiles: [
          { tileX: 18, tileY: 18 },
          { tileX: 19, tileY: 18 },
        ],
        nearBank: { tileX: 17, tileY: 18 },
        farBank: { tileX: 20, tileY: 18 },
        status: "building",
        progress: 10,
        buildTicks: PONTOON_BUILD_TICKS,
        health: PONTOON_HEALTH,
        maxHealth: PONTOON_HEALTH,
        builderId: 99,
      },
    ];
    expect(walkable(state, 18, 18)).toBe(false);
    expect(canStand(state, "water", 18, 18)).toBe(true);

    state.pontoons[0]!.status = "active";
    state.pontoonVersion = 1;
    expect(walkable(state, 18, 18)).toBe(true);
    expect(walkable(state, 19, 18)).toBe(true);
    expect(canStand(state, "water", 18, 18)).toBe(false);

    const tank = spawnEntity(state, "tank", 0, tileCenter(16, 18));
    submitCommand(state, {
      type: "move",
      playerId: 0,
      tick: state.tick,
      entityIds: [tank.id],
      destination: tileCenter(21, 18),
    });
    step(state);
    for (let t = 0; t < 160 && tank.order.type === "move"; t++) step(state);
    expect(tank.order.type).toBe("idle");
    expect(tank.x).toBeGreaterThan(20 * 1000);
  });

  it("replans in-flight units when a pontoon completes or is removed", () => {
    const state = riverArena();
    // Seal river north/south at y=10..26 except at y=18 once pontoon finishes
    for (let y = 0; y < state.map.height; y++) {
      state.map.terrain[y * state.map.width + 18] = TERRAIN_WATER;
      state.map.terrain[y * state.map.width + 19] = TERRAIN_WATER;
    }
    const unit = spawnEntity(state, "soldier", 0, tileCenter(15, 18));
    // Initially unreachable
    submitCommand(state, {
      type: "move",
      playerId: 0,
      tick: state.tick,
      entityIds: [unit.id],
      destination: tileCenter(21, 18),
    });
    step(state);
    expect(unit.order.type).toBe("idle");

    // Complete pontoon, start move, then destroy pontoon mid-crossing
    state.pontoons = [
      {
        id: 1,
        owner: 0,
        tiles: [
          { tileX: 18, tileY: 18 },
          { tileX: 19, tileY: 18 },
        ],
        nearBank: { tileX: 17, tileY: 18 },
        farBank: { tileX: 20, tileY: 18 },
        status: "active",
        progress: PONTOON_BUILD_TICKS,
        buildTicks: PONTOON_BUILD_TICKS,
        health: PONTOON_HEALTH,
        maxHealth: PONTOON_HEALTH,
        builderId: 99,
      },
    ];
    state.pontoonVersion = 1;
    submitCommand(state, {
      type: "move",
      playerId: 0,
      tick: state.tick,
      entityIds: [unit.id],
      destination: tileCenter(21, 18),
    });
    for (let t = 0; t < 10; t++) step(state);
    expect(unit.order.type).toBe("move");

    // Remove pontoon -> unit replans and stops cleanly instead of walking onto water
    state.pontoons = [];
    state.pontoonVersion = 2;
    step(state);
    expect(unit.order.type).toBe("idle");
  });
});
