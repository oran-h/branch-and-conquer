import {
  TILE,
  type CommandResult,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
  type ReconFlight,
  type RouteTile,
} from "@bac/shared";
import {
  DEFINITIONS,
  RECON_COST,
  RECON_ENDURANCE_TICKS,
  RECON_HEALTH,
  RECON_MAX_WAYPOINTS,
  RECON_MIN_WAYPOINTS,
  RECON_SIGHT,
  RECON_SPEED,
  tileCenter,
} from "@bac/content";
import { availableCredits } from "../commands/available-credits";
import { weaponDamage } from "../research";
import { validStrikeTile } from "./airstrikes";
import { reveal } from "./camouflage";
import { interceptor } from "./drones";
import { weaponCooldown } from "./combat-stim";
import { isVisible } from "./vision";

/**
 * Recon drones (#370). A headquarters ability: the player chooses a route of
 * two to four waypoint tiles, and a drone flies it once, in order, for a
 * limited time. While it flies it is a live sight source: enemies within
 * RECON_SIGHT are observed (see `canObserve`), but nothing is explored, so
 * they return to the shroud once it moves on or is gone. Weapons that can
 * aim at the air shoot it down, as they do strike drones.
 */

/** Whether `route` is two to four tiles on the battlefield. */
export function validRoute(
  state: GameState,
  route: unknown,
): route is RouteTile[] {
  return (
    Array.isArray(route) &&
    route.length >= RECON_MIN_WAYPOINTS &&
    route.length <= RECON_MAX_WAYPOINTS &&
    route.every(
      (tile) =>
        typeof tile === "object" &&
        tile !== null &&
        !Array.isArray(tile) &&
        Object.keys(tile).length === 2 &&
        validStrikeTile(
          state,
          (tile as Record<string, unknown>).tileX,
          (tile as Record<string, unknown>).tileY,
        ),
    )
  );
}

export function reconAvailability(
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
    state.recons.some((r) => r.owner === owner) ||
    (includeQueued &&
      state.commands.some(
        (c) => c.type === "launch-recon" && c.playerId === owner,
      ))
  )
    return { ok: false, reason: "A recon drone is already flying." };
  const credits = includeQueued
    ? availableCredits(state, owner)
    : state.players[owner].credits;
  if (credits < RECON_COST) return { ok: false, reason: "Not enough credits." };
  return { ok: true };
}

export function launchRecon(
  state: GameState,
  command: Extract<GameCommand, { type: "launch-recon" }>,
): void {
  const { playerId: owner, headquartersId, route } = command;
  if (
    !reconAvailability(state, owner, headquartersId, false).ok ||
    !validRoute(state, route)
  )
    return;
  const hq = state.entities.find((e) => e.id === headquartersId)!;
  state.players[owner].credits -= RECON_COST;
  const flight: ReconFlight = {
    id: state.nextId++,
    owner,
    headquartersId,
    x: hq.x,
    y: hq.y,
    route: route.map(({ tileX, tileY }) => ({ tileX, tileY })),
    leg: 0,
    health: RECON_HEALTH,
    launchTick: state.tick,
    endTick: state.tick + RECON_ENDURANCE_TICKS,
  };
  state.recons.push(flight);
  state.events.push({
    tick: state.tick,
    type: "recon-launch",
    entityId: flight.id,
    owner,
    from: { x: hq.x, y: hq.y },
    to: tileCenter(route[0]!.tileX, route[0]!.tileY),
  });
}

/** Whether one of `player`'s recon drones currently sees `point`. */
export function reconSees(
  state: Readonly<GameState>,
  player: PlayerId,
  point: Point,
): boolean {
  const reach = RECON_SIGHT * RECON_SIGHT;
  return (state.recons ?? []).some((r) => {
    if (r.owner !== player) return false;
    const dx = point.x - r.x,
      dy = point.y - r.y;
    return dx * dx + dy * dy <= reach;
  });
}

/**
 * One tick for every recon drone in flight, in launch order: air-capable
 * rifles that can see it fire first (spending their shot), then it flies on
 * along its route. It is removed when shot down, at its last waypoint, or
 * when its endurance runs out.
 */
