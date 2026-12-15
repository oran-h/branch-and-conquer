import type {
  CommandResult,
  Entity,
  GameCommand,
  GameState,
  PlayerId,
  UpgradeKind,
} from "@bac/shared";
import {
  DEFINITIONS,
  UPGRADES,
  UPGRADE_KINDS,
  isUpgradeKind,
} from "@bac/content";
import { availableCredits } from "./commands/available-credits";
import { unitUpgradeBonus } from "./commands/unit-upgrade";

type ResearchCommand = Extract<GameCommand, { type: "research" }>;

/**
 * Whether `owner` may start researching `upgrade` at `headquartersId` now,
 * with a reason when not. Shared by validation, execution and the button.
 */
export function researchCheck(
  state: Readonly<GameState>,
  owner: PlayerId,
  headquartersId: unknown,
  upgrade: unknown,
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
  if (!isUpgradeKind(upgrade)) return { ok: false, reason: "Unknown upgrade." };
  const readyTick = state.players[owner].upgrades[upgrade];
  if (readyTick !== undefined && state.tick >= readyTick)
    return {
      ok: false,
      reason: `${UPGRADES[upgrade].name} is already researched.`,
    };
  if (
    readyTick !== undefined ||
    (includeQueued &&
      state.commands.some(
        (c) =>
          c.type === "research" &&
          c.playerId === owner &&
          c.upgrade === upgrade,
      ))
  )
    return { ok: false, reason: "Research is already underway." };
  const credits = includeQueued
    ? availableCredits(state, owner)
    : state.players[owner].credits;
  if (credits < UPGRADES[upgrade].cost)
    return { ok: false, reason: "Not enough credits." };
  return { ok: true };
}

/** Pays for research and records the tick at which it takes effect. */
export function startResearch(
  state: GameState,
  command: ResearchCommand,
): void {
  const { playerId: owner, headquartersId, upgrade } = command;
  if (!researchCheck(state, owner, headquartersId, upgrade, false).ok) return;
  const definition = UPGRADES[upgrade];
  state.players[owner].credits -= definition.cost;
  state.players[owner].upgrades[upgrade] =
    state.tick + definition.researchTicks;
}

/** Whether the upgrade applies to `owner`'s units on the current tick. */
export function researchComplete(
  state: Readonly<GameState>,
  owner: PlayerId,
  upgrade: UpgradeKind,
): boolean {
  const readyTick = state.players[owner].upgrades[upgrade];
  return readyTick !== undefined && state.tick >= readyTick;
}

/** Ticks until the upgrade applies (0 when complete or not started). */
export function researchRemaining(
  state: Readonly<GameState>,
  owner: PlayerId,
  upgrade: UpgradeKind,
): number {
  const readyTick = state.players[owner].upgrades[upgrade];
  return readyTick === undefined ? 0 : Math.max(0, readyTick - state.tick);
}

/**
 * Damage of one shot from `entity`, including its owner's completed research
 * and the entity's own completed upgrade.
 */
export function weaponDamage(
  state: Readonly<GameState>,
  entity: Entity,
): number {
  const weapon = DEFINITIONS[entity.kind].weapon;
  if (!weapon) return 0;
  let damage = weapon.damage + unitUpgradeBonus(state, entity);
  for (const upgrade of UPGRADE_KINDS) {
    const definition = UPGRADES[upgrade];
    if (
      definition.appliesTo.includes(entity.kind) &&
      researchComplete(state, entity.owner, upgrade)
    )
      damage += definition.damageBonus;
  }
  return damage;
}

/**
 * Fills in research for snapshots made before upgrades existed and rejects
 * present but invalid research data. A research value must be a tick at
 * which research started on an earlier tick could finish.
 */
export function restoreResearch(state: GameState): void {
  for (const player of state.players) {
    if (!Object.hasOwn(player, "upgrades")) {
      player.upgrades = {};
      continue;
    }
    const upgrades: unknown = player.upgrades;
    if (!upgrades || typeof upgrades !== "object" || Array.isArray(upgrades))
      throw new Error("Invalid research state");
    for (const [key, value] of Object.entries(upgrades)) {
      if (
        !isUpgradeKind(key) ||
        typeof value !== "number" ||
        !Number.isSafeInteger(value) ||
        value < UPGRADES[key].researchTicks ||
        value - UPGRADES[key].researchTicks >= state.tick
      )
        throw new Error("Invalid research state");
    }
  }
  // Pending research commands reach credit reservation (`availableCredits`)
  // without passing `researchCheck` again, so an unknown upgrade must not load.
  for (const command of state.commands)
    if (command.type === "research" && !isUpgradeKind(command.upgrade))
      throw new Error("Invalid research command");
}
