import type {
  BaseBlast,
  CommandResult,
  GameCommand,
  GameState,
  PlayerId,
} from "@bac/shared";
import {
  BASE_BLAST_CHARGE_TICKS,
  BASE_BLAST_DAMAGE,
  BASE_BLAST_HEALTH_SHARE,
  BASE_BLAST_RADIUS,
} from "@bac/content";
import { applyDamage, type DamageObserver } from "../entities";
import { isUnit } from "../buildings/occupancy";
import { distance } from "../geometry";

/**
 * Whether a player can start a Base Blast from a headquarters now. With
 * `includeQueued`, a blast command already waiting for its tick counts too,
 * so two quick commands can't both be accepted.
 */
export function baseBlastAvailability(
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
    state.baseBlasts.some((b) => b.owner === owner) ||
    (includeQueued &&
      state.commands.some(
        (c) => c.type === "base-blast" && c.playerId === owner,
      ))
  )
    return { ok: false, reason: "The Base Blast has already been used." };
  return { ok: true };
}

/**
 * Checks the saved blast history when a snapshot is restored. Each owner has
 * at most one record, so a duplicate can't detonate (or be paid for) twice.
 * A record must refer to an ID already assigned; if that entity still exists
 * it must be its owner's headquarters. A missing entity is legitimate spent
 * or cancelled history (the headquarters was destroyed or removed). Blasts
 * start while a tick is applied, so a saved start tick is always in the past.
 */
export function restoreBaseBlasts(state: GameState): void {
  const invalid = () => new Error("Invalid Base Blasts");
  // Snapshots made before the Base Blast (#219) have no blast list.
  if (!Object.hasOwn(state, "baseBlasts")) state.baseBlasts = [];
  if (!Array.isArray(state.baseBlasts)) throw invalid();
  const int = (v: unknown): v is number =>
    typeof v === "number" && Number.isSafeInteger(v);
  const owners = new Set<PlayerId>();
  for (const entry of state.baseBlasts as unknown[]) {
    if (!entry || typeof entry !== "object") throw invalid();
    const b = entry as Partial<BaseBlast>;
    const hq =
      int(b.headquartersId) &&
      state.entities.find((e) => e.id === b.headquartersId);
    if (
      (b.owner !== 0 && b.owner !== 1) ||
      owners.has(b.owner) ||
      !int(b.headquartersId) ||
      b.headquartersId <= 0 ||
      !(int(state.nextId) && b.headquartersId < state.nextId) ||
      (hq && (hq.kind !== "headquarters" || hq.owner !== b.owner)) ||
      !int(b.startTick) ||
      b.startTick < 0 ||
      b.startTick >= state.tick
    )
      throw invalid();
    owners.add(b.owner);
  }
}

/** Ticks a blast has charged, counted like an airstrike's age. */
const ageOf = (state: Readonly<GameState>, blast: BaseBlast) =>
  state.tick + 1 - blast.startTick;

/** Blasts still charging (not yet detonated or cancelled). */
export function chargingBaseBlasts(state: Readonly<GameState>): BaseBlast[] {
  return state.baseBlasts.filter(
    (blast) =>
      ageOf(state, blast) <= BASE_BLAST_CHARGE_TICKS &&
      state.entities.some((e) => e.id === blast.headquartersId && e.health > 0),
  );
}

/** Charge progress from 0 to 1 for a charging blast. */
export function baseBlastProgress(state: GameState, blast: BaseBlast): number {
  return Math.min(
    1,
    Math.max(0, (state.tick - blast.startTick) / BASE_BLAST_CHARGE_TICKS),
  );
}

/**
 * Starts the charge. The headquarters pays a quarter of its current health,
 * rounded down, so the blast can never destroy it.
 */
export function startBaseBlast(
  state: GameState,
  command: Extract<GameCommand, { type: "base-blast" }>,
): void {
  const { playerId: owner, headquartersId } = command;
  if (!baseBlastAvailability(state, owner, headquartersId, false).ok) return;
  const hq = state.entities.find((e) => e.id === headquartersId)!;
  hq.health -= Math.floor(hq.health * BASE_BLAST_HEALTH_SHARE);
  state.baseBlasts.push({ owner, headquartersId, startTick: state.tick });
}

/**
 * Detonates each blast when its charge is complete: every living unit of
 * both players above ground within the radius of its headquarters takes
 * the damage once.
 * Underground travellers are in a separate space; units that surface earlier
 * in this tick are ordinary targets when the blast resolves.
 * Buildings, mines and headquarters are not damaged. A blast whose
 * headquarters was destroyed during the charge does nothing.
 */
export function resolveBaseBlasts(
  state: GameState,
  observer?: DamageObserver,
): void {
  for (const blast of state.baseBlasts) {
    if (ageOf(state, blast) !== BASE_BLAST_CHARGE_TICKS) continue;
    const hq = state.entities.find(
      (e) => e.id === blast.headquartersId && e.health > 0,
    );
    if (!hq) continue;
    for (const target of state.entities)
      if (
        target.health > 0 &&
        !target.tunnel &&
        isUnit(target) &&
        distance(target, hq) <= BASE_BLAST_RADIUS
      )
        applyDamage(target, BASE_BLAST_DAMAGE, observer);
    state.events.push({
      tick: state.tick,
      type: "base-blast",
      entityId: hq.id,
      owner: blast.owner,
      from: { x: hq.x, y: hq.y },
      to: { x: hq.x, y: hq.y },
    });
  }
}
