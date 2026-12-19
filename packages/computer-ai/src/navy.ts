import type {
  Entity,
  GameCommand,
  GameState,
  PlayerId,
  Point,
} from "@bac/shared";
import { TILE } from "@bac/shared";
import {
  DEFINITIONS,
  MAX_SHIPS_PER_PORT,
  domainOf,
  isHarvester,
} from "@bac/content";
import {
  authorizedBuildTiles,
  buildCooldownRemaining,
  canStand,
  canTarget,
  distance,
  siteCheck,
} from "@bac/simulation";

/** The opponent starts to think about a port from this tick (2 minutes). */
export const NAVY_FROM_TICK = 2400;
/** It needs this many ground fighters and 2 harvesters first, so the army and economy come first. */
export const NAVY_MIN_FIGHTERS = 5;
/** Only the first few candidate sites are checked, each check is a flood fill. */
const SITES_CHECKED = 6;
/** The port is placed and the ships sent at these tick multiples. */
const BUILD_EVERY = 100;
/** The ships are given new orders at these tick multiples. */
const ORDER_EVERY = 100;
/** A firing position is taken a little inside the weapon range, so a ship need not stand at its edge. */
const RANGE_MARGIN = 500;

const SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/**
 * The legal site nearest to the opponent's headquarters for a port: open
 * ground on a bank of its connected territory, on ground it has explored, found
 * with the same `siteCheck` the player's placement uses. Undefined when it has
 * not explored a bank yet (its scout does that).
 */
export function portSite(
  seen: GameState,
  playerId: PlayerId,
  hq: Entity,
  sitesChecked = SITES_CHECKED,
): { tileX: number; tileY: number } | undefined {
  for (const { x, y } of portBanks(seen, playerId, hq).slice(0, sitesChecked))
    if (siteCheck(seen, playerId, "port", x, y).ok)
      return { tileX: x, tileY: y };
  return undefined;
}

/**
 * Explored open bank tiles on the opponent's own territory connected to its
 * headquarters (#365), nearest first. One flood fill; `siteCheck` is left to
 * `portSite`, so deciding whether to save stays cheap.
 */
function portBanks(
  seen: GameState,
  playerId: PlayerId,
  hq: Entity,
): { x: number; y: number; reach: number }[] {
  const { width, height, terrain } = seen.map;
  const explored = seen.explored[playerId];
  const allowed = authorizedBuildTiles(seen, playerId, "port");
  const home = { x: hq.x / TILE, y: hq.y / TILE };
  const wet = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && terrain[y * width + x] === 2;
  const banks: { x: number; y: number; reach: number }[] = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (terrain[i] !== 0 || explored[i] !== 1 || allowed[i] !== 1) continue;
      if (!SIDES.some(([dx, dy]) => wet(x + dx, y + dy))) continue;
      banks.push({
        x,
        y,
        reach: Math.hypot(x + 0.5 - home.x, y + 0.5 - home.y),
      });
    }
  return banks.sort((a, b) => a.reach - b.reach || a.y - b.y || a.x - b.x);
}

export interface NavyPlan {
  /** Hold back credits from ground units: a port or the first ship is next. */
  saving: boolean;
  commands: GameCommand[];
}

/**
 * The opponent's naval strategy, with the same commands as the player: once
 * its army and economy stand it saves for a port on the nearest legal bank,
 * trains a few Gunboats, and sends them with each attack wave towards the
 * player's headquarters (an order to land goes to the nearest water). It
 * decides only from what it has explored and seen.
 */
export function navyPlan(
  seen: GameState,
  playerId: PlayerId,
  hq: Entity,
  units: readonly Entity[],
  groundFighters: number,
  enemy: Point,
): NavyPlan {
  const base = { playerId, tick: seen.tick };
  const commands: GameCommand[] = [];
  const credits = seen.players[playerId].credits;
  const port = units.find((e) => e.kind === "port");
  const harvesters = units.filter((e) => e.kind === "harvester").length;
  if (!port) {
    const ready =
      seen.tick >= NAVY_FROM_TICK &&
      groundFighters >= NAVY_MIN_FIGHTERS &&
      harvesters >= 2;
    // Save only while its territory reaches a bank (#365): it may have none
    // until its ground reaches the river. The full site check runs only when
    // it tries to build.
    if (!ready || portBanks(seen, playerId, hq).length === 0)
      return { saving: false, commands };
    if (seen.tick % BUILD_EVERY !== 0)
      return { saving: credits < DEFINITIONS.port.cost, commands };
    const site = portSite(seen, playerId, hq);
    if (!site) return { saving: false, commands };
    if (
      credits >= DEFINITIONS.port.cost &&
      buildCooldownRemaining(seen, playerId) === 0
    )
      commands.push({ ...base, type: "build", buildingKind: "port", ...site });
    return { saving: credits < DEFINITIONS.port.cost, commands };
  }
  if (port.construction > 0) return { saving: false, commands };
  const ships = units.filter((e) => e.kind === "gunboat");
  const inYard = port.queue.length;
  if (
    ships.length + inYard < MAX_SHIPS_PER_PORT &&
    inYard === 0 &&
    credits >= DEFINITIONS.gunboat.cost
  )
    commands.push({
      ...base,
      type: "produce",
      headquartersId: port.id,
      kind: "gunboat",
    });
  // The first ship is worth saving for; later ones are bought from the surplus.
  const saving =
    ships.length + inYard === 0 && credits < DEFINITIONS.gunboat.cost;
  if (ships.length && seen.tick % ORDER_EVERY === 0)
    commands.push(...shipOrders(seen, playerId, ships, enemy));
  return { saving, commands };
}

