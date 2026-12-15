import type {
  Entity,
  GameState,
  Point,
  Production,
  UnitKind,
} from "@bac/shared";
import { DEFINITIONS, UPGRADES, domainOf, tileCenter } from "@bac/content";
import { distance } from "../geometry";
import { spawnEntity } from "../entities";
import { event } from "../events";
import { setOrder } from "../orders";
import { canStand } from "../pathfinding";
import { portExitTiles, productionExitTiles } from "./spawn-perimeter";
import { isGroundUnit, tileOf } from "../buildings/occupancy";
import { isAirborne } from "../targeting";
import { rallyPosition } from "./rally-formation";
import { researchComplete } from "../research";
import { enqueueProduction } from "./production-queue";

/** Duration for a job starting now, shared with production previews. */
export function productionDuration(
  state: Readonly<GameState>,
  producer: Pick<Entity, "kind" | "owner"> | undefined,
  kind: UnitKind,
  base = DEFINITIONS[kind].buildTicks,
): number {
  if (
    producer?.kind !== "headquarters" ||
    !researchComplete(state, producer.owner, "production-efficiency")
  )
    return base;
  const percent = UPGRADES["production-efficiency"].productionDurationPercent!;
  return Math.max(1, Math.ceil((base * percent) / 100));
}

/** Older snapshots identify running jobs by progress already made. */
export function productionHasStarted(item: Production): boolean {
  return item.started ?? item.remaining < item.total;
}

/**
 * Credits returned for cancelling a queued unit (#89), from the price the
 * order was actually charged (harvest units can cost more, #278).
 *
 * - Still being built: the unbuilt share of that price, as before.
 * - Finished but waiting at a blocked exit: the full price. The unit is paid
 *   for and was never delivered, so the player has received nothing for it;
 *   a proportional refund would make it worth 0, less than any unit still in
 *   production.
 *
 * The full refund only returns what was paid, so building, blocking the exit
 * and cancelling can never gain credits. It is the shared simulation rule, so
 * the player and the computer opponent are refunded alike.
 */
export function productionRefund(item: Production): number {
  if (item.remaining <= 0) return item.price;
  return Math.floor((item.price * item.remaining) / item.total);
}

/**
 * Trains the first unit in the queue of a headquarters or a port. A unit
 * appears on a free tile next to its producer that it can stand on: a ship
 * on a water tile beside a port, anything else on the ground around the
 * headquarters.
 */
export function production(state: GameState, hq: Entity): void {
  if (hq.health > 0 && hq.repeat && hq.queue.length === 0)
    enqueueProduction(state, hq, hq.repeat, true);
  const item = hq.queue[0];
  if (!item) return;
  if (!productionHasStarted(item)) {
    item.total = productionDuration(state, hq, item.kind, item.total);
    item.remaining = item.total;
  }
  item.started = true;
  item.remaining = Math.max(0, item.remaining - 1);
  if (item.remaining > 0) return;
  let position: Point | undefined;
  // A combat flyer takes off from the tile in front of the headquarters
  // whatever stands there, so a crowded exit never holds it back. An
  // interceptor (the Anti-Tank Drone) keeps main's rule and waits for a free
  // ground exit, as its own tests require.
  const domain = domainOf(item.kind);
  const exits =
    hq.kind === "port" ? portExitTiles(hq) : productionExitTiles(hq);
  if (
    hq.kind === "headquarters" &&
    isAirborne(item) &&
    DEFINITIONS[item.kind].behavior !== "intercept"
  ) {
    const { tileX, tileY } = tileOf(hq);
    position = tileCenter(tileX + (hq.owner === 0 ? 2 : -2), tileY);
  }
  if (!position)
    for (const { tileX, tileY } of exits) {
      if (!canStand(state, domain, tileX, tileY)) continue;
      const candidate = tileCenter(tileX, tileY);
      const occupied = state.entities.some(
        (entity) =>
          isGroundUnit(entity) &&
          domainOf(entity.kind) === domain &&
          distance(entity, candidate) <
            DEFINITIONS[entity.kind].radius + DEFINITIONS[item.kind].radius,
      );
      if (!occupied) {
        position = candidate;
        break;
      }
    }
  if (!position) return; // Ready units wait for a free exit; payment is never lost.
  const unit = spawnEntity(state, item.kind, hq.owner, position);
  if (unit.kind === "scout") unit.scoutNavigation = {};
  // Ships have no rally point yet: they stay where they are built.
  if (
    hq.kind === "headquarters" &&
    DEFINITIONS[item.kind].behavior === "combat"
  )
    setOrder(unit, {
      type: "attack-move",
      destination: rallyPosition(state, hq, unit),
    });
  // Unarmed units walk to their rally point: an interceptor, and an
  // Engineer (#142) and a Thief (#830) to their category's point like the
  // foot soldiers. A move, not an attack-move, and never an automatic
  // capture or theft.
  if (
    DEFINITIONS[unit.kind].behavior === "intercept" ||
    (hq.kind === "headquarters" &&
      (DEFINITIONS[unit.kind].behavior === "capture" ||
        DEFINITIONS[unit.kind].behavior === "infiltrate"))
  )
    setOrder(unit, {
      type: "move",
      destination: rallyPosition(state, hq, unit),
    });
  hq.queue.shift();
  state.players[hq.owner].produced++;
  event(state, "produced", unit, unit);
}
