import { type Entity, type GameState, type Point } from "@bac/shared";
import {
  TERRITORY,
  type TerritoryRules,
  cargoCapacity,
  crystalCreditValue,
  DEFINITIONS,
  depositTierOf,
  HARVEST_AMOUNT,
  HARVEST_TICKS,
  isHarvester,
} from "@bac/content";
import { headquarters } from "../entities";
import { event } from "../events";
import { setOrder } from "../orders";
import { distance } from "../geometry";
import { moveIntoArea } from "./movement";
import { deliverCargo } from "./crystal-delivery";
import { depositKnownOpenTo, depositOpenTo } from "./territory";
import { canMine, nextHarvestDeposit } from "./harvest-target";

export { canMine };

/**
 * Another Harvester of the same side that this one stands on top of, if one
 * with a lower id does. Harvesters pass through each other, so two sent to
 * the same field would otherwise pick the same nearest side and mine stacked
 * on one point, drawn as one, and with every attacker's choice between them
 * a tie (#288). The lower id keeps the spot; the other moves to a free side.
 */
function stackedOn(state: GameState, entity: Entity): Entity | undefined {
  const reach = 2 * DEFINITIONS[entity.kind].radius;
  return state.entities.find(
    (e) =>
      e.id < entity.id &&
      e.owner === entity.owner &&
      e.health > 0 &&
      isHarvester(e.kind) &&
      distance(e, entity) < reach,
  );
}

/**
 * Whether another Harvester of the same side stands at `point`, measured by
 * distance rather than by tile: a position exactly on a tile edge rounds to
 * one tile for one side and to the other for its half-turn twin (#343).
 */
function takenBy(state: GameState, entity: Entity): (point: Point) => boolean {
  const reach = 2 * DEFINITIONS[entity.kind].radius;
  const others = state.entities.filter(
    (e) =>
      e.id !== entity.id &&
      e.owner === entity.owner &&
      e.health > 0 &&
      isHarvester(e.kind),
  );
  return (point) => others.some((e) => distance(e, point) < reach);
}

/**
 * Credit value of the crystals currently carried by `entity`.
 * Legacy snapshots without `cargoValue` default to 1 credit per crystal (`cargo`).
 */
export function carriedCreditValue(
  entity: Pick<Entity, "cargo" | "cargoValue">,
): number {
  return entity.cargoValue ?? entity.cargo;
}

export function harvesting(
  state: GameState,
  entity: Entity,
  territory: TerritoryRules = TERRITORY,
): void {
  const order = entity.order;
  if (order.type !== "harvest" && order.type !== "return-cargo") return;
  if (order.type === "return-cargo") {
    const hq = headquarters(state, entity.owner);
    if (
      hq &&
      hq.health > 0 &&
      entity.cargo > 0 &&
      !deliverCargo(state, entity, order)
    )
      return;
    setOrder(entity, { type: "harvest", depositId: order.depositId });
    return;
  }
  // Finish a committed partial-load delivery before choosing another field.
  // The delivery destination and route already survive snapshots.
  const capacity = cargoCapacity(entity.kind);
  if (entity.cargo >= capacity || (entity.cargo > 0 && order.delivery)) {
    deliverCargo(state, entity, order);
    return;
  }
  // Unseen ownership cannot steer a remote route. Once explored, avoid enemy
  // ground; the real pickup rule below still applies before discovery.
  const open = (d: (typeof state.map.deposits)[number]) =>
    d.amount > 0 && depositKnownOpenTo(state, entity.owner, d, territory);
  let deposit = state.map.deposits.find(
    (d) => d.id === order.depositId && open(d),
  );
  if (!deposit) {
    // Salvage piles are only collected on an explicit order.
    deposit = nextHarvestDeposit(
      state,
      entity,
      state.map.deposits.filter((d) => !d.salvage && open(d)),
    );
    order.depositId = deposit?.id ?? null;
  }
  if (!deposit && entity.cargo > 0) {
    deliverCargo(state, entity, order);
    return;
  }
  if (!deposit) return;
  const field = deposit;
  if (canMine(entity, field) && !stackedOn(state, entity)) {
    if (entity.movement) entity.movement.path = [];
    if (!depositOpenTo(state, entity.owner, field, territory)) {
      entity.harvestProgress = 0;
      return;
    }
    entity.harvestProgress++;
    if (entity.harvestProgress >= HARVEST_TICKS) {
      const amount = Math.min(
        HARVEST_AMOUNT,
        deposit.amount,
        capacity - entity.cargo,
      );
      const prevValue = carriedCreditValue(entity);
      let earned: number;
      if (deposit.creditValue !== undefined) {
        const remaining = deposit.amount - amount;
        earned =
          remaining <= 0
            ? deposit.creditValue
            : Math.max(
                Math.floor((deposit.creditValue * amount) / deposit.amount),
                deposit.creditValue - crystalCreditValue(remaining, "rich"),
              );
        deposit.creditValue -= earned;
      } else {
        earned = crystalCreditValue(amount, depositTierOf(deposit));
      }
      entity.cargo += amount;
      entity.cargoValue = prevValue + earned;
      deposit.amount -= amount;
      entity.harvestProgress = 0;
      event(state, "crystal-pickup", entity, deposit);
    }
  }
  // A mining goal in #284's movement-goal contract (#288): walk to the
  // nearest tile it can mine from, on whichever side it approaches, that no
  // other Harvester of its side stands on.
  else {
    const taken = takenBy(state, entity);
    const result = moveIntoArea(
      state,
      entity,
      `mine:${field.id}`,
      (point) => canMine(point, field) && !taken(point),
    );
    if (result === "unreachable") {
      // A once-reachable field may have been cut off. Leave ordinary traffic
      // ("blocked") to movement, but recover from a disconnected target.
      const next = nextHarvestDeposit(
        state,
        entity,
        state.map.deposits.filter(
          (candidate) =>
            candidate.id !== field.id && !candidate.salvage && open(candidate),
        ),
      );
      order.depositId = next?.id ?? null;
      entity.harvestProgress = 0;
      if (!next && entity.cargo > 0) deliverCargo(state, entity, order);
    }
  }
}
