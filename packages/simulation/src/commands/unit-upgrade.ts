import type {
  CommandResult,
  Entity,
  GameCommand,
  GameState,
  PlayerId,
  UnitUpgradeKind,
} from "@bac/shared";
import { UNIT_UPGRADES, isUnitUpgradeKind, unitUpgradeFor } from "@bac/content";
import { availableCredits } from "./available-credits";

type UpgradeCommand = Extract<GameCommand, { type: "upgrade-unit" }>;

/** The most units one order may name, like the other selection commands. */
const MAX_UPGRADED_PER_ORDER = 200;

/** What buying `upgrade` for a selection would do now; the buttons show it. */
export interface UnitUpgradeSummary {
  /** The upgradable ids, in selection order and without duplicates. */
  ids: number[];
  /** Credits the purchase would cost. */
  cost: number;
  /** Own units of the right kind already ordered, upgrading or upgraded. */
  alreadyBought: number;
  /** Why nothing can be bought; set only when `ids` is empty. */
  reason?: string;
}

/**
 * Whether `owner` may start `upgrade` for entity `id` now, with a reason when
 * not. Credits are checked for the whole order, not per unit. Shared by
 * validation, execution and the buttons. `includeQueued` also refuses a unit
 * that a pending order already names; execution passes false.
 */
export function unitUpgradeCheck(
  state: Readonly<GameState>,
  owner: PlayerId,
  upgrade: unknown,
  id: unknown,
  includeQueued = true,
): CommandResult {
  if (!isUnitUpgradeKind(upgrade))
    return { ok: false, reason: "Unknown upgrade." };
  const definition = UNIT_UPGRADES[upgrade];
  const entity = state.entities.find(
    (e) => e.id === id && e.owner === owner && e.health > 0,
  );
  if (!entity || entity.kind !== definition.appliesTo)
    return {
      ok: false,
      reason: `Select your own ${definition.appliesTo === "tank" ? "Tanks" : "Artillery"}.`,
    };
  if (entity.upgradeReadyTick !== undefined)
    return {
      ok: false,
      reason:
        state.tick >= entity.upgradeReadyTick
          ? `${definition.name} is already installed.`
          : `${definition.name} is already being installed.`,
    };
  if (
    includeQueued &&
    state.commands.some(
      (c) =>
        c.type === "upgrade-unit" &&
        c.playerId === owner &&
        c.entityIds.includes(entity.id),
    )
  )
    return { ok: false, reason: `${definition.name} is already ordered.` };
  return { ok: true };
}

/**
 * The upgradable part of a selection and its price. When nothing is
 * upgradable, the reason comes from the first own unit of the right kind
 * (what the player meant to upgrade), otherwise from the first id.
 */
export function unitUpgradeSummary(
  state: Readonly<GameState>,
  owner: PlayerId,
  upgrade: UnitUpgradeKind,
  selection: readonly number[],
): UnitUpgradeSummary {
  const definition = UNIT_UPGRADES[upgrade];
  const summary: UnitUpgradeSummary = { ids: [], cost: 0, alreadyBought: 0 };
  let reason: string | undefined;
  let candidateReason: string | undefined;
  for (const id of new Set(selection)) {
    const check = unitUpgradeCheck(state, owner, upgrade, id);
    if (check.ok) {
      summary.ids.push(id);
      summary.cost += definition.cost;
      continue;
    }
    reason ??= check.reason;
    const entity = state.entities.find((e) => e.id === id);
    if (
      entity &&
      entity.owner === owner &&
      entity.health > 0 &&
      entity.kind === definition.appliesTo
    ) {
      candidateReason ??= check.reason;
      summary.alreadyBought++;
    }
  }
  if (!summary.ids.length)
    summary.reason =
      candidateReason ?? reason ?? `Select your own ${definition.name} units.`;
  return summary;
}

/**
 * The rules for an upgrade order: a known upgrade, a well-formed list of
 * distinct upgradable ids, and credits for all of them. One unit that cannot
 * be upgraded rejects the whole order and nothing is spent. Submission counts
 * pending orders; execution passes `includeQueued` false and applies the same
 * rules to the game as it is then.
 */
