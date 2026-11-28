import type { Entity, GameState } from "@bac/shared";
import {
  TERRITORY,
  type TerritoryRules,
  cargoCapacity,
  crystalCreditValue,
  depositTierOf,
  HARVEST_AMOUNT,
  HARVEST_TICKS,
} from "@bac/content";
import { headquarters } from "../entities";
import { event } from "../events";
import { setOrder } from "../orders";
import { distance } from "../geometry";
import { move } from "./movement";
import { deliverCargo } from "./crystal-delivery";
import { depositKnownOpenTo, depositOpenTo } from "./territory";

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
  // Unseen ownership cannot steer a remote route. Once explored, avoid enemy
  // ground; the real pickup rule below still applies before discovery.
  const open = (d: (typeof state.map.deposits)[number]) =>
    d.amount > 0 && depositKnownOpenTo(state, entity.owner, d, territory);
  let deposit = state.map.deposits.find(
    (d) => d.id === order.depositId && open(d),
  );
  if (!deposit) {
    // Salvage piles are only collected on an explicit order.
    deposit = state.map.deposits
      .filter((d) => !d.salvage && open(d))
      .sort(
        (a, b) => distance(a, entity) - distance(b, entity) || a.id - b.id,
      )[0];
    order.depositId = deposit?.id ?? null;
  }
  const capacity = cargoCapacity(entity.kind);
  if (entity.cargo >= capacity || (!deposit && entity.cargo > 0)) {
    deliverCargo(state, entity, order);
    return;
  }
  if (!deposit) return;
  if (distance(entity, deposit) <= 1000) {
    if (entity.movement) entity.movement.path = [];
    if (!depositOpenTo(state, entity.owner, deposit, territory)) {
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
  } else move(state, entity, deposit);
}
