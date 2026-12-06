import { type Entity, type GameState, type Point } from "@bac/shared";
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
import { moveIntoArea } from "./movement";
import { deliverCargo, separateParkedUnload } from "./crystal-delivery";
import { depositKnownOpenTo, depositOpenTo } from "./territory";
import { canMine, nextHarvestDeposit } from "./harvest-target";
import {
  claimedMiningTiles,
  harvesterBodiesOverlap,
  miningTileTaken,
  stackedOnMiningTile,
  tileIndex,
} from "./harvester-slots";

export { canMine };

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
  // No remaining field: keep the valid harvest(null) order, but clear a
  // parked apron nest left by immediate in-range unload (#908).
  if (!deposit) {
    separateParkedUnload(state, entity);
    return;
  }
  const field = deposit;
  // Mine only on an exclusive stand: lower id keeps a shared tile or an
  // overlapping edge body; pass-through still applies while moving (#908 / #226).
  const stacked = stackedOnMiningTile(state, entity, field);
  if (canMine(entity, field) && !stacked) {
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
  // A mining goal in #284's movement-goal contract (#288 / #908): walk to the
  // nearest free mining tile for this deposit.
  else {
    // Drop partial progress when leaving a contested stand so a yielding
    // Harvester is not counted as still mining on the shared tile.
    if (stacked) entity.harvestProgress = 0;
    // Snapshot claims once per tick so path search does not rebuild them
    // at every visited node (that rebuild was the thrash, not path-end itself).
    const claimed = claimedMiningTiles(state, entity, field);
    const edgeStacked =
      stacked !== undefined &&
      tileIndex(state, stacked) !== tileIndex(state, entity);
    // Always repath when stacked (including a stuck mid-path body yield) or
    // when not yet in range. Cross-tile parked body overlap refuses goals that
    // still overlap the lower-id blocker; ordinary approach stays tile-claim
    // only so non-overlapping neighbouring stands keep income (#908 / #226).
    const result = moveIntoArea(
      state,
      entity,
      edgeStacked ? `mine-sep:${field.id}:${stacked.id}` : `mine:${field.id}`,
      (point: Point) =>
        canMine(point, field) &&
        !miningTileTaken(claimed, state, point) &&
        !(
          edgeStacked &&
          harvesterBodiesOverlap({ kind: entity.kind, ...point }, stacked)
        ),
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
