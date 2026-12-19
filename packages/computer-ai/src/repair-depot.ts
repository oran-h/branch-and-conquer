import type { Entity, GameCommand, GameState, PlayerId } from "@bac/shared";
import { TILE, type Point } from "@bac/shared";
import {
  DEFINITIONS,
  FOOTPRINT,
  HEADQUARTERS_CLEARANCE_TILES,
  hasWeapon,
  isHarvester,
} from "@bac/content";
import {
  authorizedBuildTiles,
  buildCooldownRemaining,
  canEnterRepairDepot,
  distance,
  placementCheck,
} from "@bac/simulation";
import { findHomeThreat } from "./raids";

/** It builds one only after this tick: the opening is for the army. */
export const REPAIR_DEPOT_FROM_TICK = 3000;
/** It looks for a site only this often, since each check costs a flood fill. */
const EVERY_TICKS = 100;
/** Credits it keeps beyond the depot's price, for reinforcements. */
const RESERVE = 200;
/** Sites it tries, farthest from the enemy first. */
const CANDIDATES = 40;
/** Half the depot's side, in tiles: a 3×3 hangar has 1. */
const DEPOT_HALF = FOOTPRINT["repair-depot"];
/**
 * The nearest ring a depot's centre can use: past the headquarters'
 * footprint, its kept-clear exits and the depot's own half (5 tiles).
 */
const NEAREST_RING =
  FOOTPRINT.headquarters + HEADQUARTERS_CLEARANCE_TILES + DEPOT_HALF + 1;
/** The farthest ring it looks at, still inside its starting ground. */
const FARTHEST_RING = 7;
/** Vehicles other than Harvesters it fields before a depot is worth it. */
const MIN_VEHICLES = 2;
/** A vehicle below this share of its health is worth repairing. */
export const DEPOT_HEALTH_SHARE = 0.5;
/** A vehicle hit within this many ticks is still fighting (5 seconds). */
export const DEPOT_CALM_TICKS = 100;
/** A vehicle with an enemy fighter this close is still fighting (8 tiles). */
export const DEPOT_DANGER_RADIUS = 8 * TILE;
/** At most this many vehicles in or on their way to the depot. */
const DEPOT_SLOTS = 2;

/**
 * The opponent's Repair Depot (#747): at most one, once it fields at least
 * two vehicles besides Harvesters, after the opening, with credits to spare
 * and nothing else under construction this tick. It looks every 100 ticks
 * for a site whose whole 3×3 footprint is its own ground, 5 to 7 tiles from
 * its headquarters, farthest from the enemy first, so the depot and the
 * vehicle inside are safer, and takes the first one the player's own
 * placement rules accept.
 */
export function planRepairDepot(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  enemy: Point,
  credits: number,
  building: boolean,
): GameCommand[] {
  const own = seen.entities.filter((e) => e.owner === playerId);
  if (
    building ||
    buildCooldownRemaining(seen, playerId) > 0 ||
    seen.tick < REPAIR_DEPOT_FROM_TICK ||
    seen.tick % EVERY_TICKS !== 0 ||
    credits < DEFINITIONS["repair-depot"].cost + RESERVE ||
    own.some((e) => e.kind === "repair-depot") ||
    own.filter((e) => canEnterRepairDepot(e) && !isHarvester(e.kind)).length <
      MIN_VEHICLES
  )
    return [];
  const hx = Math.floor(hq.x / TILE),
    hy = Math.floor(hq.y / TILE);
  const ex = Math.floor(enemy.x / TILE),
    ey = Math.floor(enemy.y / TILE);
  const sites: { x: number; y: number; away: number }[] = [];
  const allowed = authorizedBuildTiles(seen, playerId, "repair-depot");
  const owned = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < seen.map.width &&
    y < seen.map.height &&
    allowed[y * seen.map.width + x] === 1;
  for (let dy = -FARTHEST_RING; dy <= FARTHEST_RING; dy++)
    for (let dx = -FARTHEST_RING; dx <= FARTHEST_RING; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < NEAREST_RING) continue;
      const x = hx + dx,
        y = hy + dy;
      // Only its own ground can take a building (#365): a cheap filter over
      // the whole footprint before the full placement check.
      let mine = true;
      for (let fy = -DEPOT_HALF; fy <= DEPOT_HALF && mine; fy++)
        for (let fx = -DEPOT_HALF; fx <= DEPOT_HALF && mine; fx++)
          mine = owned(x + fx, y + fy);
      if (mine) sites.push({ x, y, away: (x - ex) ** 2 + (y - ey) ** 2 });
    }
  sites.sort((a, b) => b.away - a.away || a.y - b.y || a.x - b.x);
  for (const { x, y } of sites.slice(0, CANDIDATES))
    if (
      placementCheck(seen, playerId, "repair-depot", x, y, {
        includeQueued: true,
      }).ok
    )
      return [
        {
          playerId,
          tick: seen.tick,
          type: "build",
          buildingKind: "repair-depot",
          tileX: x,
          tileY: y,
        },
      ];
  return [];
}

