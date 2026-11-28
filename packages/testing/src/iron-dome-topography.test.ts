import { describe, expect, it } from "vitest";
import { DEFINITIONS } from "@bac/content";
import {
  ELEVATION_HIGH_GROUND,
  ELEVATION_PLAIN,
  TILE,
  type AirstrikeFlight,
  type GameState,
} from "@bac/shared";
import { createGame, effectiveAttackRange, spawnEntity } from "@bac/simulation";
import {
  shootDownStrikePlane,
  strikePlanePoint,
} from "../../simulation/src/systems/interception";
import { exploreAll } from "./explore";

/**
 * The Iron Dome's shot at an airstrike's plane uses the same range rule as
 * every other weapon (`effectiveAttackRange`): high ground extends it and
 * shooting up at higher ground shortens it. These tests change only the
 * elevation under the dome and under the plane, on otherwise flat ground, so
 * the shared rule is the only thing that can explain the result.
 */

const RANGE = DEFINITIONS["iron-dome"].weapon!.range;
const STRIKE: AirstrikeFlight = {
  owner: 0,
  headquartersId: 1,
  tileX: 30,
  tileY: 20,
  startTick: 0,
};
/** An age at which the plane is well inside the map. */
const AGE = 200;

/**
 * Red's dome `distance` world units south of the plane, with `domeElevation`
 * under it and `planeElevation` under the plane. Returns whether it shoots.
 */
function shoots(
  distance: number,
  domeElevation: number,
  planeElevation: number,
): boolean {
  const state: GameState = exploreAll(createGame());
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const { width } = state.map;
  state.map.elevation = Array<number>(width * state.map.height).fill(
    ELEVATION_PLAIN,
  );
  const plane = strikePlanePoint(state, STRIKE, AGE);
  const dome = spawnEntity(state, "iron-dome", 1, {
    x: plane.x,
    y: plane.y + distance,
  });
  const tile = (p: { x: number; y: number }) =>
    Math.floor(p.y / TILE) * width + Math.floor(p.x / TILE);
  state.map.elevation[tile(dome)] = domeElevation;
  state.map.elevation[tile(plane)] = planeElevation;
  expect(plane.x).toBeGreaterThan(0);
  expect(plane.x).toBeLessThan(width * TILE);
  return shootDownStrikePlane(state, STRIKE, AGE);
}

describe("the Iron Dome's range against a strike's plane follows the shared range rule", () => {
  it("is the plain base range on level ground", () => {
    expect(shoots(RANGE - 100, ELEVATION_PLAIN, ELEVATION_PLAIN)).toBe(true);
    expect(shoots(RANGE + 100, ELEVATION_PLAIN, ELEVATION_PLAIN)).toBe(false);
  });

  it("reaches further from high ground, by exactly what the rule says", () => {
    const state = createGame();
    // The range the shared rule gives a dome on high ground against plain ground.
    const high = { x: 5000, y: 5000 };
    state.map.elevation = Array<number>(
      state.map.width * state.map.height,
    ).fill(ELEVATION_PLAIN);
    state.map.elevation[
      Math.floor(high.y / TILE) * state.map.width + Math.floor(high.x / TILE)
    ] = ELEVATION_HIGH_GROUND;
    const extended = effectiveAttackRange(
      state,
      { ...high, owner: 1 },
      { x: 9000, y: 9000 },
      RANGE,
    );
    expect(extended).toBeGreaterThan(RANGE);
    // Just beyond the base range and inside the extended one: shot only from high ground.
    const distance = (RANGE + extended) / 2;
    expect(shoots(distance, ELEVATION_HIGH_GROUND, ELEVATION_PLAIN)).toBe(true);
    expect(shoots(distance, ELEVATION_PLAIN, ELEVATION_PLAIN)).toBe(false);
    // Still nothing beyond the extended range.
    expect(shoots(extended + 100, ELEVATION_HIGH_GROUND, ELEVATION_PLAIN)).toBe(
      false,
    );
  });

  it("reaches less far when the plane is over higher ground than the dome", () => {
    const state = createGame();
    state.map.elevation = Array<number>(
      state.map.width * state.map.height,
    ).fill(ELEVATION_PLAIN);
    const uphill = effectiveAttackRange(
      state,
      { x: 5000, y: 5000, owner: 1 },
      { x: 9000, y: 9000 },
      RANGE,
    );
    // Same elevation: the base range. Then the target tile is raised.
    state.map.elevation[
      Math.floor(9000 / TILE) * state.map.width + Math.floor(9000 / TILE)
    ] = ELEVATION_HIGH_GROUND;
    const reduced = effectiveAttackRange(
      state,
      { x: 5000, y: 5000, owner: 1 },
      { x: 9000, y: 9000 },
      RANGE,
    );
    expect(uphill).toBe(RANGE);
    expect(reduced).toBeLessThan(RANGE);
    // Inside the base range but outside the reduced one: no shot uphill.
    const distance = (RANGE + reduced) / 2;
    expect(shoots(distance, ELEVATION_PLAIN, ELEVATION_PLAIN)).toBe(true);
    expect(shoots(distance, ELEVATION_PLAIN, ELEVATION_HIGH_GROUND)).toBe(
      false,
    );
  });
});
