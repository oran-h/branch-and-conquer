import type { DamageObserver } from "../entities";
import {
  type CommandResult,
  type DemolitionCharge,
  type GameCommand,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import {
  DEMOLITION_BLAST_RADIUS,
  DEMOLITION_COST,
  DEMOLITION_DAMAGE,
  DEMOLITION_DEFUSE_RADIUS,
  DEMOLITION_FUSE_TICKS,
  tileCenter,
} from "@bac/content";
import { availableCredits } from "../commands/available-credits";
import { applyDamage } from "../entities";
import { isGroundUnit } from "../buildings/occupancy";
import { distance } from "../geometry";
import { validStrikeTile } from "./airstrikes";

/**
 * Whether `owner` may launch a Demolition Charge now. Like the Airstrike, only
 * one is in flight at a time, so two quick commands can't both be accepted.
 */
export function demolitionAvailability(
  state: GameState,
  owner: PlayerId,
  headquartersId: unknown,
  includeQueued = true,
): CommandResult {
  if (
    !state.entities.some(
      (e) =>
        e.id === headquartersId &&
        e.kind === "headquarters" &&
        e.owner === owner &&
        e.health > 0,
    )
  )
    return { ok: false, reason: "Select your headquarters." };
  if (
    state.charges.some((c) => c.owner === owner) ||
    (includeQueued &&
      state.commands.some(
        (c) => c.type === "launch-charge" && c.playerId === owner,
      ))
  )
    return { ok: false, reason: "A charge is already armed." };
  const credits = includeQueued
    ? availableCredits(state, owner)
    : state.players[owner].credits;
  if (credits < DEMOLITION_COST)
    return { ok: false, reason: "Not enough credits." };
  return { ok: true };
}

/** Pays for a charge and arms it on the chosen tile. */
export function launchDemolition(
  state: GameState,
  command: Extract<GameCommand, { type: "launch-charge" }>,
): void {
  const { playerId: owner, headquartersId, tileX, tileY } = command;
  if (
    !demolitionAvailability(state, owner, headquartersId, false).ok ||
    !validStrikeTile(state, tileX, tileY)
  )
    return;
  state.players[owner].credits -= DEMOLITION_COST;
  state.charges.push({ owner, tileX, tileY, startTick: state.tick });
}

/** Whether an enemy ground unit is close enough to defuse `charge`. */
function defused(
  state: Readonly<GameState>,
  charge: DemolitionCharge,
): boolean {
  const centre = tileCenter(charge.tileX, charge.tileY);
  return state.entities.some(
    (e) =>
      e.owner !== charge.owner &&
      e.health > 0 &&
      !e.tunnel &&
      isGroundUnit(e) &&
      distance(e, centre) <= DEMOLITION_DEFUSE_RADIUS,
  );
}

/**
 * Counts each armed charge down. While the fuse runs the target can still move
 * a ground unit onto it; when the fuse ends a charge with an enemy ground unit
 * in defuse range fizzles, otherwise it detonates once, damaging every unit and
 * building (both sides) within its radius. The headquarters is exempt, like the
 * Airstrike and the Base Blast, so a charge can break defenses but never ends
 * the match. Runs after combat so a unit destroyed this tick neither defuses
 * nor is hit.
 */
export function resolveDemolitions(
  state: GameState,
  observer?: DamageObserver,
): void {
  if (!state.charges.length) return;
  state.charges = state.charges.filter((charge) => {
    // Movement for this step is complete; state.tick increments after outcomes.
    const age = state.tick + 1 - charge.startTick;
    if (age < DEMOLITION_FUSE_TICKS) return true;
    if (defused(state, charge)) return false;
    const centre = tileCenter(charge.tileX, charge.tileY);
    for (const target of state.entities)
      if (
        target.kind !== "headquarters" &&
        target.health > 0 &&
        !target.tunnel &&
        distance(target, centre) <= DEMOLITION_BLAST_RADIUS
      )
        applyDamage(target, DEMOLITION_DAMAGE, observer);
    return false;
  });
}

/**
 * Fills in no charges for snapshots made before the Demolition Charge and
 * rejects a record the simulation could not have produced: each owner has at
 * most one armed charge, on a real tile, with a fuse that has not yet run out.
 */
export function restoreDemolitions(state: GameState): void {
  if (!Object.hasOwn(state, "charges")) state.charges = [];
  if (!Array.isArray(state.charges)) throw new Error("Invalid charge list");
  const int = (v: unknown): v is number =>
    typeof v === "number" && Number.isSafeInteger(v);
  const owners = new Set<PlayerId>();
  for (const entry of state.charges as unknown[]) {
    if (!entry || typeof entry !== "object") throw new Error("Invalid charge");
    const c = entry as Partial<DemolitionCharge>;
    if (
      (c.owner !== 0 && c.owner !== 1) ||
      owners.has(c.owner) ||
      !int(c.tileX) ||
      !int(c.tileY) ||
      c.tileX < 0 ||
      c.tileY < 0 ||
      c.tileX >= state.map.width ||
      c.tileY >= state.map.height ||
      !int(c.startTick) ||
      c.startTick < 0 ||
      c.startTick >= state.tick ||
      state.tick - c.startTick >= DEMOLITION_FUSE_TICKS
    )
      throw new Error("Invalid charge");
    owners.add(c.owner);
  }
}
