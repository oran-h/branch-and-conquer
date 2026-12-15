import {
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import {
  CAMOUFLAGE_REVEAL_DISTANCE,
  CAMOUFLAGE_UNITS_PER_USE,
  DEFINITIONS,
  TERRAIN_FOREST,
  tileCenter,
} from "@bac/content";
import { DEFENSE_RADIUS, HARVESTER_GUARD_RADIUS } from "./profiles";
import {
  camouflageAvailable,
  canTarget,
  distance,
  effectiveAttackRange,
  findPath,
  isCamouflaged,
  isSentinel,
  other,
  validateCommand,
  walkable,
} from "@bac/simulation";

/**
 * The opponent's camouflage (#600, the mechanic is #321). Hard keeps a
 * small stock by leaving one idle Sentinel at a forest edge near home, and
 * spends a charge on attacking Sentinels just before they meet the enemy,
 * so they may take an uncontested opening shot: the cloak still ends on
 * firing, damage or a close enemy, and area damage still hits them.
 * Stateless, like the mines:
 * each decision is derived from the observed state and the opponent's own
 * stock, so snapshots and replays continue identically.
 */

/** It sends a gatherer while its stock is below this (of the limit of 5). */
export const CAMOUFLAGE_TARGET_STOCK = 2;

/** A gathering spot is at most this many tiles from its headquarters. */
export const CAMOUFLAGE_HOME_TILES = 10;

/** It looks for a path for at most this many would-be gatherers. */
export const GATHERER_CANDIDATES = 3;

/** It keeps this many fighters before sending one off to gather. */
export const MIN_FIGHTERS_FOR_CAMOUFLAGE = 4;

/**
 * An attacker hides once a seen enemy is within its weapon range plus this
 * much: about 24 ticks of walking for a Sentinel, well inside the cloak's
 * 100, so the cloak still holds when it opens fire.
 */
export const CAMOUFLAGE_APPROACH = 2000;

type Tile = { tileX: number; tileY: number };

/** Whether `tile` or one of its eight neighbours is forest. */
function besideForest(seen: Readonly<GameState>, tile: Tile): boolean {
  const { width, height, terrain } = seen.map;
  for (let y = tile.tileY - 1; y <= tile.tileY + 1; y++)
    for (let x = tile.tileX - 1; x <= tile.tileX + 1; x++)
      if (
        x >= 0 &&
        y >= 0 &&
        x < width &&
        y < height &&
        terrain[y * width + x] === TERRAIN_FOREST
      )
        return true;
  return false;
}

const tileOf = (point: { x: number; y: number }): Tile => ({
  tileX: Math.floor(point.x / TILE),
  tileY: Math.floor(point.y / TILE),
});

/**
 * Where its gatherer stands: the explored, walkable tile beside a forest
 * nearest its headquarters, within CAMOUFLAGE_HOME_TILES; ties go to the
 * lower row, then column. Undefined when no forest is that close to home.
 */
export function camouflageSpot(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
): Tile | undefined {
  const home = tileOf(hq);
  const explored = seen.explored[playerId];
  const { width, height } = seen.map;
  let best: { tile: Tile; distance: number } | undefined;
  for (let dy = -CAMOUFLAGE_HOME_TILES; dy <= CAMOUFLAGE_HOME_TILES; dy++)
    for (let dx = -CAMOUFLAGE_HOME_TILES; dx <= CAMOUFLAGE_HOME_TILES; dx++) {
      const tile = { tileX: home.tileX + dx, tileY: home.tileY + dy };
      if (
        tile.tileX < 0 ||
        tile.tileY < 0 ||
        tile.tileX >= width ||
        tile.tileY >= height
      )
        continue;
      const at = tileCenter(tile.tileX, tile.tileY);
      const d = distance(at, hq);
      if (d > CAMOUFLAGE_HOME_TILES * TILE) continue;
      if (!explored?.[tile.tileY * width + tile.tileX]) continue;
      if (!walkable(seen as GameState, tile.tileX, tile.tileY)) continue;
      if (!besideForest(seen, tile)) continue;
      if (!best || d < best.distance) best = { tile, distance: d };
    }
  return best?.tile;
}

/**
 * Whether a seen enemy is within `unit`'s weapon range, where an idle unit
 * fires on its own: such a Sentinel is fighting, so it is not sent away.
 */
function inCombat(seen: Readonly<GameState>, playerId: PlayerId, unit: Entity) {
  const range = DEFINITIONS[unit.kind].weapon?.range ?? 0;
  // To the target's edge, with elevation and vantage bonuses, as in combat.
  return seen.entities.some(
    (e) =>
      e.owner !== playerId &&
      e.health > 0 &&
      distance(e, unit) <=
        effectiveAttackRange(seen, unit, e, range) + DEFINITIONS[e.kind].radius,
  );
}

/**
 * Idle home Sentinels currently gathering camouflage beside a forest (#600),
 * so sibling planners (such as defensive trenches) do not pull them off.
 */
export function camouflageGathererIds(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  fighters: readonly Entity[],
): number[] {
  if (seen.players[playerId].camouflage >= CAMOUFLAGE_TARGET_STOCK) return [];
  return fighters
    .filter(
      (e) =>
        isSentinel(e) &&
        e.health > 0 &&
        e.order.type === "idle" &&
        distance(e, hq) <= CAMOUFLAGE_HOME_TILES * TILE + TILE &&
        besideForest(seen, tileOf(e)),
    )
    .map((e) => e.id);
}

/**
 * Gathering (#600): while its stock is below CAMOUFLAGE_TARGET_STOCK, with
 * enough fighters and no threat at home, one idle Sentinel at home that no
 * other command this decision has ordered (`busy`), and that has a path
 * there, walks to the camouflage spot, where the ordinary
 * rule collects a charge while it stands idle. A Sentinel already walking
 * there, or standing idle beside a forest near home, is that gatherer, so
 * no second one is sent.
 */
export function planCamouflageGathering(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  fighters: readonly Entity[],
  busy: ReadonlySet<number>,
  underThreat: boolean,
): GameCommand[] {
  if (
    underThreat ||
    fighters.length < MIN_FIGHTERS_FOR_CAMOUFLAGE ||
    seen.players[playerId].camouflage >= CAMOUFLAGE_TARGET_STOCK
  )
    return [];
  const spot = camouflageSpot(seen, playerId, hq);
  if (!spot) return [];
  const target = tileCenter(spot.tileX, spot.tileY);
  const sentinels = fighters.filter((e) => isSentinel(e) && e.health > 0);
  const gathering = sentinels.some(
    (e) =>
      (e.order.type === "move" &&
        distance(e.order.destination, target) < TILE / 2) ||
      (e.order.type === "idle" &&
        distance(e, hq) <= CAMOUFLAGE_HOME_TILES * TILE + TILE &&
        besideForest(seen, tileOf(e))),
  );
  if (gathering) return [];
  const gatherer = sentinels
    .filter(
      (e) =>
        e.order.type === "idle" &&
        !busy.has(e.id) &&
        distance(e, hq) <= CAMOUFLAGE_HOME_TILES * TILE &&
        !inCombat(seen, playerId, e),
    )
    .sort((a, b) => distance(a, target) - distance(b, target) || a.id - b.id)
    .slice(0, GATHERER_CANDIDATES)
    // Only one that can walk there: an unreachable spot would otherwise
    // send a Sentinel off again every decision for nothing.
    .find((e) => findPath(seen as GameState, e, target).length > 0);
  if (!gatherer) return [];
  const command: GameCommand = {
    playerId,
    tick: seen.tick,
    type: "move",
    entityIds: [gatherer.id],
    destination: target,
  };
  return validateCommand(seen as GameState, command).ok ? [command] : [];
}

/**
 * The order a Sentinel will follow after this decision: the last command
 * planned for it earlier in the same decision (`planned`), as an order, or
 * else the order it has now. A command that is not an attack or an
 * attack-move (a move home, a stop, a garrison entry) gives no attack.
 */
function plannedOrder(
  unit: Entity,
  planned: readonly GameCommand[],
): Entity["order"] | undefined {
  let order: Entity["order"] | undefined = unit.order;
  for (const command of planned) {
    if (!("entityIds" in command) || !command.entityIds.includes(unit.id))
      continue;
    if (command.type === "attack-move")
      order = { type: "attack-move", destination: command.destination };
    else if (command.type === "attack")
      order = { type: "attack", targetId: command.targetId };
    else order = undefined;
  }
  return order;
}

/**
 * Whether a Sentinel's order is an attack rather than defense (#600). The
 * defense uses the same attack and attack-move orders, so the role comes
 * from where the order points: away from home (beyond DEFENSE_RADIUS of its
 * headquarters), and not at the threat the defense is answering, which may
 * be a raider at a Harvester far from home.
 */
function onOffense(
  seen: Readonly<GameState>,
  order: Entity["order"] | undefined,
  hq: Entity,
  threat: Entity | undefined,
): boolean {
  const point =
    order?.type === "attack-move"
      ? order.destination
      : order?.type === "attack"
        ? seen.entities.find((e) => e.id === order.targetId)
        : undefined;
  if (!order || !point || distance(point, hq) < DEFENSE_RADIUS) return false;
  if (!threat) return true;
  if (order.type === "attack" && order.targetId === threat.id) return false;
  return distance(point, threat) >= HARVESTER_GUARD_RADIUS;
}

/**
 * Spending (#600): at most one charge per decision, on up to
 * CAMOUFLAGE_UNITS_PER_USE attacking Sentinels (an attack-move or a raid's
 * attack) not already hidden, nearest the enemy first. Only on the way
 * in: the edge of the nearest seen enemy it can shoot is beyond the range
 * combat would give it against that enemy (with elevation and vantage
 * bonuses) but within CAMOUFLAGE_APPROACH of it, and no seen enemy unit is
 * within CAMOUFLAGE_REVEAL_DISTANCE, which would reveal it at once.
 * Defenders never spend: only a Sentinel whose order after this decision
 * is `onOffense` does, judged by the commands `planned` earlier in the same
 * decision, so a rallying Sentinel the defense has just taken keeps the
 * stock for the attacks it is gathered for.
 */
export function planCamouflageSpending(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  fighters: readonly Entity[],
  threat: Entity | undefined,
  planned: readonly GameCommand[] = [],
): GameCommand[] {
  if (camouflageAvailable(seen, playerId) < 1) return [];
  const enemies = seen.entities.filter(
    (e) => e.owner === other(playerId) && e.health > 0,
  );
  if (!enemies.length) return [];
  const approaching: { unit: Entity; distance: number }[] = [];
  for (const unit of fighters) {
    if (
      !isSentinel(unit) ||
      unit.health <= 0 ||
      isCamouflaged(seen, unit) ||
      !onOffense(seen, plannedOrder(unit, planned), hq, threat) ||
      // Still reloading from a shot: it is already in the fight.
      (unit.weapon?.nextAttack ?? 0) > seen.tick
    )
      continue;
    const range = DEFINITIONS[unit.kind].weapon?.range ?? 0;
    // How far each target it can shoot lies beyond the reach combat gives
    // it: to the target's edge, with elevation and vantage bonuses.
    let gap = Infinity;
    let revealed = false;
    for (const enemy of enemies) {
      const d = distance(enemy, unit);
      // Only units find a hidden unit; buildings never do.
      if (
        DEFINITIONS[enemy.kind].category === "unit" &&
        d <= CAMOUFLAGE_REVEAL_DISTANCE
      )
        revealed = true;
      if (canTarget(unit, enemy))
        gap = Math.min(
          gap,
          d -
            DEFINITIONS[enemy.kind].radius -
            effectiveAttackRange(seen, unit, enemy, range),
        );
    }
    // Already in range it is fighting, and its first shot is gone: the
    // cloak pays only on the way in.
    if (revealed || gap <= 0 || gap > CAMOUFLAGE_APPROACH) continue;
    approaching.push({ unit, distance: gap });
  }
  const hidden = approaching
    .sort((a, b) => a.distance - b.distance || a.unit.id - b.unit.id)
    .slice(0, CAMOUFLAGE_UNITS_PER_USE)
    .map((a) => a.unit.id);
  if (!hidden.length) return [];
  const command: GameCommand = {
    playerId,
    tick: seen.tick,
    type: "camouflage",
    entityIds: hidden,
  };
  return validateCommand(seen as GameState, command).ok ? [command] : [];
}