export function validateUnitUpgrade(
  state: Readonly<GameState>,
  owner: PlayerId,
  upgrade: unknown,
  entityIds: unknown,
  includeQueued = true,
): CommandResult {
  if (!isUnitUpgradeKind(upgrade))
    return { ok: false, reason: "Unknown upgrade." };
  if (
    !Array.isArray(entityIds) ||
    entityIds.length < 1 ||
    entityIds.length > MAX_UPGRADED_PER_ORDER ||
    entityIds.some((id) => !Number.isSafeInteger(id)) ||
    new Set(entityIds).size !== entityIds.length
  )
    return { ok: false, reason: "Select your own units to upgrade." };
  for (const id of entityIds) {
    const check = unitUpgradeCheck(state, owner, upgrade, id, includeQueued);
    if (!check.ok) return check;
  }
  const credits = includeQueued
    ? availableCredits(state, owner)
    : state.players[owner].credits;
  if (credits < UNIT_UPGRADES[upgrade].cost * entityIds.length)
    return { ok: false, reason: "Not enough credits." };
  return { ok: true };
}

/**
 * Pays for the order and starts the upgrade on every named unit, or does
 * nothing: if any of them died or the credits no longer cover all of them
 * since the order was queued, nothing is charged and nothing starts.
 */
export function startUnitUpgrades(
  state: GameState,
  command: UpgradeCommand,
): void {
  const { playerId: owner, upgrade, entityIds } = command;
  if (!validateUnitUpgrade(state, owner, upgrade, entityIds, false).ok) return;
  const definition = UNIT_UPGRADES[upgrade];
  state.players[owner].credits -= definition.cost * entityIds.length;
  for (const entity of state.entities)
    if (entityIds.includes(entity.id))
      entity.upgradeReadyTick = state.tick + definition.upgradeTicks;
}

/** Whether `entity`'s bought upgrade is in effect on the current tick. */
export function unitUpgradeComplete(
  state: Readonly<GameState>,
  entity: Entity,
): boolean {
  return (
    entity.upgradeReadyTick !== undefined &&
    state.tick >= entity.upgradeReadyTick
  );
}

/** Ticks until `entity`'s upgrade is in effect (0 when done or not bought). */
export function unitUpgradeRemaining(
  state: Readonly<GameState>,
  entity: Entity,
): number {
  return entity.upgradeReadyTick === undefined
    ? 0
    : Math.max(0, entity.upgradeReadyTick - state.tick);
}

/** Damage `entity`'s completed upgrade adds to each of its shots. */
export function unitUpgradeBonus(
  state: Readonly<GameState>,
  entity: Entity,
): number {
  const upgrade = unitUpgradeFor(entity.kind);
  return upgrade !== undefined && unitUpgradeComplete(state, entity)
    ? UNIT_UPGRADES[upgrade].damageBonus
    : 0;
}

/**
 * `entity` as the other player may see it: whether its upgrade is installing
 * or in effect, since that is visible on the unit, but not when it was bought
 * or when it will finish. The stand-in ticks keep the type, the damage rules
 * and `restore` working: the earliest legal ready tick once in effect, and
 * "bought on the previous tick" while installing.
 */
export function observedUnitUpgrade(
  state: Readonly<GameState>,
  entity: Entity,
): Entity {
  const upgrade = unitUpgradeFor(entity.kind);
  if (upgrade === undefined || entity.upgradeReadyTick === undefined)
    return entity;
  const { upgradeTicks } = UNIT_UPGRADES[upgrade];
  return {
    ...entity,
    upgradeReadyTick: unitUpgradeComplete(state, entity)
      ? upgradeTicks
      : state.tick - 1 + upgradeTicks,
  };
}

/**
 * Rejects snapshots whose upgrade progress or queued upgrade orders could not
 * have come from the rules above. Snapshots made before upgrades existed have
 * neither and load unchanged.
 */
export function restoreUnitUpgrades(state: GameState): void {
  for (const entity of state.entities) {
    if (!Object.hasOwn(entity, "upgradeReadyTick")) continue;
    const upgrade = unitUpgradeFor(entity.kind);
    const ready: unknown = entity.upgradeReadyTick;
    if (
      upgrade === undefined ||
      typeof ready !== "number" ||
      !Number.isSafeInteger(ready) ||
      // It was bought on an earlier tick, so it cannot be ready sooner than
      // one upgrade period after tick 0.
      ready < UNIT_UPGRADES[upgrade].upgradeTicks ||
      ready - UNIT_UPGRADES[upgrade].upgradeTicks >= state.tick
    )
      throw new Error("Invalid unit upgrade state");
  }
  // Pending orders reach credit reservation without passing validation again.
  for (const command of state.commands)
    if (
      command.type === "upgrade-unit" &&
      (!isUnitUpgradeKind(command.upgrade) || !Array.isArray(command.entityIds))
    )
      throw new Error("Invalid unit upgrade command");
}
