import {
  TICKS_PER_SECOND,
  TILE,
  type Entity,
  type GameState,
  type Point,
} from "@bac/shared";
import { distance } from "../geometry";
import { findPathToNearest } from "../pathfinding";

type Deposit = GameState["map"]["deposits"][number];
const NO_REACHABLE_FIELD = "harvest:none";

/**
 * Whether a Harvester can mine a deposit: its center within one tile of the
 * deposit's center on both axes, so from any of the eight tiles around it,
 * diagonals included (#288). The deposit's own tile is solid, so a Harvester
 * stands beside it. The old reach, 1000 from the center, covered the four
 * straight neighbors but not the diagonal ones (about 1414 away), which a
 * Harvester sharing a field or arriving round a corner often stands on.
 * A straight approach starts mining at the same distance as before.
 */
export function canMine(entity: Point, deposit: Point): boolean {
  return (
    Math.abs(entity.x - deposit.x) <= TILE &&
    Math.abs(entity.y - deposit.y) <= TILE
  );
}

/** Tile indices of the eight tiles around a deposit, the ones `canMine` accepts. */
function miningTiles(state: GameState, deposit: Point): number[] {
  const { width, height } = state.map;
  const x = Math.floor(deposit.x / TILE),
    y = Math.floor(deposit.y / TILE);
  const tiles: number[] = [];
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const tx = x + dx,
        ty = y + dy;
      if ((dx || dy) && tx >= 0 && ty >= 0 && tx < width && ty < height)
        tiles.push(ty * width + tx);
    }
  return tiles;
}

/**
 * Keep the existing distance/ID preference, but skip disconnected fields.
 * Ignore moving units here: traffic is not a permanently unreachable field.
 * An empty search retries once a second, using saved route state rather than
 * an unsaved cache, so new routes/fields can become available after a wait.
 */
export function nextHarvestDeposit(
  state: GameState,
  entity: Entity,
  candidates: readonly Deposit[],
): Deposit | undefined {
  const route = entity.movement;
  if (!route) return undefined;
  if (
    route.pathGoal === NO_REACHABLE_FIELD &&
    (state.tick + entity.id) % TICKS_PER_SECOND !== 0
  )
    return undefined;
  for (const deposit of [...candidates].sort(
    (a, b) => distance(a, entity) - distance(b, entity) || a.id - b.id,
  )) {
    // Reachable means some tile it can mine from (`canMine`) is reachable:
    // the deposit's own tile is solid (#288), so the field has up to eight
    // sides, and the one nearest its center may be walled in while another
    // is open. The same area the Harvester then walks into; units ignored.
    const reachable =
      canMine(entity, deposit) ||
      findPathToNearest(
        state,
        entity,
        miningTiles(state, deposit),
        undefined,
        "ground",
        entity,
      ).length > 0;
    if (reachable) {
      route.path = [];
      route.pathGoal = "";
      route.blockedTicks = 0;
      return deposit;
    }
  }
  route.path = [];
  route.pathGoal = NO_REACHABLE_FIELD;
  route.blockedTicks = 0;
  return undefined;
}
