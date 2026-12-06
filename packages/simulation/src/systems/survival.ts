import type { GameState } from "@bac/shared";
import {
  DEFINITIONS,
  SURVIVAL_UNITS,
  SURVIVAL_WAVES,
  survivalWaveCost,
} from "@bac/content";
import { headquarters } from "../entities";
import { countCableCarPassengers } from "./cable-car";

/**
 * Credits red the budget of each survival wave on the wave's tick. Runs at
 * the start of a step, before commands, so the budget can be spent from the
 * next tick on. Deterministic: the schedule is a fixed table.
 */
export function creditSurvivalWaves(state: GameState): void {
  const survival = state.survival;
  if (state.mode !== "survival" || !survival) return;
  const next = SURVIVAL_WAVES[survival.credited.length];
  if (!next || state.tick !== next.tick) return;
  const budget = survivalWaveCost(next);
  state.players[1].credits += budget;
  survival.credited.push({ tick: state.tick, budget });
}

/**
 * Records the ids of red units produced this tick, in production order. In
 * Survival red has no other source of units, so every one is a wave unit.
 */
export function recordSurvivalUnits(state: GameState): void {
  const survival = state.survival;
  if (state.mode !== "survival" || !survival) return;
  for (const e of state.events)
    if (e.type === "produced" && e.owner === 1 && e.tick === state.tick)
      survival.units.push(e.entityId);
}

/**
 * In Survival the run is won only by surviving every wave, so the red
 * headquarters cannot be destroyed: any damage is undone at the end of the
 * tick, before the outcome is resolved.
 */
export function protectSurvivalHeadquarters(state: GameState): void {
  if (state.mode !== "survival") return;
  const hq = headquarters(state, 1);
  if (!hq) return;
  hq.health = hq.maxHealth;
  hq.shield = hq.maxShield;
}

/**
 * Whether the player has survived every wave: all budgets credited, every
 * wave unit delivered (nothing scheduled, ordered, queued or waiting at a
 * blocked exit) and no red unit left alive.
 */
export function survivedAllWaves(state: Readonly<GameState>): boolean {
  const survival = state.survival;
  if (state.mode !== "survival" || !survival) return false;
  if (survival.credited.length < SURVIVAL_WAVES.length) return false;
  if (state.players[1].produced < SURVIVAL_UNITS.length) return false;
  const hq = headquarters(state, 1);
  if (hq && hq.queue.length > 0) return false;
  if (state.commands.some((c) => c.playerId === 1 && c.type === "produce"))
    return false;
  if (countCableCarPassengers(state, 1) > 0) return false;
  return !state.entities.some(
    (e) =>
      e.owner === 1 &&
      e.health > 0 &&
      e.kind !== "headquarters" &&
      DEFINITIONS[e.kind].category === "unit",
  );
}

/**
 * Validates restored survival data: the mode literal, and credited waves that
 * match the fixed schedule up to the snapshot's tick.
 */
export function restoreSurvival(state: GameState): void {
  const raw = state as { mode?: unknown; survival?: unknown };
  if (
    (raw.mode === undefined ||
      raw.mode === "naval" ||
      raw.mode === "laboratory" ||
      raw.mode === "sandbox") &&
    raw.survival === undefined
  )
    return;
  if (raw.mode !== "survival") throw new Error("Invalid game mode");
  const survival = raw.survival as
    { credited?: unknown; units?: unknown } | undefined;
  if (!survival || typeof survival !== "object" || Array.isArray(survival))
    throw new Error("Invalid survival state");
  const credited = survival.credited;
  const due = SURVIVAL_WAVES.filter((wave) => wave.tick < state.tick);
  if (
    !Array.isArray(credited) ||
    credited.length !== due.length ||
    !credited.every(
      (wave, i) =>
        wave &&
        typeof wave === "object" &&
        Object.keys(wave).length === 2 &&
        wave.tick === due[i]!.tick &&
        wave.budget === survivalWaveCost(due[i]!),
    )
  )
    throw new Error("Invalid survival state");
  const units = survival.units;
  if (
    !Array.isArray(units) ||
    units.length !== state.players[1].produced ||
    !units.every((id) => Number.isSafeInteger(id) && id > 0) ||
    new Set(units).size !== units.length
  )
    throw new Error("Invalid survival state");
}
