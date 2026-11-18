import type { GameState } from "@bac/shared";
import { DEFINITIONS, isUnitKind } from "@bac/content";

export function serialize(state: GameState): string {
  return JSON.stringify(state);
}

export function restore(snapshot: string): GameState {
  const state = JSON.parse(snapshot) as GameState;
  if (
    state.version !== 1 ||
    !Array.isArray(state.entities) ||
    !Array.isArray(state.commands) ||
    !Number.isSafeInteger(state.tick)
  )
    throw new Error("Unsupported or invalid snapshot");
  // Version 1 snapshots made before mine placement have no mine list.
  if (!Object.hasOwn(state, "mines")) state.mines = [];
  if (!Array.isArray(state.mines)) throw new Error("Invalid mine list");
  if (!Object.hasOwn(state, "airstrikes")) state.airstrikes = [];
  if (!Array.isArray(state.airstrikes))
    throw new Error("Invalid pending airstrikes");
  // Version 1 snapshots made before building placement lack construction state.
  for (const entity of state.entities) {
    if (
      !entity ||
      typeof entity !== "object" ||
      !Object.hasOwn(DEFINITIONS, entity.kind)
    )
      throw new Error("Unsupported or invalid snapshot");
    if (
      Object.hasOwn(entity, "repeat") &&
      (entity.kind !== "headquarters" || !isUnitKind(entity.repeat))
    )
      throw new Error("Invalid repeat production state");
    entity.construction ??= 0;
    entity.repair ??= null;
    entity.nextRepairTick ??= 0;
    const shield = DEFINITIONS[entity.kind].shield;
    if (!Object.hasOwn(entity, "maxShield")) entity.maxShield = shield;
    if (!Object.hasOwn(entity, "shield")) entity.shield = shield;
    if (
      !Number.isSafeInteger(entity.maxShield) ||
      !Number.isSafeInteger(entity.shield) ||
      entity.maxShield !== shield ||
      entity.shield < 0 ||
      entity.shield > entity.maxShield
    )
      throw new Error("Unsupported or invalid snapshot");
    // Snapshots made before healers have no heal lockout. A present value
    // must be a valid tick; anything else is corrupt, not legacy data.
    if (!Object.hasOwn(entity, "nextHealTick")) entity.nextHealTick = 0;
    else if (
      !Number.isSafeInteger(entity.nextHealTick) ||
      entity.nextHealTick < 0
    )
      throw new Error("Unsupported or invalid snapshot");
  }
  for (const command of state.commands)
    if (
      command?.type === "set-repeat" &&
      command.kind !== null &&
      !isUnitKind(command.kind)
    )
      throw new Error("Invalid repeat production command");
  for (const player of state.players) player.nextBuildTick ??= 0;
  return state;
}

export function hashState(state: GameState): string {
  let hash = 2166136261;
  for (const char of serialize(state))
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return hash.toString(16).padStart(8, "0");
}
