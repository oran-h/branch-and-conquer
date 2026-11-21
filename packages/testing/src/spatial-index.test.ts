import { describe, expect, it } from "vitest";
import { TILE, type GameState } from "@bac/shared";
import { tileCenter } from "@bac/content";
import { createGame, spawnEntity } from "@bac/simulation";
import { structureAt } from "../../simulation/src/buildings/occupancy";
import { move } from "../../simulation/src/systems/movement";
import { updateInterceptor } from "../../simulation/src/systems/interceptor";
import {
  entitiesNear,
  withSpatialIndex,
} from "../../simulation/src/spatial-index";
import { advance } from "./index";

// The tick-by-tick hashes in crowd-equivalence.test.ts show that results do
// not change. These cases pin the index itself, where a stale entry could hide
// behind the search margin of a single scenario (#260).
describe("per-tick spatial index (#260)", () => {
  const near = (state: GameState, x: number, y: number) =>
    (entitiesNear(state, x, y, 0) ?? []).map((e) => e.id);

  /** Open, level ground, so units walk straight wherever the test sends them. */
  const flatField = (): GameState => {
    const state = createGame();
    state.map.terrain.fill(0);
    delete state.map.elevation;
    return state;
  };

  it("follows units that move into another tile during the tick", () => {
    const state = flatField();
    const units = Array.from({ length: 12 }, (_, i) =>
      spawnEntity(state, "soldier", 0, tileCenter(10 + i, 6)),
    );
    withSpatialIndex(state, () => {
      for (let tick = 0; tick < 40; tick++)
        for (const unit of units) {
          move(state, unit, tileCenter(10 + units.indexOf(unit), 12));
          // A zero-reach query looks only at the unit's current tile.
          expect(near(state, unit.x, unit.y)).toContain(unit.id);
        }
    });
    // Each unit crossed at least one tile boundary while the index was active.
    for (const unit of units)
      expect(Math.floor(unit.y / TILE)).toBeGreaterThan(6);
  });

  it("follows aircraft and drones, which fly instead of walking", () => {
    const state = flatField();
    const aircraft = spawnEntity(state, "aircraft", 0, tileCenter(10, 6));
    const drone = spawnEntity(state, "anti-tank-drone", 0, tileCenter(12, 6));
    drone.order = { type: "move", destination: tileCenter(12, 16) };
    withSpatialIndex(state, () => {
      for (let tick = 0; tick < 40; tick++) {
        move(state, aircraft, tileCenter(10, 16));
        updateInterceptor(state, drone);
        for (const unit of [aircraft, drone])
          expect(near(state, unit.x, unit.y)).toContain(unit.id);
      }
    });
    for (const unit of [aircraft, drone])
      expect(Math.floor(unit.y / TILE)).toBeGreaterThan(8);
  });

  it("sees units spawned and removed while it is active", () => {
    const state = createGame();
    withSpatialIndex(state, () => {
      const recruit = spawnEntity(state, "tank", 0, tileCenter(20, 20));
      expect(near(state, recruit.x, recruit.y)).toContain(recruit.id);
      state.entities = state.entities.filter((e) => e !== recruit);
      expect(near(state, recruit.x, recruit.y)).not.toContain(recruit.id);
    });
  });

  it("finds the same building on every tile as a full scan", () => {
    const state = createGame(77);
    advance(state, 2500, [0, 1]);
    // A turret inside the blue headquarters' 3×3 footprint: where footprints
    // overlap, the scan returns the earlier entity, the headquarters.
    spawnEntity(state, "turret", 0, tileCenter(6, 13));
    const scan = (x: number, y: number) => structureAt(state, x, y)?.id;
    const expected: (number | undefined)[] = [];
    for (let y = -1; y <= state.map.height; y++)
      for (let x = -1; x <= state.map.width; x++) expected.push(scan(x, y));
    const indexed: (number | undefined)[] = [];
    withSpatialIndex(state, () => {
      for (let y = -1; y <= state.map.height; y++)
        for (let x = -1; x <= state.map.width; x++) indexed.push(scan(x, y));
    });
    expect(indexed).toEqual(expected);
    expect(expected.filter((id) => id !== undefined).length).toBeGreaterThan(0);
  });
});
