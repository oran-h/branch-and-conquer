import {
  TILE,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
  type RouteTile,
} from "@bac/shared";
import { RECON_COST, isHarvester } from "@bac/content";
import {
  commandCost,
  headquarters,
  other,
  reconAvailability,
} from "@bac/simulation";
import type { Entity } from "@bac/shared";

/**
 * The opponent's recon drone rule (#370). It uses the same command, price and
 * one-in-flight limit as the player and decides only from what it observes:
 * once a minute after the opening, while it has still not found the enemy
 * headquarters and can spare the credits, it flies one pass from its base
 * toward where it expects that base (`enemy`, its mirrored start), so its
 * attacks can aim at what it has seen.
 */

/** No recon pass before two minutes, like the strike drone. */
export const FIRST_RECON_TICK = 2400;
/** At most one decision a minute (a multiple of every decision interval). */
export const RECON_INTERVAL = 1200;
/** Credits kept for production after paying for a pass. */
export const RECON_RESERVE = 300;
/** Waypoints at these shares of the way from its base to the enemy. */
const ROUTE_SHARES = [0.45, 0.8] as const;

/** A two-waypoint route from `from` toward `to`, on the battlefield. */
export function reconRoute(
  state: Readonly<GameState>,
  from: Point,
  to: Point,
): RouteTile[] {
  const clamp = (value: number, size: number) =>
    Math.min(size - 1, Math.max(0, value));
  return ROUTE_SHARES.map((share) => ({
    tileX: clamp(
      Math.floor((from.x + (to.x - from.x) * share) / TILE),
      state.map.width,
    ),
    tileY: clamp(
      Math.floor((from.y + (to.y - from.y) * share) / TILE),
      state.map.height,
    ),
  }));
}

/**
 * Credits `playerId` still has to spend after its queued commands and the
 * commands this decision has already planned, priced in the order they will
 * be submitted, the way the engine reserves them (`availableCredits`). Reads
 * only; nothing is applied.
 */
export function plannedBudget(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  planned: readonly GameCommand[],
): number {
  let credits = seen.players[playerId].credits;
  let pendingHarvests = 0;
  for (const command of [...seen.commands, ...planned]) {
    if (command.playerId !== playerId) continue;
    credits -= commandCost(seen, command, playerId, pendingHarvests);
    if (command.type === "produce" && isHarvester(command.kind))
      pendingHarvests++;
  }
  return credits;
}

/**
 * The recon launch for this decision, if any. `planned` holds the commands
 * this decision returns before it: the pass is bought only from what they
 * leave, and only while `RECON_RESERVE` credits remain for production after
 * it, so it neither gets refused behind them nor spends that reserve.
 */
export function reconCommands(
  seen: GameState,
  playerId: PlayerId,
  hq: Entity,
  enemy: Point,
  base: { playerId: PlayerId; tick: number },
  planned: readonly GameCommand[] = [],
): GameCommand[] {
  if (seen.tick < FIRST_RECON_TICK || seen.tick % RECON_INTERVAL !== 0)
    return [];
  if (headquarters(seen, other(playerId))) return [];
  if (plannedBudget(seen, playerId, planned) < RECON_COST + RECON_RESERVE)
    return [];
  if (!reconAvailability(seen, playerId, hq.id).ok) return [];
  return [
    {
      ...base,
      type: "launch-recon",
      headquartersId: hq.id,
      route: reconRoute(seen, hq, enemy),
    },
  ];
}
