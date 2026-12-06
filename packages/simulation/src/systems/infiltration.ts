import type {
  CommandResult,
  Entity,
  GameCommand,
  GameState,
  PlayerId,
} from "@bac/shared";
import { TILE } from "@bac/shared";
import { DEFINITIONS, thiefTake } from "@bac/content";
import { advanceMoveOrder, setOrder } from "../orders";
import { canObserve } from "../observation";
import { event } from "../events";
import { move, moveIntoArea } from "./movement";

/**
 * A Thief (#830) is unarmed: it walks where it is sent and never picks a
 * target, so a move and an attack-move are the same to it.
 */
export function updateThief(state: GameState, entity: Entity): void {
  if (entity.order.type !== "move" && entity.order.type !== "attack-move")
    return;
  const result = move(state, entity, entity.order.destination, {
    settleInCrowd: true,
  });
  if (result === "arrived" || result === "unreachable")
    advanceMoveOrder(entity);
}

/** The player's own living Thieves on the surface among `ids`. */
function thievesOf(
  state: Readonly<GameState>,
  owner: PlayerId,
  ids: readonly unknown[],
): Entity[] {
  const wanted = new Set(ids);
  return state.entities.filter(
    (e) =>
      wanted.has(e.id) &&
      e.owner === owner &&
      e.kind === "thief" &&
      e.health > 0 &&
      !e.tunnel,
  );
}

/** A Refinery a Thief of `owner` may steal from right now. */
function targetable(
  refinery: Entity | undefined,
  owner: PlayerId,
): refinery is Entity {
  return (
    refinery !== undefined &&
    refinery.kind === "refinery" &&
    refinery.owner !== owner &&
    refinery.health > 0 &&
    refinery.construction === 0
  );
}

/**
 * Whether `owner` may send Thieves among `entityIds` into Refinery
 * `refineryId` (#830): a completed enemy Refinery it can see now. Other
 * units in the selection are ignored; they take their own order.
 */
export function validateInfiltrate(
  state: Readonly<GameState>,
  owner: PlayerId,
  entityIds: unknown,
  refineryId: unknown,
): CommandResult {
  if (
    !Array.isArray(entityIds) ||
    entityIds.length < 1 ||
    entityIds.length > 200 ||
    entityIds.some((id) => !Number.isSafeInteger(id))
  )
    return { ok: false, reason: "Select your Thieves." };
  if (!thievesOf(state, owner, entityIds).length)
    return { ok: false, reason: "Select your Thieves." };
  const refinery = state.entities.find((e) => e.id === refineryId);
  if (
    !refinery ||
    refinery.kind !== "refinery" ||
    refinery.owner === owner ||
    !canObserve(state, owner, refinery)
  )
    return { ok: false, reason: "Choose an enemy Refinery you can see." };
  if (refinery.construction > 0)
    return { ok: false, reason: "It is still being built." };
  // Curtains are public (#810), so this precise reason reveals nothing.
  if (refinery.ironCurtain)
    return { ok: false, reason: "The Iron Curtain protects it." };
  return { ok: true };
}

export function applyInfiltrate(
  state: GameState,
  command: Extract<GameCommand, { type: "infiltrate" }>,
): void {
  if (
    !validateInfiltrate(
      state,
      command.playerId,
      command.entityIds,
      command.refineryId,
    ).ok
  )
    return;
  for (const thief of thievesOf(state, command.playerId, command.entityIds))
    setOrder(thief, { type: "infiltrate", refineryId: command.refineryId });
}

/**
 * Whether `point` is close enough to `refinery` for a Thief to steal (#830):
 * within one tile of its edge. The selection panel uses the same reach to
 * tell a waiting Thief from one still on its way (#867).
 */
export function besideRefinery(
  refinery: Readonly<Entity>,
  point: { x: number; y: number },
): boolean {
  const reach = DEFINITIONS[refinery.kind].radius + TILE;
  return Math.hypot(point.x - refinery.x, point.y - refinery.y) <= reach;
}

/**
 * A Thief under an infiltrate order (#830), in its own update and so in
 * stable entity order. It walks to the Refinery's edge. There the Refinery
 * is checked again: if it was destroyed, captured by the Thief's side or
 * is no longer complete, the order ends and the Thief stays. Otherwise the
 * Thief takes `thiefTake` of the victim's credits (40% rounded down, at most
 * 400) and is used up; the amount moves from one player to the other
 * exactly, so no credits are created or lost. When the victim has no
 * credits to take, the Thief waits beside the Refinery, keeping its order,
 * and tries again each tick. Two Thieves arriving on one tick steal one
 * after the other, the second from what is left.
 */
export function approachInfiltration(state: GameState, thief: Entity): void {
  if (thief.order.type !== "infiltrate") return;
  const id = thief.order.refineryId;
  const refinery = state.entities.find((e) => e.id === id);
  if (!targetable(refinery, thief.owner)) {
    setOrder(thief, { type: "idle" });
    return;
  }
  const beside = (p: { x: number; y: number }) => besideRefinery(refinery, p);
  if (!beside(thief)) {
    if (
      moveIntoArea(state, thief, `infiltrate:${id}`, beside) === "unreachable"
    )
      setOrder(thief, { type: "idle" });
    return;
  }
  // The Iron Curtain protects a Refinery from theft like from capture
  // (#810, #862). The Thief waits beside it, as it does when there is
  // nothing to take, and tries again once the curtain drops.
  if (refinery.ironCurtain) return;
  const victim = state.players[refinery.owner];
  const amount = thiefTake(victim.credits);
  if (amount <= 0) return;
  victim.credits -= amount;
  state.players[thief.owner].credits += amount;
  event(state, { type: "credits-stolen", amount }, thief, refinery);
  state.entities = state.entities.filter((e) => e !== thief);
}
