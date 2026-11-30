import type {
  CommandResult,
  Entity,
  GameCommand,
  GameState,
  IronCurtain,
  PlayerId,
} from "@bac/shared";
import {
  IRON_CURTAIN_COOLDOWN_TICKS,
  IRON_CURTAIN_COST,
  IRON_CURTAIN_RADIUS,
  IRON_CURTAIN_TICKS,
  tileCenter,
} from "@bac/content";
import { availableCredits } from "../commands/available-credits";
import { validStrikeTile } from "./airstrikes";
import { isExplored } from "./vision";

/** Whether an Iron Curtain still protects on this tick (#810). */
export function ironCurtainActive(
  state: Readonly<GameState>,
  curtain: IronCurtain,
): boolean {
  return state.tick < curtain.startTick + IRON_CURTAIN_TICKS;
}

/**
 * Ticks of protection `owner`'s curtain has left after this one, 0 when it
 * has none in force (#810). Public: both sides see every curtain.
 */
export function ironCurtainTicksLeft(
  state: Readonly<GameState>,
  owner: PlayerId,
): number {
  const curtain = state.ironCurtains.find((c) => c.owner === owner);
  return curtain && ironCurtainActive(state, curtain)
    ? curtain.startTick + IRON_CURTAIN_TICKS - state.tick
    : 0;
}

/**
 * Whether a cast at this curtain's tile covers `entity` (#810): one of the
 * caster's own, alive, on the surface, with its centre inside the circle.
 */
export function ironCurtainCovers(
  curtain: Pick<IronCurtain, "owner" | "tileX" | "tileY">,
  entity: Readonly<Entity>,
): boolean {
  if (entity.owner !== curtain.owner || entity.health <= 0 || entity.tunnel)
    return false;
  const centre = tileCenter(curtain.tileX, curtain.tileY);
  return (
    Math.hypot(entity.x - centre.x, entity.y - centre.y) <= IRON_CURTAIN_RADIUS
  );
}

/**
 * Whether `owner` may cast an Iron Curtain from headquarters
 * `headquartersId` (#810): its own living headquarters, no curtain of its
 * own still in its cooldown or already queued, and the credits for it.
 */
export function ironCurtainAvailability(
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
    state.ironCurtains.some(
      (c) =>
        c.owner === owner &&
        state.tick < c.startTick + IRON_CURTAIN_COOLDOWN_TICKS,
    ) ||
    (includeQueued &&
      state.commands.some(
        (c) => c.type === "iron-curtain" && c.playerId === owner,
      ))
  )
    return { ok: false, reason: "The Iron Curtain is recharging." };
  const credits = includeQueued
    ? availableCredits(state, owner)
    : state.players[owner].credits;
  if (credits < IRON_CURTAIN_COST)
    return { ok: false, reason: "Not enough credits." };
  return { ok: true };
}

/** The full check for an iron-curtain command, also on ground it has explored. */
export function validateIronCurtain(
  state: GameState,
  owner: PlayerId,
  headquartersId: unknown,
  tileX: unknown,
  tileY: unknown,
): CommandResult {
  if (!validStrikeTile(state, tileX, tileY))
    return { ok: false, reason: "Choose a tile inside the battlefield." };
  if (!isExplored(state, owner, tileX as number, tileY as number))
    return { ok: false, reason: "Choose ground you have explored." };
  return ironCurtainAvailability(state, owner, headquartersId);
}

/** Casts the curtain and pays for it, if it is still allowed now. */
export function castIronCurtain(
  state: GameState,
  command: Extract<GameCommand, { type: "iron-curtain" }>,
): void {
  const { playerId: owner, headquartersId, tileX, tileY } = command;
  if (
    !validStrikeTile(state, tileX, tileY) ||
    !isExplored(state, owner, tileX, tileY) ||
    !ironCurtainAvailability(state, owner, headquartersId, false).ok
  )
    return;
  state.players[owner].credits -= IRON_CURTAIN_COST;
  const curtain = { owner, tileX, tileY, startTick: state.tick };
  state.ironCurtains.push(curtain);
  // Whoever is inside now stays protected wherever it goes; later arrivals
  // are not.
  for (const entity of state.entities)
    if (ironCurtainCovers(curtain, entity)) entity.ironCurtain = true;
}

/**
 * Lifts each curtain on its last tick (#810), at the end of the step, so it
 * protects through that tick and a snapshot never holds a stale one.
 */
export function endIronCurtains(state: GameState): void {
  for (const curtain of state.ironCurtains) {
    if (curtain.startTick + IRON_CURTAIN_TICKS !== state.tick + 1) continue;
    for (const entity of state.entities)
      if (entity.owner === curtain.owner) delete entity.ironCurtain;
  }
}

/** Drops each curtain once its cooldown has passed, so its side may cast another. */
export function updateIronCurtains(state: GameState): void {
  if (!state.ironCurtains.length) return;
  state.ironCurtains = state.ironCurtains.filter(
    (c) => state.tick < c.startTick + IRON_CURTAIN_COOLDOWN_TICKS,
  );
}
