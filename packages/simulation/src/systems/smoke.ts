import type {
  CommandResult,
  Entity,
  GameCommand,
  GameState,
  PlayerId,
  SmokeScreen,
} from "@bac/shared";
import {
  SMOKE_SCREEN_COOLDOWN_TICKS,
  SMOKE_SCREEN_COST,
  SMOKE_SCREEN_RADIUS,
  SMOKE_SCREEN_TICKS,
  tileCenter,
} from "@bac/content";
import { isAirborne } from "../targeting";
import { availableCredits } from "../commands/available-credits";
import { validStrikeTile } from "./airstrikes";
import { isExplored } from "./vision";

/** Whether a Smoke Screen's cloud is still there on this tick (#630). */
export function smokeActive(
  state: Readonly<GameState>,
  screen: SmokeScreen,
): boolean {
  return state.tick < screen.startTick + SMOKE_SCREEN_TICKS;
}

/** Whether a point lies inside any cloud still there on this tick (#630). */
export function inSmoke(
  state: Readonly<GameState>,
  point: { x: number; y: number },
): boolean {
  return state.smokeScreens.some((screen) => {
    if (!smokeActive(state, screen)) return false;
    const centre = tileCenter(screen.tileX, screen.tileY);
    return (
      Math.hypot(point.x - centre.x, point.y - centre.y) <= SMOKE_SCREEN_RADIUS
    );
  });
}

/**
 * Whether smoke stops `attacker` from firing directly at `target` (#630): a
 * ground unit or building in smoke and one outside it cannot hit each other,
 * either way. Both inside, in one cloud or two, or both outside, fight as
 * usual. Flyers are neither blocked nor hidden, and underground travel is
 * below the smoke. Area damage never asks this.
 */
export function smokeBlocks(
  state: Readonly<GameState>,
  attacker: Entity,
  target: Entity,
): boolean {
  if (isAirborne(target) || target.tunnel) return false;
  return smokeBlocksPoint(state, attacker, target);
}

/**
 * The same rule against a ground position rather than a unit, such as an
 * occupied strongpoint's centre: a ground attacker in smoke cannot fire at
 * it from inside if it is outside, nor from outside if it is inside.
 */
export function smokeBlocksPoint(
  state: Readonly<GameState>,
  attacker: Entity,
  point: { x: number; y: number },
): boolean {
  if (!state.smokeScreens.length || isAirborne(attacker) || attacker.tunnel)
    return false;
  return inSmoke(state, attacker) !== inSmoke(state, point);
}

/**
 * Whether `owner` may lay a Smoke Screen from headquarters `headquartersId`
 * (#630): its own living headquarters, no screen of its own still in its
 * cooldown or already queued, and the credits for it.
 */
export function smokeAvailability(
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
    state.smokeScreens.some(
      (s) =>
        s.owner === owner &&
        state.tick < s.startTick + SMOKE_SCREEN_COOLDOWN_TICKS,
    ) ||
    (includeQueued &&
      state.commands.some(
        (c) => c.type === "smoke-screen" && c.playerId === owner,
      ))
  )
    return { ok: false, reason: "The Smoke Screen is recharging." };
  const credits = includeQueued
    ? availableCredits(state, owner)
    : state.players[owner].credits;
  if (credits < SMOKE_SCREEN_COST)
    return { ok: false, reason: "Not enough credits." };
  return { ok: true };
}

/** The full check for a smoke-screen command, also on ground it has explored. */
export function validateSmokeScreen(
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
  return smokeAvailability(state, owner, headquartersId);
}

/** Lays the cloud and pays for it, if it is still allowed now. */
export function laySmokeScreen(
  state: GameState,
  command: Extract<GameCommand, { type: "smoke-screen" }>,
): void {
  const { playerId: owner, headquartersId, tileX, tileY } = command;
  if (
    !validStrikeTile(state, tileX, tileY) ||
    !isExplored(state, owner, tileX, tileY) ||
    !smokeAvailability(state, owner, headquartersId, false).ok
  )
    return;
  state.players[owner].credits -= SMOKE_SCREEN_COST;
  state.smokeScreens.push({ owner, tileX, tileY, startTick: state.tick });
}

/** Drops each screen once its cooldown has passed, so its side may lay another. */
export function updateSmokeScreens(state: GameState): void {
  if (!state.smokeScreens.length) return;
  state.smokeScreens = state.smokeScreens.filter(
    (s) => state.tick < s.startTick + SMOKE_SCREEN_COOLDOWN_TICKS,
  );
}
