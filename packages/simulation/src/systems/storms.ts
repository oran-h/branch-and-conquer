import type { DamageObserver } from "../entities";
import type {
  CommandResult,
  Entity,
  GameCommand,
  GameState,
  PlayerId,
} from "@bac/shared";
import {
  STORM_CHARGE_TICKS,
  STORM_DAMAGE,
  STORM_RADIUS_TILES,
  STORM_WARNING_TICKS,
  tileCenter,
} from "@bac/content";
import { applyDamage } from "../entities";
import { occupiesTile } from "../buildings/occupancy";
import { validStrikeTile } from "./airstrikes";
import { protectedTunnel } from "../tunnels/protection";
import { garrisonCovers } from "../garrisons/state";
import { damageGarrison } from "../garrisons/damage";

type StormCommand = Extract<GameCommand, { type: "storm-strike" }>;

/** Every tile a storm centred on (tileX, tileY) strikes, clipped to the map. */
export function stormTiles(
  state: Readonly<Pick<GameState, "map">>,
  tileX: number,
  tileY: number,
): { tileX: number; tileY: number }[] {
  const tiles = [];
  for (let y = tileY - STORM_RADIUS_TILES; y <= tileY + STORM_RADIUS_TILES; y++)
    for (
      let x = tileX - STORM_RADIUS_TILES;
      x <= tileX + STORM_RADIUS_TILES;
      x++
    )
      if (x >= 0 && y >= 0 && x < state.map.width && y < state.map.height)
        tiles.push({ tileX: x, tileY: y });
  return tiles;
}

/** A player's Storm Beacons, in stable entity order. */
export function stormBeacons(
  state: Readonly<GameState>,
  owner: PlayerId,
): Entity[] {
  return state.entities.filter(
    (e) => e.kind === "storm-beacon" && e.owner === owner && e.health > 0,
  );
}

/** A beacon's public countdown: no id or position, so it reveals no location. */
export interface StormClock {
  owner: PlayerId;
  /** Construction ticks left (0 once built). */
  construction: number;
  /** Charge ticks left (0 when a storm is ready). */
  charge: number;
}

/**
 * Every Storm Beacon's countdown, for both players. This is a deliberate
 * public exception to fog of war (#268): the clock is the point of the
 * building, so the opponent always knows it is coming, but not where the
 * beacon stands. Read it from the full state; it exposes nothing else.
 */
export function stormClocks(state: Readonly<GameState>): StormClock[] {
  return ([0, 1] as const).flatMap((owner) =>
    stormBeacons(state, owner).map((beacon) => ({
      owner,
      construction: beacon.construction,
      charge: beacon.charge ?? 0,
    })),
  );
}

/**
 * Whether `owner` may call a storm from `beaconId` now. Shared by command
 * validation, execution (without queued commands), the button and the opponent.
 */
export function stormAvailability(
  state: Readonly<GameState>,
  owner: PlayerId,
  beaconId: unknown,
  includeQueued = true,
): CommandResult {
  const beacon = state.entities.find(
    (e) =>
      e.id === beaconId &&
      e.kind === "storm-beacon" &&
      e.owner === owner &&
      e.health > 0,
  );
  if (!beacon) return { ok: false, reason: "Select your Storm Beacon." };
  if (beacon.construction > 0)
    return {
      ok: false,
      reason: "The Storm Beacon is still under construction.",
    };
  if ((beacon.charge ?? 0) > 0)
    return { ok: false, reason: "The Storm Beacon is still charging." };
  if (
    includeQueued &&
    state.commands.some(
      (c) =>
        c.type === "storm-strike" &&
        c.playerId === owner &&
        c.beaconId === beaconId,
    )
  )
    return { ok: false, reason: "A storm is already being called." };
  return { ok: true };
}

export function validateStorm(
  state: Readonly<GameState>,
  owner: PlayerId,
  beaconId: unknown,
  tileX: unknown,
  tileY: unknown,
): CommandResult {
  if (!validStrikeTile(state as GameState, tileX, tileY))
    return { ok: false, reason: "Choose a tile inside the battlefield." };
  return stormAvailability(state, owner, beaconId);
}

/** Calls the storm: the beacon starts charging again and the square is marked. */
export function scheduleStorm(state: GameState, command: StormCommand): void {
  const { playerId: owner, beaconId, tileX, tileY } = command;
  if (
    !validStrikeTile(state, tileX, tileY) ||
    !stormAvailability(state, owner, beaconId, false).ok
  )
    return;
  const beacon = state.entities.find((e) => e.id === beaconId)!;
  beacon.charge = STORM_CHARGE_TICKS;
  state.storms.push({
    owner,
    beaconId,
    tileX,
    tileY,
    impactTick: state.tick + STORM_WARNING_TICKS,
  });
}

/** The `beacon` behavior: build, then charge until a storm is ready. */
export function updateBeacon(beacon: Entity): void {
  if (beacon.construction > 0) {
    beacon.construction--;
    return;
  }
  if ((beacon.charge ?? 0) > 0) beacon.charge = (beacon.charge ?? 0) - 1;
}

/**
 * Lands every storm due this tick. It strikes units and buildings of both
 * players on any tile of the square, including the headquarters; a storm
 * already called still lands if its beacon is destroyed meanwhile. An
 * enemy's tunnel entrance is spared while its connection is unfinished
 * (`protectedTunnel`), as every other weapon spares it. A strongpoint
 * (garrison) overlapping any tile of the square takes one hit per storm, not
 * one per covered tile; occupants are sheltered unless the strongpoint
 * collapses, as with every other area weapon.
 */
export function resolveStorms(
  state: GameState,
  observer?: DamageObserver,
): void {
  if (!state.storms.length) return;
  state.storms = state.storms.filter((storm) => {
    if (storm.impactTick !== state.tick) return true;
    const tiles = stormTiles(state, storm.tileX, storm.tileY);
    for (const target of state.entities)
      if (
        target.health > 0 &&
        // The shared construction rule: an enemy's tunnel is spared while
        // either end of its connection is unfinished, as with every weapon.
        !(target.owner !== storm.owner && protectedTunnel(state, target)) &&
        tiles.some(({ tileX, tileY }) => occupiesTile(target, tileX, tileY))
      )
        applyDamage(target, STORM_DAMAGE, observer);
    for (const building of state.garrisons ?? [])
      if (
        tiles.some(({ tileX, tileY }) => garrisonCovers(building, tileX, tileY))
      )
        damageGarrison(state, building, STORM_DAMAGE);
    const center = tileCenter(storm.tileX, storm.tileY);
    state.events.push({
      tick: state.tick,
      type: "storm-impact",
      entityId: storm.beaconId,
      owner: storm.owner,
      from: center,
      to: center,
    });
    return false;
  });
}
