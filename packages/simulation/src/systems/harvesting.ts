import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import {
  cargoCapacity,
  FOOTPRINT,
  HARVEST_AMOUNT,
  HARVEST_TICKS,
} from "@bac/content";
import { headquarters } from "../entities";
import { setOrder } from "../orders";
import { distance } from "../geometry";
import { event } from "../events";
import { move, moveIntoArea } from "./movement";
import { isBuilding } from "../buildings/occupancy";

/** Harvesters within this distance of the headquarters' center unload. */
const DELIVERY_RANGE = 2600;

/**
 * Whether a Harvester can unload: within DELIVERY_RANGE, or standing on a
 * tile beside the headquarters footprint, corners included. Pathing toward
 * the headquarters can end on a diagonal corner tile (about 2828 from the
 * center), which the range alone misses, so Harvesters arriving there used
 * to wait forever (#88).
 *
 * "Beside" is measured from the Harvester's center to the footprint's edge,
 * at most one tile. A Harvester pressed against a unit on the next tile
 * stays outside that reach, so cargo never jumps across an occupied gap.
 */
function canDeliver(entity: Point, hq: Entity): boolean {
  if (distance(entity, hq) <= DELIVERY_RANGE) return true;
  if (!isBuilding(hq)) return false;
  const halfWidth = (FOOTPRINT[hq.kind] + 0.5) * TILE;
  const gapX = Math.max(0, Math.abs(entity.x - hq.x) - halfWidth);
  const gapY = Math.max(0, Math.abs(entity.y - hq.y) - halfWidth);
  return Math.hypot(gapX, gapY) <= TILE;
}

function deliver(state: GameState, entity: Entity, hq: Entity): boolean {
  if (!canDeliver(entity, hq)) {
    moveIntoArea(state, entity, `unload:${hq.id}`, (point) =>
      canDeliver(point, hq),
    );
    return false;
  }
  const amount = entity.cargo;
  state.players[entity.owner].credits += amount;
  state.players[entity.owner].gathered += amount;
  entity.cargo = 0;
  entity.pathGoal = "";
  event(
    state,
    { type: "delivered", amount, receiverKind: hq.kind },
    entity,
    hq,
  );
  return true;
}

export function harvesting(state: GameState, entity: Entity): void {
  const order = entity.order;
  if (order.type !== "harvest" && order.type !== "return-cargo") return;
  const hq = headquarters(state, entity.owner);
  if (!hq) return;
  if (order.type === "return-cargo") {
    if (hq.health > 0 && entity.cargo > 0 && !deliver(state, entity, hq))
      return;
    setOrder(entity, { type: "harvest", depositId: order.depositId });
    return;
  }
  let deposit = state.map.deposits.find(
    (d) => d.id === order.depositId && d.amount > 0,
  );
  if (!deposit) {
    deposit = state.map.deposits
      .filter((d) => d.amount > 0)
      .sort(
        (a, b) => distance(a, entity) - distance(b, entity) || a.id - b.id,
      )[0];
    order.depositId = deposit?.id ?? null;
  }
  const capacity = cargoCapacity(entity.kind);
  if (entity.cargo >= capacity || (!deposit && entity.cargo > 0)) {
    deliver(state, entity, hq);
    return;
  }
  if (!deposit) return;
  if (distance(entity, deposit) <= 1000) {
    entity.path = [];
    entity.harvestProgress++;
    if (entity.harvestProgress >= HARVEST_TICKS) {
      const amount = Math.min(
        HARVEST_AMOUNT,
        deposit.amount,
        capacity - entity.cargo,
      );
      entity.cargo += amount;
      deposit.amount -= amount;
      entity.harvestProgress = 0;
      event(state, "crystal-pickup", entity, deposit);
    }
  } else move(state, entity, deposit);
}