export function resolveRecons(state: GameState): void {
  if (!state.recons.length) return;
  state.recons = state.recons.filter((recon) => {
    for (const entity of state.entities) {
      if (recon.health <= 0) break;
      if (entity.owner === recon.owner || !interceptor(state, entity)) continue;
      // Like any shot, only at what the shooter's side can observe: a recon
      // drone over ground it sees now (#358), or in its own recon's sight.
      if (
        !isVisible(
          state,
          entity.owner,
          Math.floor(recon.x / TILE),
          Math.floor(recon.y / TILE),
        ) &&
        !reconSees(state, entity.owner, recon)
      )
        continue;
      const range = DEFINITIONS[entity.kind].weapon!.range;
      const dx = recon.x - entity.x,
        dy = recon.y - entity.y;
      if (dx * dx + dy * dy > range * range) continue;
      entity.facing = Math.atan2(dy, dx);
      // Firing at a recon drone gives a camouflaged unit away, like any
      // shot (#321); a recon drone is not a unit, so nothing else would.
      reveal(entity);
      entity.weapon!.nextAttack = state.tick + weaponCooldown(state, entity);
      recon.health -= weaponDamage(state, entity);
      state.events.push({
        tick: state.tick,
        type: "intercept",
        entityId: entity.id,
        owner: entity.owner,
        from: { x: entity.x, y: entity.y },
        to: { x: recon.x, y: recon.y },
      });
    }
    if (recon.health <= 0) {
      state.events.push({
        tick: state.tick,
        type: "recon-down",
        entityId: recon.id,
        owner: recon.owner,
        from: { x: recon.x, y: recon.y },
        to: { x: recon.x, y: recon.y },
      });
      return false;
    }
    if (state.tick >= recon.endTick) return false;
    // Fly up to RECON_SPEED this tick, through as many waypoints as it
    // reaches, so the speed is the same around corners.
    let budget = RECON_SPEED;
    while (budget > 0 && recon.leg < recon.route.length) {
      const waypoint = recon.route[recon.leg]!;
      const target = tileCenter(waypoint.tileX, waypoint.tileY);
      const dx = target.x - recon.x,
        dy = target.y - recon.y;
      const length = Math.hypot(dx, dy);
      if (length <= budget) {
        recon.x = target.x;
        recon.y = target.y;
        recon.leg++;
        budget -= Math.ceil(length);
        continue;
      }
      recon.x += Math.round((dx / length) * budget);
      recon.y += Math.round((dy / length) * budget);
      budget = 0;
    }
    return recon.leg < recon.route.length;
  });
}

const safeInteger = (value: unknown, min: number, max: number) =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= min &&
  value <= max;

/** Whether a restored flight has every field this rule reads, in range. */
function validFlight(state: GameState, recon: unknown): recon is ReconFlight {
  if (typeof recon !== "object" || recon === null || Array.isArray(recon))
    return false;
  const flight = recon as Record<string, unknown>;
  const { width, height } = state.map;
  return (
    safeInteger(flight.id, 1, state.nextId - 1) &&
    safeInteger(flight.owner, 0, state.players.length - 1) &&
    safeInteger(flight.headquartersId, 0, state.nextId - 1) &&
    safeInteger(flight.x, 0, width * TILE) &&
    safeInteger(flight.y, 0, height * TILE) &&
    validRoute(state, flight.route) &&
    safeInteger(flight.leg, 0, (flight.route as unknown[]).length - 1) &&
    safeInteger(flight.health, 1, RECON_HEALTH) &&
    safeInteger(flight.launchTick, 0, state.tick) &&
    safeInteger(
      flight.endTick,
      flight.launchTick as number,
      (flight.launchTick as number) + RECON_ENDURANCE_TICKS,
    )
  );
}

/**
 * Restores recon flights: snapshots made before recon drones get none, and
 * malformed or duplicate flights are rejected.
 */
export function restoreRecons(state: GameState): void {
  if (!Object.hasOwn(state, "recons")) state.recons = [];
  if (!Array.isArray(state.recons)) throw new Error("Invalid recon flights");
  const ids = new Set<number>();
  for (const recon of state.recons) {
    if (!validFlight(state, recon) || ids.has(recon.id))
      throw new Error("Invalid recon flight");
    ids.add(recon.id);
  }
}
