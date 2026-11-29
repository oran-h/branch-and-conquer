import {
  DEFINITIONS,
  FREEZE_COOLDOWN_TICKS,
  FREEZE_FLIGHT_TICKS,
  FREEZE_IMMUNITY_TICKS,
  FREEZE_RANGE,
  FREEZE_TICKS,
} from "@bac/content";
import type {
  CommandResult,
  Entity,
  GameCommand,
  GameState,
  PlayerId,
} from "@bac/shared";
import { event } from "../events";
import { distance, point } from "../geometry";
import { setOrder } from "../orders";
import { canObserve } from "../observation";
import { isAirborne } from "../targeting";
import { isFrozen, isPinned } from "./pin";
import { smokeBlocks } from "./smoke";
import { reveal } from "./camouflage";

function canFreeze(state: GameState, owner: PlayerId, target: Entity): boolean {
  return (
    target.owner !== owner &&
    target.health > 0 &&
    DEFINITIONS[target.kind].category === "unit" &&
    !target.tunnel &&
    !isAirborne(target) &&
    (target.freezeImmuneUntil ?? 0) <= state.tick &&
    (target.pinImmuneUntil ?? 0) <= state.tick &&
    canObserve(state, owner, target)
  );
}

export function freezeShotCheck(
  state: GameState,
  owner: PlayerId,
  trooperId: unknown,
  targetId: unknown,
): CommandResult {
  const trooper = state.entities.find((unit) => unit.id === trooperId);
  if (
    !trooper ||
    trooper.owner !== owner ||
    trooper.kind !== "cryo-trooper" ||
    trooper.health <= 0 ||
    !trooper.weapon ||
    trooper.ambush ||
    trooper.tunnel ||
    isFrozen(state, trooper)
  )
    return { ok: false, reason: "Select an available Cryo Trooper." };
  if (trooper.weapon.nextAttack > state.tick)
    return { ok: false, reason: "Freeze Shot is cooling down." };
  const target = state.entities.find((unit) => unit.id === targetId);
  if (
    !target ||
    target.owner === owner ||
    target.health <= 0 ||
    target.tunnel ||
    isAirborne(target) ||
    DEFINITIONS[target.kind].category !== "unit" ||
    !canObserve(state, owner, target)
  )
    return { ok: false, reason: "Select a visible enemy ground unit." };
  if (!canFreeze(state, owner, target) || isPinned(state, target))
    return {
      ok: false,
      reason: "This unit is immobilized or temporarily immune.",
    };
  if (
    distance(trooper, target) >
    FREEZE_RANGE + DEFINITIONS[target.kind].radius
  )
    return {
      ok: false,
      reason: "Target out of range. Move closer and try again.",
    };
  if (smokeBlocks(state, trooper, target))
    return { ok: false, reason: "Smoke blocks Freeze Shot." };
  return { ok: true };
}

export function launchFreezeShot(
  state: GameState,
  command: Extract<GameCommand, { type: "freeze-shot" }>,
): void {
  const { playerId, trooperId, targetId } = command;
  if (!freezeShotCheck(state, playerId, trooperId, targetId).ok) return;
  const trooper = state.entities.find((unit) => unit.id === trooperId)!;
  const target = state.entities.find((unit) => unit.id === targetId)!;
  if (trooper.order.type !== "idle" && trooper.order.type !== "hold-position")
    setOrder(trooper, { type: "idle" });
  trooper.facing = Math.atan2(target.y - trooper.y, target.x - trooper.x);
  trooper.weapon!.nextAttack = state.tick + FREEZE_COOLDOWN_TICKS;
  reveal(trooper);
  event(state, "freeze-launch", trooper, target);
  (state.freezeShots ??= []).push({
    owner: playerId,
    targetId,
    from: point(trooper),
    launchTick: state.tick,
  });
}

export function resolveFreezeShots(state: GameState): void {
  if (!state.freezeShots?.length) return;
  state.freezeShots = state.freezeShots.filter((shot) => {
    if (state.tick < shot.launchTick + FREEZE_FLIGHT_TICKS) return true;
    const target = state.entities.find((unit) => unit.id === shot.targetId);
    if (target && canFreeze(state, shot.owner, target)) {
      target.frozenUntil = state.tick + FREEZE_TICKS;
      target.freezeImmuneUntil = target.frozenUntil + FREEZE_IMMUNITY_TICKS;
    }
    return false;
  });
  if (!state.freezeShots.length) delete state.freezeShots;
}

export function restoreFreezeShots(
  state: GameState,
  entities: readonly Entity[],
): void {
  const tick = (value: number | undefined) =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  for (const unit of entities) {
    if (unit.frozenUntil === undefined && unit.freezeImmuneUntil === undefined)
      continue;
    if (
      !tick(unit.frozenUntil) ||
      !tick(unit.freezeImmuneUntil) ||
      unit.frozenUntil! > state.tick + FREEZE_TICKS ||
      unit.freezeImmuneUntil !== unit.frozenUntil! + FREEZE_IMMUNITY_TICKS ||
      DEFINITIONS[unit.kind]?.category !== "unit" ||
      isAirborne(unit)
    )
      throw new Error("Invalid freeze status in snapshot");
  }
  if (state.freezeShots === undefined) return;
  if (
    !Array.isArray(state.freezeShots) ||
    state.freezeShots.some(
      (shot) =>
        !shot ||
        (shot.owner !== 0 && shot.owner !== 1) ||
        !tick(shot.targetId) ||
        shot.targetId === 0 ||
        !tick(shot.launchTick) ||
        shot.launchTick >= state.tick ||
        shot.launchTick + FREEZE_FLIGHT_TICKS < state.tick ||
        !shot.from ||
        !tick(shot.from.x) ||
        !tick(shot.from.y),
    )
  )
    throw new Error("Invalid Freeze Shot in snapshot");
}
