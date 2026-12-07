import { isFrozen } from "./pin";
import type { DamageObserver } from "../entities";
import {
  TILE,
  type CommandResult,
  type DroneFlight,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import {
  DEFINITIONS,
  DRONE_BLAST_TILES,
  DRONE_CENTER_DAMAGE,
  DRONE_EDGE_DAMAGE,
  DRONE_HEALTH,
  DRONE_INTERCEPT_WEAPONS,
  DRONE_MAX_STOCK,
  DRONE_RENEW_TICKS,
  DRONE_SPEED,
  DRONE_VISION,
  tileCenter,
} from "@bac/content";
import { applyDamage } from "../entities";
import { playerSlot } from "../geometry";
import { garrisonCovers } from "../garrisons/state";
import { damageGarrison } from "../garrisons/damage";
import { occupiesTile } from "../buildings/occupancy";
import { weaponDamage } from "../research";
import { validStrikeTile } from "./airstrikes";
import { isExplored, isVisible } from "./vision";
import { reveal } from "./camouflage";
import { protectedTunnel } from "../tunnels/protection";
import { weaponCooldown } from "./combat-stim";
import { isSetUp } from "./combat";

/**
 * Strike drones (#159). Each player holds a small stock that renews over
 * time. A drone launches from the headquarters, flies straight to a target
 * tile and explodes there: heavy damage on that tile, less on the eight
 * around it, to everything except headquarters. Rifle-armed units and
 * defenses in range shoot drones down on the way.
 */

/** Drones `owner` can still launch, net of launches already queued. */
export function dronesReady(state: Readonly<GameState>, owner: PlayerId) {
  const queued = state.commands.filter(
    (c) => c.type === "launch-drone" && c.playerId === owner,
  ).length;
  return state.players[owner].drones - queued;
}

export function droneAvailability(
  state: Readonly<GameState>,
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
  const ready = includeQueued
    ? dronesReady(state, owner)
    : state.players[owner].drones;
  if (ready <= 0) return { ok: false, reason: "No strike drone ready." };
  return { ok: true };
}

/**
 * Whether `owner` may aim a drone at a tile: only at ground that side has
 * explored, as agreed on #159 for fog of war. A drone still sees what it
 * flies over on the way.
 */
export function droneTargetExplored(
  state: Readonly<GameState>,
  owner: PlayerId,
  tileX: number,
  tileY: number,
): boolean {
  return isExplored(state, owner, tileX, tileY);
}

export function launchDrone(
  state: GameState,
  command: Extract<GameCommand, { type: "launch-drone" }>,
): void {
  const { playerId: owner, headquartersId, tileX, tileY } = command;
  if (
    !droneAvailability(state, owner, headquartersId, false).ok ||
    !validStrikeTile(state, tileX, tileY) ||
    !droneTargetExplored(state, owner, tileX, tileY)
  )
    return;
  const hq = state.entities.find((e) => e.id === headquartersId)!;
  const player = state.players[owner];
  // Spending from a full stock starts the renewal clock.
  if (player.drones >= DRONE_MAX_STOCK)
    player.nextDroneTick = state.tick + DRONE_RENEW_TICKS;
  player.drones--;
  const flight = {
    id: state.nextId++,
    owner,
    headquartersId,
    x: hq.x,
    y: hq.y,
    tileX,
    tileY,
    health: DRONE_HEALTH,
    launchTick: state.tick,
  };
  state.drones.push(flight);
  state.events.push({
    tick: state.tick,
    type: "drone-launch",
    entityId: flight.id,
    owner,
    from: { x: hq.x, y: hq.y },
    to: tileCenter(tileX, tileY),
  });
}

/** Renews stock: one drone per DRONE_RENEW_TICKS while below the maximum. */
function renewStock(state: GameState): void {
  for (const player of state.players) {
    if (player.drones >= DRONE_MAX_STOCK) {
      player.nextDroneTick = state.tick + DRONE_RENEW_TICKS;
      continue;
    }
    if (state.tick >= player.nextDroneTick) {
      player.drones++;
      player.nextDroneTick = state.tick + DRONE_RENEW_TICKS;
    }
  }
}

/**
 * A drone's own vision: its owner explores every tile whose centre lies
 * within DRONE_VISION of it, like a unit's vision (systems/vision.ts).
 */
function droneVision(state: GameState, drone: DroneFlight): void {
  const { width, height } = state.map;
  const explored = playerSlot(state.explored, drone.owner);
  const reach = DRONE_VISION * DRONE_VISION;
  const left = Math.max(0, Math.floor((drone.x - DRONE_VISION) / TILE)),
    right = Math.min(width - 1, Math.floor((drone.x + DRONE_VISION) / TILE)),
    top = Math.max(0, Math.floor((drone.y - DRONE_VISION) / TILE)),
    bottom = Math.min(height - 1, Math.floor((drone.y + DRONE_VISION) / TILE));
  for (let y = top; y <= bottom; y++) {
    const dy = y * TILE + TILE / 2 - drone.y;
    for (let x = left; x <= right; x++) {
      const dx = x * TILE + TILE / 2 - drone.x;
      if (dx * dx + dy * dy <= reach) explored[y * width + x] = 1;
    }
  }
}

/**
 * Whether a strike drone's blast can damage `entity`. Headquarters are
 * immune, and so is anything that evades airstrikes (the Aircraft): the
 * drone's blast is a ground blast like a missile's. The opponent's target
 * scoring uses the same rule, so it never values what the blast spares.
 */
export function droneBlastCanHit(
  entity: Pick<Entity, "kind" | "health">,
): boolean {
  return (
    entity.kind !== "headquarters" &&
    entity.health > 0 &&
    !DEFINITIONS[entity.kind].evadesAirstrikes
  );
}

/**
 * Whether `entity` can shoot a drone down right now: strike drones here,
 * recon drones in recon.ts. Unlike high-altitude air units (`Aircraft`,
 * `Anti-Tank Drone`), low-altitude drones are intercepted by surface
 * rapid-fire weapons (`DRONE_INTERCEPT_WEAPONS`: Flak Trucks, Turrets,
 * Sentinels, Shielded Sentinels, Medics) (#159, #429).
 */
export function interceptor(state: GameState, entity: Entity): boolean {
  const definition = DEFINITIONS[entity.kind];
  return (
    entity.health > 0 &&
    !entity.ambush &&
    !isFrozen(state, entity) &&
    !entity.tunnel &&
    entity.construction === 0 &&
    (definition.behavior === "combat" || definition.behavior === "defense") &&
    definition.weapon !== undefined &&
    entity.weapon !== undefined &&
    // The weapon class decides, not `targets`: a rifle tracks a small, low
    // drone even where it cannot reach an Attack Helicopter (#328), whose
    // rifle-armed ground-only pieces (Sentinels, Medics) still stop a drone.
    // Explicit overrides admit the Iron Dome (#474) and exclude the Attack
    // Dog's rifle-class bite (#696); other weapons keep the class rule.
    (definition.interceptsDrones ??
      DRONE_INTERCEPT_WEAPONS.includes(definition.weapon.class)) &&
    // Ground-attack aircraft fly above the strike drone and only aim downward.
    (definition.layer ?? "ground") === "ground" &&
    weaponDamage(state, entity) > 0 &&
    entity.weapon.nextAttack <= state.tick &&
    // A weapon that needs setting up holds fire at drones too (#253).
    isSetUp(state, entity)
  );
}

/**
 * The blast: every entity in the area is hit once, except headquarters and
 * pieces that evade airstrikes.
 */
function explode(
  state: GameState,
  owner: PlayerId,
  tileX: number,
  tileY: number,
  observer?: DamageObserver,
): void {
  for (const building of state.garrisons ?? []) {
    let damage = garrisonCovers(building, tileX, tileY)
      ? DRONE_CENTER_DAMAGE
      : 0;
    for (let dy = -DRONE_BLAST_TILES; dy <= DRONE_BLAST_TILES && !damage; dy++)
      for (let dx = -DRONE_BLAST_TILES; dx <= DRONE_BLAST_TILES; dx++)
        if (garrisonCovers(building, tileX + dx, tileY + dy)) {
          damage = DRONE_EDGE_DAMAGE;
          break;
        }
    if (damage) damageGarrison(state, building, damage);
  }
  for (const target of state.entities) {
    if (
      !droneBlastCanHit(target) ||
      (target.owner !== owner && protectedTunnel(state, target))
    )
      continue;
    let damage = 0;
    if (occupiesTile(target, tileX, tileY)) damage = DRONE_CENTER_DAMAGE;
    else
      for (
        let dy = -DRONE_BLAST_TILES;
        dy <= DRONE_BLAST_TILES && !damage;
        dy++
      )
        for (let dx = -DRONE_BLAST_TILES; dx <= DRONE_BLAST_TILES; dx++)
          if (occupiesTile(target, tileX + dx, tileY + dy)) {
            damage = DRONE_EDGE_DAMAGE;
            break;
          }
    if (damage) applyDamage(target, damage, observer);
  }
  const center = tileCenter(tileX, tileY);
  state.events.push({
    tick: state.tick,
    type: "strike-drone-impact",
    entityId: 0,
    owner,
    from: center,
    to: center,
  });
}

/**
 * One tick for every drone in flight, in launch order: rifle-armed enemies
 * and anti-air defenses in range fire at it first (spending their shot),
 * then it flies on and explodes when it reaches its target.
 */
export function resolveDrones(
  state: GameState,
  observer?: DamageObserver,
): void {
  renewStock(state);
  if (!state.drones.length) return;
  state.drones = state.drones.filter((drone) => {
    for (const entity of state.entities) {
      if (drone.health <= 0) break;
      if (entity.owner === drone.owner || !interceptor(state, entity)) continue;
      // Like any shot, only at what the shooter's side can observe: a drone
      // over ground it sees now (#358).
      if (
        !isVisible(
          state,
          entity.owner,
          Math.floor(drone.x / TILE),
          Math.floor(drone.y / TILE),
        )
      )
        continue;
      const range = DEFINITIONS[entity.kind].weapon!.range;
      const dx = drone.x - entity.x,
        dy = drone.y - entity.y;
      if (dx * dx + dy * dy > range * range) continue;
      entity.facing = Math.atan2(dy, dx);
      // Firing at a drone gives a camouflaged unit away, like any shot (#321).
      reveal(entity);
      entity.weapon!.nextAttack = state.tick + weaponCooldown(state, entity);
      drone.health -= weaponDamage(state, entity);
      state.events.push({
        tick: state.tick,
        type: "intercept",
        entityId: entity.id,
        owner: entity.owner,
        from: { x: entity.x, y: entity.y },
        to: { x: drone.x, y: drone.y },
      });
    }
    if (drone.health <= 0) {
      state.events.push({
        tick: state.tick,
        type: "drone-down",
        entityId: drone.id,
        owner: drone.owner,
        from: { x: drone.x, y: drone.y },
        to: { x: drone.x, y: drone.y },
      });
      return false;
    }
    const target = tileCenter(drone.tileX, drone.tileY);
    const dx = target.x - drone.x,
      dy = target.y - drone.y;
    const length = Math.hypot(dx, dy);
    if (length <= DRONE_SPEED) {
      drone.x = target.x;
      drone.y = target.y;
      // It sees the blast it causes.
      droneVision(state, drone);
      explode(state, drone.owner, drone.tileX, drone.tileY, observer);
      return false;
    }
    drone.x += Math.round((dx / length) * DRONE_SPEED);
    drone.y += Math.round((dy / length) * DRONE_SPEED);
    droneVision(state, drone);
    return true;
  });
}

const safeInteger = (value: unknown, min: number, max: number) =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= min &&
  value <= max;

/**
 * Whether a restored flight has every field this rule reads, in range:
 * an id from the entity sequence, a real player, a position on the
 * battlefield, a target tile on it, remaining health and a launch tick
 * no later than now.
 */
function validFlight(
  state: Readonly<GameState>,
  drone: unknown,
): drone is DroneFlight {
  if (typeof drone !== "object" || drone === null || Array.isArray(drone))
    return false;
  const flight = drone as Record<string, unknown>;
  const { width, height } = state.map;
  return (
    safeInteger(flight.id, 1, state.nextId - 1) &&
    safeInteger(flight.owner, 0, state.players.length - 1) &&
    safeInteger(flight.headquartersId, 0, state.nextId - 1) &&
    safeInteger(flight.x, 0, width * TILE) &&
    safeInteger(flight.y, 0, height * TILE) &&
    validStrikeTile(state as GameState, flight.tileX, flight.tileY) &&
    safeInteger(flight.health, 1, DRONE_HEALTH) &&
    safeInteger(flight.launchTick, 0, state.tick)
  );
}

/**
 * Restores drone state for snapshots made before drones existed, and
 * rejects malformed stock or flights.
 */
export function restoreDrones(state: GameState): void {
  if (!Object.hasOwn(state, "drones")) state.drones = [];
  if (!Array.isArray(state.drones)) throw new Error("Invalid drone flights");
  const ids = new Set<number>();
  for (const drone of state.drones) {
    if (!validFlight(state, drone) || ids.has(drone.id))
      throw new Error("Invalid drone flight");
    ids.add(drone.id);
  }
  for (const player of state.players) {
    if (!Object.hasOwn(player, "drones")) {
      // A legacy match is given the opening stock now, earning more on the
      // same schedule from this tick.
      player.drones = 1;
      player.nextDroneTick = state.tick + DRONE_RENEW_TICKS;
    }
    if (
      !Number.isSafeInteger(player.drones) ||
      player.drones < 0 ||
      player.drones > DRONE_MAX_STOCK ||
      !Number.isSafeInteger(player.nextDroneTick)
    )
      throw new Error("Invalid drone stock");
  }
}