/**
 * Sends the opponent's damaged vehicles to its finished Repair Depot (#747),
 * but only between fights: a vehicle below half health goes when it has not
 * been hit for 5 seconds, no enemy fighter it can see is within 8 tiles, and
 * neither its headquarters nor a Harvester is under threat (then everyone
 * stays to defend). The most damaged go first, keeping at most two in or on
 * their way to the depot, counting every vehicle already sent, so the army
 * stays in the field. Placed after its
 * other plans, its order wins for the vehicles it picks this decision.
 */
export function planDepotVisits(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
): GameCommand[] {
  const depot = seen.entities
    .filter(
      (e) =>
        e.owner === playerId &&
        e.kind === "repair-depot" &&
        e.health > 0 &&
        e.construction === 0,
    )
    .sort((a, b) => a.id - b.id)[0];
  if (!depot) return [];
  const units = seen.entities.filter(
    (e) => e.owner === playerId && e.health > 0,
  );
  if (
    findHomeThreat(
      seen,
      playerId,
      hq,
      units.filter((e) => isHarvester(e.kind)),
    )
  )
    return [];
  const enemies = seen.entities.filter(
    (e) => e.owner !== playerId && e.health > 0 && hasWeapon(e.kind),
  );
  const calm = (unit: Entity) =>
    seen.tick - unit.lastAttackedTick > DEPOT_CALM_TICKS &&
    !enemies.some((e) => distance(e, unit) <= DEPOT_DANGER_RADIUS);
  const candidates = units
    .filter(
      (e) =>
        canEnterRepairDepot(e) &&
        e.health < e.maxHealth * DEPOT_HEALTH_SHARE &&
        calm(e),
    )
    .sort(
      (a, b) => a.health / a.maxHealth - b.health / b.maxHealth || a.id - b.id,
    );
  // Every vehicle already ordered into this depot keeps its place, still a
  // candidate or not, so new orders only fill what is left of one inside
  // plus one on the way. Committed vehicles still worth repairing get their
  // order again, so a plan earlier in this decision cannot pull them away;
  // the free places go to the most damaged of the others.
  const committed = new Set(
    units
      .filter(
        (e) =>
          e.order.type === "enter-repair-depot" && e.order.depotId === depot.id,
      )
      .map((e) => e.id),
  );
  const free = Math.max(
    0,
    DEPOT_SLOTS - (depot.repairBay ? 1 : 0) - committed.size,
  );
  const chosen = [
    ...candidates.filter((e) => committed.has(e.id)),
    ...candidates.filter((e) => !committed.has(e.id)).slice(0, free),
  ].sort(
    (a, b) => a.health / a.maxHealth - b.health / b.maxHealth || a.id - b.id,
  );
  if (!chosen.length) return [];
  return [
    {
      playerId,
      tick: seen.tick,
      type: "enter-repair-depot",
      entityIds: chosen.map((e) => e.id),
      depotId: depot.id,
    },
  ];
}
