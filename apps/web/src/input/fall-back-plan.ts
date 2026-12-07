import { canMove, DEFINITIONS, domainOf, tileCenter } from "@bac/content";
import {
  TILE,
  type Entity,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import {
  canStand,
  distance,
  findPathToNearest,
  headquarters,
  isGroundUnit,
  mirroredFor,
  tileOf,
} from "@bac/simulation";

const FALL_BACK_DISTANCE = 8 * TILE;
const DESTINATION_SEARCH_TILES = 2;

export function canFallBack(unit: Entity, owner: PlayerId): boolean {
  return (
    unit.owner === owner &&
    unit.health > 0 &&
    isGroundUnit(unit) &&
    canMove(unit.kind) &&
    domainOf(unit.kind) === "ground" &&
    DEFINITIONS[unit.kind].behavior === "combat"
  );
}

type ReservedSpot = Point & { radius: number };

/** Plans ordinary single-unit moves from the player's observation. */
export function planFallBack(
  state: GameState,
  owner: PlayerId,
  selected: readonly Entity[],
) {
  const home = headquarters(state, owner);
  const units = selected
    .filter((unit) => canFallBack(unit, owner))
    .sort((a, b) => a.id - b.id);
  const orders: { type: "move"; entityIds: [number]; destination: Point }[] =
    [];
  if (!home || home.health <= 0) return orders;

  const { width } = state.map;
  const occupants = state.entities.filter(
    (unit) =>
      unit.health > 0 && isGroundUnit(unit) && domainOf(unit.kind) === "ground",
  );
  const reserved: ReservedSpot[] = [];
  for (const unit of units) {
    const remaining = distance(unit, home);
    if (remaining === 0) continue;
    const step = Math.min(1, FALL_BACK_DISTANCE / remaining);
    const ideal = {
      x: unit.x + (home.x - unit.x) * step,
      y: unit.y + (home.y - unit.y) * step,
    };
    const { tileX, tileY } = tileOf(ideal);
    const radius = DEFINITIONS[unit.kind].radius;
    const candidates: { index: number; gap: number }[] = [];
    for (
      let y = tileY - DESTINATION_SEARCH_TILES;
      y <= tileY + DESTINATION_SEARCH_TILES;
      y++
    ) {
      for (
        let x = tileX - DESTINATION_SEARCH_TILES;
        x <= tileX + DESTINATION_SEARCH_TILES;
        x++
      ) {
        if (!canStand(state, "ground", x, y, unit)) continue;
        const point = tileCenter(x, y);
        if (
          distance(point, unit) > FALL_BACK_DISTANCE ||
          distance(point, home) >= remaining ||
          (x === Math.floor(unit.x / TILE) &&
            y === Math.floor(unit.y / TILE)) ||
          occupants.some(
            (other) =>
              other.id !== unit.id &&
              distance(other, point) < radius + DEFINITIONS[other.kind].radius,
          ) ||
          reserved.some((spot) => distance(spot, point) < radius + spot.radius)
        )
          continue;
        candidates.push({ index: y * width + x, gap: distance(point, ideal) });
      }
    }
    const flip = mirroredFor(unit) ? -1 : 1;
    candidates.sort((a, b) => a.gap - b.gap || flip * (a.index - b.index));
    const [preferred, ...alternatives] = candidates;
    if (!preferred) continue;
    const path = findPathToNearest(
      state,
      unit,
      [preferred.index],
      undefined,
      "ground",
      unit,
    );
    const destination =
      path.at(-1) ??
      findPathToNearest(
        state,
        unit,
        alternatives.map(({ index }) => index),
        undefined,
        "ground",
        unit,
      ).at(-1);
    if (!destination) continue;
    orders.push({ type: "move", entityIds: [unit.id], destination });
    reserved.push({ ...destination, radius });
  }
  return orders;
}
