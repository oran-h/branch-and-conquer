import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import { rallyCategoryOf, SCATTER_DISTANCE, tileCenter } from "@bac/content";
import { isGroundUnit, tileOf } from "../buildings/occupancy";
import { setOrder } from "../orders";
import { mirroredFor, walkable } from "../pathfinding";
import { isEntrenched } from "./trenches";

/**
 * Scatter (#756): a manual command that spreads the selected infantry apart,
 * each unit on its own plain move order away from the group's center, with
 * no destination click. Counterplay to splash damage and Tank crushing.
 *
 * Only infantry in the rally sense scatters (`rallyCategoryOf`:
 * Sentinels, Medics, the Attack Dog, ...). Entrenched infantry stays: the
 * command must not pull it out of its protection. Units in transports,
 * garrisons, tunnels or the cable car are not orderable surface entities,
 * so the ordinary command rules already exclude them.
 */

/** Whether `entity` is infantry a Scatter order may move right now. */
export function canScatter(
  state: Readonly<GameState>,
  entity: Entity,
): boolean {
  return (
    entity.health > 0 &&
    !entity.tunnel &&
    entity.movement !== undefined &&
    rallyCategoryOf(entity.kind) === "infantry" &&
    !isEntrenched(state, entity)
  );
}

/**
 * Directions for a unit with no direction of its own (alone, or standing
 * exactly on the group's center), fixed by entity id so the outcome never
 * depends on selection order (#756).
 */
const TIE_BREAK: readonly (readonly [number, number])[] = [
  [1, 0],
  [Math.SQRT1_2, Math.SQRT1_2],
  [0, 1],
  [-Math.SQRT1_2, Math.SQRT1_2],
  [-1, 0],
  [-Math.SQRT1_2, -Math.SQRT1_2],
  [0, -1],
  [Math.SQRT1_2, -Math.SQRT1_2],
];

/**
 * The free standable tile nearest `ideal` that `unit` may scatter to:
 * within SCATTER_DISTANCE of the unit's own position, not its current
 * tile, not reserved. Candidates are ordered by distance to `ideal`, ties
 * in row-major order, reversed for the mirrored player (#343). Returns
 * nothing when every candidate is taken or unwalkable.
 */
function scatterTile(
  state: GameState,
  unit: Entity,
  ideal: Point,
  reserved: ReadonlySet<number>,
): { tileX: number; tileY: number } | undefined {
  const { width, height } = state.map;
  const home = tileOf(unit);
  const reach = Math.ceil(SCATTER_DISTANCE / TILE);
  const candidates: { tileX: number; tileY: number; toIdeal: number }[] = [];
  for (let tileY = home.tileY - reach; tileY <= home.tileY + reach; tileY++)
    for (let tileX = home.tileX - reach; tileX <= home.tileX + reach; tileX++) {
      if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) continue;
      if (tileX === home.tileX && tileY === home.tileY) continue;
      if (reserved.has(tileY * width + tileX)) continue;
      const center = tileCenter(tileX, tileY);
      // The bound is the unit's own displacement, not a group measure.
      if (Math.hypot(center.x - unit.x, center.y - unit.y) > SCATTER_DISTANCE)
        continue;
      if (!walkable(state, tileX, tileY, unit)) continue;
      candidates.push({
        tileX,
        tileY,
        toIdeal: Math.hypot(center.x - ideal.x, center.y - ideal.y),
      });
    }
  const flip = mirroredFor(unit) ? -1 : 1;
  candidates.sort(
    (a, b) =>
      a.toIdeal - b.toIdeal ||
      flip * (a.tileY - b.tileY) ||
      flip * (a.tileX - b.tileX),
  );
  return candidates[0];
}

/**
 * Gives each eligible unit among `selected` its own move order away from
 * the eligible units' center: at most SCATTER_DISTANCE from where it
 * stands, on a standable tile no other scattering unit was assigned and no
 * standing unit occupies. A unit with no legal tile keeps its current
 * order. Units are processed by ascending id, so the outcome is
 * deterministic for both players and across snapshots.
 */
export function applyScatter(state: GameState, selected: Entity[]): void {
  const movers = selected
    .filter((unit) => canScatter(state, unit))
    .sort((a, b) => a.id - b.id);
  if (!movers.length) return;
  const center = {
    x: movers.reduce((sum, unit) => sum + unit.x, 0) / movers.length,
    y: movers.reduce((sum, unit) => sum + unit.y, 0) / movers.length,
  };
  const { width } = state.map;
  // Tiles under units that are not scattering stay occupied; scattering
  // units leave theirs, and movement spacing resolves any brief overlap.
  const scattering = new Set(movers.map((unit) => unit.id));
  const reserved = new Set<number>();
  for (const other of state.entities) {
    if (!isGroundUnit(other) || other.health <= 0 || scattering.has(other.id))
      continue;
    const tile = tileOf(other);
    reserved.add(tile.tileY * width + tile.tileX);
  }
  for (const unit of movers) {
    const away = { x: unit.x - center.x, y: unit.y - center.y };
    const length = Math.hypot(away.x, away.y);
    const [dx, dy] = length
      ? [away.x / length, away.y / length]
      : TIE_BREAK[unit.id % TIE_BREAK.length]!;
    const ideal = {
      x: unit.x + dx * SCATTER_DISTANCE,
      y: unit.y + dy * SCATTER_DISTANCE,
    };
    const tile = scatterTile(state, unit, ideal, reserved);
    if (!tile) continue; // no legal destination: keeps its current order
    reserved.add(tile.tileY * width + tile.tileX);
    // A new order is the player's decision, like move or stop (#273).
    unit.lastAttackerId = null;
    unit.lastAttackedTick = -1;
    setOrder(unit, {
      type: "move",
      destination: tileCenter(tile.tileX, tile.tileY),
    });
  }
}