/** How much a piece is worth to a ship: other ships and the port, then Harvesters, then buildings. */
function worth(e: Entity): number {
  if (domainOf(e.kind) === "water" || e.kind === "port") return 4;
  if (isHarvester(e.kind)) return 3;
  if (DEFINITIONS[e.kind].category === "building") return 2;
  return 1;
}

/** Every water tile (open water and under a bridge), as tile centers. */
function waterTiles(seen: GameState): Point[] {
  const { width, height } = seen.map;
  const tiles: Point[] = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (canStand(seen, "water", x, y))
        tiles.push({ x: (x + 0.5) * TILE, y: (y + 0.5) * TILE });
  return tiles;
}

/**
 * The water tile from which ships can hit the most that is worth hitting: the
 * pieces it has seen, within the fleet's shortest range of the tile, weighted by what
 * they are. A tile with nothing in reach scores nothing, so the ships are not
 * sent to a bank where they could only sit (an enemy base far from the river
 * is out of their reach). Ties go to the tile nearest the ships.
 */
export function firingPosition(
  seen: GameState,
  playerId: PlayerId,
  ships: readonly Entity[],
): { point: Point; score: number } | undefined {
  if (!ships.length) return undefined;
  const targets = seen.entities.filter(
    (e) =>
      e.owner !== playerId &&
      e.health > 0 &&
      ships.every((ship) => canTarget(ship, e)),
  );
  if (!targets.length) return undefined;
  const reach =
    Math.min(...ships.map((ship) => DEFINITIONS[ship.kind].weapon!.range)) -
    RANGE_MARGIN;
  const center = {
    x: ships.reduce((sum, e) => sum + e.x, 0) / ships.length,
    y: ships.reduce((sum, e) => sum + e.y, 0) / ships.length,
  };
  let best: { point: Point; score: number } | undefined;
  for (const point of waterTiles(seen)) {
    let score = 0;
    for (const target of targets)
      if (distance(point, target) <= reach + DEFINITIONS[target.kind].radius)
        score += worth(target);
    if (score === 0) continue;
    const closer =
      !best ||
      score > best.score ||
      (score === best.score &&
        distance(point, center) < distance(best.point, center));
    if (closer) best = { point, score };
  }
  return best;
}

/**
 * Orders for the ships: to the firing position with the most in reach, or,
 * when nothing it has seen is in reach of the water, a patrol along the river
 * to the water nearest the player's headquarters, where they see more and
 * shoot whatever comes into range. They never aim at a land point they can not
 * reach, which is how they used to end up sitting on the bank.
 */
export function shipOrders(
  seen: GameState,
  playerId: PlayerId,
  ships: readonly Entity[],
  enemy: Point,
): GameCommand[] {
  // Each hull type uses its own range: a rifle craft must close in while the
  // Warship can bombard from farther out.
  const kinds = [...new Set(ships.map((ship) => ship.kind))];
  if (kinds.length > 1)
    return kinds.flatMap((kind) =>
      shipOrders(
        seen,
        playerId,
        ships.filter((ship) => ship.kind === kind),
        enemy,
      ),
    );
  const base = { playerId, tick: seen.tick };
  const position = firingPosition(seen, playerId, ships);
  if (position) {
    const idle = ships.filter(
      (e) =>
        !(
          e.order.type === "attack-move" &&
          distance(e.order.destination, position.point) < 2 * TILE
        ) && distance(e, position.point) > RANGE_MARGIN / 2,
    );
    return idle.length
      ? [
          {
            ...base,
            type: "attack-move",
            entityIds: idle.map((e) => e.id),
            destination: position.point,
          },
        ]
      : [];
  }
  let front: Point | undefined;
  for (const point of waterTiles(seen))
    if (!front || distance(point, enemy) < distance(front, enemy))
      front = point;
  const walkers = ships.filter((e) => e.order.type !== "patrol");
  return front && walkers.length
    ? [
        {
          ...base,
          type: "patrol",
          entityIds: walkers.map((e) => e.id),
          destination: front,
        },
      ]
    : [];
}
