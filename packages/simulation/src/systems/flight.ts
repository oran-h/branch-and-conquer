import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { distance } from "../geometry";

/** Same arrival distance as ground movement, so orders complete alike. */
const ARRIVAL = 160;

/**
 * Moves an aircraft one tick straight toward `destination`. Terrain,
 * structures and ground units do not affect it; only the map edge does. It
 * never uses a path. Returns true once the aircraft has arrived.
 */
export function fly(
  state: GameState,
  entity: Entity,
  destination: Point,
  exact = false,
): boolean {
  const movement = DEFINITIONS[entity.kind].movement;
  if (!movement || !entity.movement) return false;
  entity.movement.path = [];
  const length = distance(entity, destination);
  const arrivalDistance = exact ? 1 : ARRIVAL;
  if (length < arrivalDistance) return true;
  const speed = Math.min(movement.speed, length);
  const x = Math.round(
    entity.x + ((destination.x - entity.x) / length) * speed,
  );
  const y = Math.round(
    entity.y + ((destination.y - entity.y) / length) * speed,
  );
  entity.facing = Math.atan2(
    destination.y - entity.y,
    destination.x - entity.x,
  );
  entity.x = Math.max(0, Math.min(state.map.width * TILE - 1, x));
  entity.y = Math.max(0, Math.min(state.map.height * TILE - 1, y));
  return distance(entity, destination) < arrivalDistance;
}

/**
 * Space kept between two combat flyers (#328), in world units: about where
 * the drawn rotor discs of two helicopters meet, so two of them never look
 * like one. Their hit radius (250) is far smaller than their drawn body.
 */
export const FLYER_SPACING = 1400;
/** How far one tick of separation moves a flyer, so they drift apart smoothly. */
const SEPARATION_STEP = 40;

/**
 * Pushes combat flyers that are closer than `FLYER_SPACING` apart, each half
 * of the way, at most `SEPARATION_STEP` per tick. Runs once a tick after the
 * units have moved. Ground units, buildings and the Anti-Tank Drone (which
 * dives onto its target) are not affected. Pairs are visited in id order and
 * positions stay integers, so the result depends only on the state; two
 * flyers on the very same point part along a direction set by their ids.
 */
export function separateFlyers(state: GameState): void {
  const flyers = state.entities
    .filter(
      (e) =>
        e.health > 0 &&
        DEFINITIONS[e.kind].layer === "air" &&
        // A UAV (#589) flies far above the helicopters.
        !DEFINITIONS[e.kind].highAltitude &&
        DEFINITIONS[e.kind].behavior === "combat",
    )
    .sort((a, b) => a.id - b.id);
  const maxX = state.map.width * TILE - 1,
    maxY = state.map.height * TILE - 1;
  for (let i = 0; i < flyers.length; i++)
    for (let j = i + 1; j < flyers.length; j++) {
      const a = flyers[i]!,
        b = flyers[j]!;
      const gap = distance(a, b);
      if (gap >= FLYER_SPACING) continue;
      // Unit vector from a to b; on the same point, a direction from the ids.
      const angle = (a.id * 7 + b.id * 13) % 360;
      const ux =
        gap > 0 ? (b.x - a.x) / gap : Math.cos((angle * Math.PI) / 180);
      const uy =
        gap > 0 ? (b.y - a.y) / gap : Math.sin((angle * Math.PI) / 180);
      const push = Math.min(SEPARATION_STEP, (FLYER_SPACING - gap) / 2);
      a.x = Math.max(0, Math.min(maxX, Math.round(a.x - ux * push)));
      a.y = Math.max(0, Math.min(maxY, Math.round(a.y - uy * push)));
      b.x = Math.max(0, Math.min(maxX, Math.round(b.x + ux * push)));
      b.y = Math.max(0, Math.min(maxY, Math.round(b.y + uy * push)));
    }
}
