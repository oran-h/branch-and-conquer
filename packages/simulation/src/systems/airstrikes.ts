import type { DamageObserver } from "../entities";
import {
  type GameState,
  type GameCommand,
  type PlayerId,
  type CommandResult,
} from "@bac/shared";
import {
  AIRSTRIKE_COST,
  airstrikeDrops,
  airstrikeDuration,
  AIRSTRIKE_DAMAGE,
  DEFINITIONS,
  missileReleased,
  tileCenter,
} from "@bac/content";
import { availableCredits } from "../commands/available-credits";
import { occupiesTile } from "../buildings/occupancy";
import { applyDamage } from "../entities";
import { shootDownStrikePlane } from "./interception";
import { protectedTunnel } from "../tunnels/protection";
import { bridgeAt, damageBridge } from "./bridges";

export function airstrikeAvailability(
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
    state.airstrikes.some((s) => s.owner === owner) ||
    (includeQueued &&
      state.commands.some(
        (c) => c.type === "airstrike" && c.playerId === owner,
      ))
  )
    return { ok: false, reason: "An aircraft is already on its pass." };
  const credits = includeQueued
    ? availableCredits(state, owner)
    : state.players[owner].credits;
  if (credits < AIRSTRIKE_COST)
    return { ok: false, reason: "Not enough credits." };
  return { ok: true };
}

export function validStrikeTile(
  state: GameState,
  tileX: unknown,
  tileY: unknown,
): boolean {
  return (
    typeof tileX === "number" &&
    Number.isSafeInteger(tileX) &&
    tileX >= 0 &&
    tileX < state.map.width &&
    typeof tileY === "number" &&
    Number.isSafeInteger(tileY) &&
    tileY >= 0 &&
    tileY < state.map.height
  );
}

export function scheduleAirstrike(
  state: GameState,
  command: Extract<GameCommand, { type: "airstrike" }>,
): void {
  const { playerId: owner, headquartersId, tileX, tileY } = command;
  if (
    !airstrikeAvailability(state, owner, headquartersId, false).ok ||
    !validStrikeTile(state, tileX, tileY)
  )
    return;
  state.players[owner].credits -= AIRSTRIKE_COST;
  state.airstrikes.push({
    owner,
    headquartersId,
    tileX,
    tileY,
    startTick: state.tick,
  });
}

export function resolveAirstrikes(
  state: GameState,
  observer?: DamageObserver,
): void {
  if (!state.airstrikes.length) return;
  state.airstrikes = state.airstrikes.filter((strike) => {
    // Movement for this step is complete. state.tick increments after outcomes.
    const age = state.tick + 1 - strike.startTick;
    // Order within a tick: first an enemy Iron Dome may shoot the plane down,
    // then the missiles that were released land. A plane shot down on a tick
    // releases nothing from that tick on, but every missile it had already
    // released still lands, so a visible launch always keeps its promise.
    if (
      strike.downedAge === undefined &&
      shootDownStrikePlane(state, strike, age)
    )
      strike.downedAge = age;
    for (const drop of airstrikeDrops(strike, state.map.width)) {
      if (age !== drop.impactAge || !missileReleased(strike, drop)) continue;
      // Units and buildings on the tile are hit; the headquarters is exempt,
      // so an airstrike can break defenses but cannot end the match.
      for (const target of state.entities) {
        if (
          target.kind !== "headquarters" &&
          !DEFINITIONS[target.kind].evadesAirstrikes &&
          target.health > 0 &&
          !(target.owner !== strike.owner && protectedTunnel(state, target)) &&
          occupiesTile(target, drop.tileX, strike.tileY)
        )
          applyDamage(target, AIRSTRIKE_DAMAGE, observer);
      }
      // A missile on a bridge tile damages that span in full (#594).
      const span = bridgeAt(state, drop.tileX, strike.tileY);
      if (span) damageBridge(state, span, AIRSTRIKE_DAMAGE, strike.owner);
      const center = tileCenter(drop.tileX, strike.tileY);
      state.events.push({
        tick: state.tick,
        type: "airstrike-impact",
        entityId: strike.headquartersId,
        owner: strike.owner,
        from: center,
        to: center,
      });
    }
    // The record stays for the whole pass even when the plane was shot down:
    // it is what stops its owner from calling another strike, so a dome must
    // not shorten that wait.
    return age < airstrikeDuration(state.map.width);
  });
}
