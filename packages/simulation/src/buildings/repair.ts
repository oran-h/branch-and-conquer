import {
  TICKS_PER_SECOND,
  type CommandResult,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import {
  REPAIR_COOLDOWN_TICKS,
  REPAIR_TICKS,
  isConstructibleKind,
  repairCost,
} from "@bac/content";
import { availableCredits } from "../commands/available-credits";

type RepairCommand = Extract<GameCommand, { type: "repair" }>;

/** Credits a repair of this building would cost now (0 when undamaged). */
export function repairPrice(building: Entity): number {
  return repairCost(building.kind, building.maxHealth - building.health);
}

/**
 * Credits for the part of a running repair not yet restored: the price paid
 * for `repair.amount`, scaled by the ticks still to run. 0 when none runs.
 */
export function repairRefund(building: Entity): number {
  const repair = building.repair;
  if (!repair) return 0;
  return Math.floor(
    (repairCost(building.kind, repair.amount) * repair.remaining) /
      REPAIR_TICKS,
  );
}

/** Ticks until this building may be repaired again (0 when ready). */
export function repairCooldownRemaining(
  state: Readonly<GameState>,
  building: Entity,
): number {
  return Math.max(0, building.nextRepairTick - state.tick);
}

/**
 * Whether `owner` may repair `buildingId` now, with a reason when not.
 * Shared by validation, execution, the Repair button and the opponent.
 */
export function repairCheck(
  state: Readonly<GameState>,
  owner: PlayerId,
  buildingId: unknown,
  { includeQueued = true }: { includeQueued?: boolean } = {},
): CommandResult {
  const building = state.entities.find(
    (e) => e.id === buildingId && e.owner === owner && e.health > 0,
  );
  // The headquarters is not repairable, like it is not hit by airstrikes.
  if (!building || !isConstructibleKind(building.kind))
    return { ok: false, reason: "Select one of your buildings." };
  if (building.construction > 0)
    return { ok: false, reason: "Finish construction first." };
  if (building.repair) return { ok: false, reason: "Already being repaired." };
  if (building.health >= building.maxHealth)
    return { ok: false, reason: "Already at full health." };
  const cooldown = repairCooldownRemaining(state, building);
  if (cooldown > 0)
    return {
      ok: false,
      reason: `Repair available in ${Math.ceil(cooldown / TICKS_PER_SECOND)} s.`,
    };
  if (
    includeQueued &&
    state.commands.some(
      (c) =>
        c.type === "repair" &&
        c.playerId === owner &&
        c.buildingId === buildingId,
    )
  )
    return { ok: false, reason: "Repair is already ordered." };
  const credits = includeQueued
    ? availableCredits(state, owner)
    : state.players[owner].credits;
  if (credits < repairPrice(building))
    return { ok: false, reason: "Not enough credits." };
  return { ok: true };
}

/** Pays for a repair and starts restoring the missing health over time. */
export function startRepair(state: GameState, command: RepairCommand): void {
  const { playerId: owner, buildingId } = command;
  if (!repairCheck(state, owner, buildingId, { includeQueued: false }).ok)
    return;
  const building = state.entities.find((e) => e.id === buildingId)!;
  const missing = building.maxHealth - building.health;
  state.players[owner].credits -= repairPrice(building);
  building.repair = { remaining: REPAIR_TICKS, amount: missing };
  building.nextRepairTick = state.tick + REPAIR_COOLDOWN_TICKS;
}

/** Health restored on the given tick (1-based) of a repair of `amount`. */
export function repairStep(amount: number, tick: number): number {
  // Integer shares of the paid amount that sum exactly to it over the
  // fixed duration, so no rounding speeds up or inflates the repair.
  return (
    Math.floor((amount * tick) / REPAIR_TICKS) -
    Math.floor((amount * (tick - 1)) / REPAIR_TICKS)
  );
}

/**
 * Restores the paid amount evenly over exactly REPAIR_TICKS. Damage still
 * applies meanwhile; healing never exceeds full health, and health lost to
 * incoming fire is not covered by the repair already bought.
 */
export function resolveRepairs(state: GameState): void {
  for (const building of state.entities) {
    const repair = building.repair;
    if (!repair || building.health <= 0) continue;
    const tick = REPAIR_TICKS - repair.remaining + 1;
    building.health = Math.min(
      building.maxHealth,
      building.health + repairStep(repair.amount, tick),
    );
    repair.remaining--;
    if (repair.remaining <= 0) building.repair = null;
  }
}
