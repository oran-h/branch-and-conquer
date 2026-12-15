import { DEFINITIONS, tileCenter } from "@bac/content";
import type {
  CommandResult,
  Entity,
  GameState,
  PlayerId,
  Point,
} from "@bac/shared";
import { isGroundUnit } from "../buildings/occupancy";
import { distance } from "../geometry";
import { canStand } from "../pathfinding";

/** Admission data only; this does not define how neutral structures are stored. */
export interface GarrisonSeats {
  owner: PlayerId | null;
  capacity: number;
  occupants: readonly Entity[];
}

/** Authoritative check: recheck at arrival, not just when an order is issued. */
export function garrisonAdmission(
  state: Readonly<GameState>,
  seats: GarrisonSeats,
  player: PlayerId,
  ids: unknown,
): CommandResult {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200)
    return { ok: false, reason: "Select your Sentinels." };
  const unique = new Set<number>();
  for (const id of ids) {
    const unit = state.entities.find((entity) => entity.id === id);
    if (
      !Number.isSafeInteger(id) ||
      unique.has(id) ||
      !unit ||
      unit.owner !== player ||
      unit.health <= 0 ||
      unit.kind !== "soldier" ||
      unit.tunnel ||
      seats.occupants.some((occupant) => occupant.id === id)
    )
      return { ok: false, reason: "Select your living surface Sentinels." };
    unique.add(id);
  }
  if (seats.owner !== null && seats.owner !== player)
    return { ok: false, reason: "This building is occupied by the enemy." };
  if (seats.occupants.length + ids.length > seats.capacity)
    return { ok: false, reason: "Not enough room in this building." };
  return { ok: true };
}

export interface GarrisonExit {
  entityId: number;
  destination: Point;
}

/**
 * Plan voluntary exits without changing either the field or the occupants.
 * The caller supplies actual doorway tiles, not an expanding teleport search.
 * Blocked occupants stay inside. Apply the result immediately, or replan if the
 * world changes. This is an authoritative query, not a public UI refusal check.
 */
export function planGarrisonExits(
  state: GameState,
  occupants: readonly Entity[],
  doorways: readonly { tileX: number; tileY: number }[],
): GarrisonExit[] {
  const tiles = doorways
    .filter(
      ({ tileX, tileY }) =>
        Number.isSafeInteger(tileX) && Number.isSafeInteger(tileY),
    )
    .sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX);
  const placed: { unit: Entity; destination: Point }[] = [];
  const seen = new Set<number>();
  for (const unit of [...occupants].sort((a, b) => a.id - b.id)) {
    if (
      unit.health <= 0 ||
      unit.kind !== "soldier" ||
      unit.tunnel ||
      seen.has(unit.id)
    )
      continue;
    seen.add(unit.id);
    for (const { tileX, tileY } of tiles) {
      if (!canStand(state, "ground", tileX, tileY, unit)) continue;
      const destination = tileCenter(tileX, tileY);
      const radius = DEFINITIONS[unit.kind].radius;
      const blocked =
        state.entities.some(
          (other) =>
            other.health > 0 &&
            isGroundUnit(other) &&
            distance(other, destination) <
              radius + DEFINITIONS[other.kind].radius,
        ) ||
        placed.some(
          (other) =>
            distance(other.destination, destination) <
            radius + DEFINITIONS[other.unit.kind].radius,
        );
      if (blocked) continue;
      placed.push({ unit, destination });
      break;
    }
  }
  return placed.map(({ unit, destination }) => ({
    entityId: unit.id,
    destination,
  }));
}
