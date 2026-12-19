import type { Entity, GameCommand, GameState, PlayerId } from "@bac/shared";
import { DEFINITIONS, TERRITORY } from "@bac/content";
import {
  authorizedBuildTiles,
  buildCooldownRemaining,
  headquarters,
  other,
  placementCheck,
  tileOf,
} from "@bac/simulation";
import { TILE } from "@bac/shared";
import { NAVY_FROM_TICK, NAVY_MIN_FIGHTERS } from "./navy";

/** Forward Turrets the opponent keeps at most (#365). */
export const MAX_FORWARD_TURRETS = 2;
/** It tries one forward build at most this often, like a Port. */
const BUILD_EVERY = 100;
/** A forward deposit already guarded by its own Turret within this many tiles is skipped. */
const GUARDED_TILES = 4;
/**
 * Candidate tiles around a forward deposit, in a fixed order (the ring two
 * tiles out), so the choice is deterministic.
 */
const RING: readonly (readonly [number, number])[] = [
  [2, 0],
  [-2, 0],
  [0, 2],
  [0, -2],
  [2, 1],
  [2, -1],
  [-2, 1],
  [-2, -1],
  [1, 2],
  [-1, 2],
  [1, -2],
  [-1, -2],
];

/**
 * The opponent's forward building with territory (#365): once its army and
 * economy stand and it has credits to spare, and it is not saving for a
 * Port, it places a Turret beside a deposit on its own territory connected
 * to its headquarters, beyond its starting ground, keeping at most
 * MAX_FORWARD_TURRETS. It decides from what it has observed and checks
 * every site with the player's own `placementCheck`, so it only issues
 * commands the rules accept.
 */
export function frontierPlan(
  seen: GameState,
  playerId: PlayerId,
  hq: Entity,
  units: readonly Entity[],
  groundFighters: number,
  /** True while it saves for a Port or orders one this tick: the Port comes first. */
  portFirst: boolean,
  /** Credits left after pending and earlier planned purchases this tick. */
  remainingCredits = seen.players[playerId].credits,
): GameCommand[] {
  const harvesters = units.filter((e) => e.kind === "harvester").length;
  const surplus =
    remainingCredits >= DEFINITIONS.turret.cost + DEFINITIONS.tank.cost;
  if (
    portFirst ||
    !surplus ||
    buildCooldownRemaining(seen, playerId) > 0 ||
    seen.tick < NAVY_FROM_TICK ||
    seen.tick % BUILD_EVERY !== 0 ||
    groundFighters < NAVY_MIN_FIGHTERS ||
    harvesters < 2
  )
    return [];
  const home = tileOf(hq);
  const beyondStart = (x: number, y: number) =>
    (x - home.tileX) ** 2 + (y - home.tileY) ** 2 >
    TERRITORY.startRadiusTiles ** 2;
  const turrets = units.filter((e) => e.kind === "turret");
  const forward = turrets.filter((t) => {
    const { tileX, tileY } = tileOf(t);
    return beyondStart(tileX, tileY);
  });
  if (forward.length >= MAX_FORWARD_TURRETS) return [];

  const { width } = seen.map;
  const connected = authorizedBuildTiles(seen, playerId, "turret");
  const enemyHq = headquarters(seen, other(playerId));
  const enemy = enemyHq
    ? tileOf(enemyHq)
    : {
        tileX: seen.map.width - 1 - home.tileX,
        tileY: seen.map.height - 1 - home.tileY,
      };
  const deposits = seen.map.deposits
    .map((d) => ({
      id: d.id,
      amount: d.amount,
      x: Math.floor(d.x / TILE),
      y: Math.floor(d.y / TILE),
    }))
    .filter(
      (d) =>
        d.amount > 0 &&
        connected[d.y * width + d.x] === 1 &&
        beyondStart(d.x, d.y) &&
        !turrets.some((t) => {
          const { tileX, tileY } = tileOf(t);
          return (tileX - d.x) ** 2 + (tileY - d.y) ** 2 <= GUARDED_TILES ** 2;
        }),
    )
    // Nearest the enemy first: that is where its ground is most at risk.
    .sort(
      (a, b) =>
        (a.x - enemy.tileX) ** 2 +
          (a.y - enemy.tileY) ** 2 -
          ((b.x - enemy.tileX) ** 2 + (b.y - enemy.tileY) ** 2) || a.id - b.id,
    );
  for (const deposit of deposits)
    for (const [dx, dy] of RING) {
      const tileX = deposit.x + dx,
        tileY = deposit.y + dy;
      if (
        placementCheck(seen, playerId, "turret", tileX, tileY, {
          includeQueued: true,
        }).ok
      )
        return [
          {
            playerId,
            tick: seen.tick,
            type: "build",
            buildingKind: "turret",
            tileX,
            tileY,
          },
        ];
    }
  return [];
}
