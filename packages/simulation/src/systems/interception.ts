import type { AirstrikeFlight, GameState, Point } from "@bac/shared";
import { TILE } from "@bac/shared";
import { aircraftColumn, DEFINITIONS } from "@bac/content";
import { event } from "../events";
import { pointExplored } from "../observation";
import { distance, other } from "../geometry";
import { effectiveAttackRange } from "../topography";

/**
 * Where an airstrike's plane is `age` ticks after it entered the map, on the
 * integer grid positions use (1,000 units per tile).
 *
 * The plane moves one column per six ticks, so its exact x is a multiple of a
 * third of a unit. Rounding rule, used by the range check and the recorded
 * interception event alike: red's x is the exact x rounded to the nearest
 * unit (a third is never a tie), and blue's x is the mirror of red's at the
 * same age (`map width * TILE - red's x`), so the two sides are exact mirror
 * images. The renderer does not use this: it interpolates the exact column.
 */
export function strikePlanePoint(
  state: GameState,
  strike: AirstrikeFlight,
  age: number,
): Point {
  const red = Math.round(aircraftColumn(0, state.map.width, age) * TILE);
  return {
    x: strike.owner === 0 ? red : state.map.width * TILE - red,
    y: (strike.tileY + 0.5) * TILE,
  };
}

/**
 * Lets the Iron Domes of the player an airstrike is aimed at shoot its plane
 * down. The first finished, living dome (in entity order, so the choice is
 * deterministic) that has the plane in range and is not reloading takes the
 * shot. "In range" is the shared rule every weapon uses
 * (`effectiveAttackRange`): a dome on high ground or an owned vantage point
 * reaches further, and one shooting up at a plane over higher ground less far. One shot destroys the whole plane: the caller records the age it was
 * shot down (`downedAge`), so nothing more is released, while missiles that
 * were already released still land.
 *
 * Like every weapon it needs its target on ground its owner has explored
 * (`canObserve`). The dome's vision covers its base range with a margin, so
 * this only matters on the tick a plane enters range, before exploration is
 * updated, and for the extra reach high ground can give it (as for a Turret).
 *
 * It reuses the dome's `nextAttack`, so a shot at the plane and a shot at an
 * Aircraft share one reload and no new state needs to be saved. An
 * "airstrike-intercepted" event at the plane's position is recorded for the
 * presentation.
 *
 * Returns whether the plane was shot down.
 */
export function shootDownStrikePlane(
  state: GameState,
  strike: AirstrikeFlight,
  age: number,
): boolean {
  const defender = other(strike.owner);
  const plane = strikePlanePoint(state, strike, age);
  if (!pointExplored(state, defender, plane)) return false;
  const { range, cooldown } = DEFINITIONS["iron-dome"].weapon!;
  for (const dome of state.entities) {
    if (
      dome.kind !== "iron-dome" ||
      dome.owner !== defender ||
      dome.health <= 0 ||
      dome.construction > 0 ||
      dome.weapon!.nextAttack > state.tick ||
      distance(dome, plane) > effectiveAttackRange(state, dome, plane, range)
    )
      continue;
    dome.weapon!.nextAttack = state.tick + cooldown;
    dome.facing = Math.atan2(plane.y - dome.y, plane.x - dome.x);
    event(state, "airstrike-intercepted", dome, plane);
    return true;
  }
  return false;
}
