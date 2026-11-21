import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { distance } from "../geometry";
import { relocated } from "../spatial-index";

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
): boolean {
  entity.path = [];
  const length = distance(entity, destination);
  if (length < ARRIVAL) return true;
  const speed = Math.min(DEFINITIONS[entity.kind].speed, length);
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
  const fromX = entity.x,
    fromY = entity.y;
  entity.x = Math.max(0, Math.min(state.map.width * TILE - 1, x));
  entity.y = Math.max(0, Math.min(state.map.height * TILE - 1, y));
  relocated(state, entity, fromX, fromY);
  return distance(entity, destination) < ARRIVAL;
}
