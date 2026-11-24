import type {
  BaseBlast,
  Entity,
  GameCommand,
  GameState,
  PlayerId,
  Point,
} from "@bac/shared";
import { TILE } from "@bac/shared";
import {
  BASE_BLAST_CHARGE_TICKS,
  BASE_BLAST_RADIUS,
  DEFINITIONS,
} from "@bac/content";
import {
  baseBlastAvailability,
  canTraverseElevation,
  chargingBaseBlasts,
  distance,
  isUnit,
  nearestWalkable,
  walkable,
} from "@bac/simulation";

/** The opponent's first attack wave, then one every this many ticks. */
export const FIRST_WAVE_TICK = 1800;
export const WAVE_EVERY = 600;

/** The first attack-wave tick at or after `tick`. */
export function nextWave(tick: number): number {
  return Math.max(FIRST_WAVE_TICK, Math.ceil(tick / WAVE_EVERY) * WAVE_EVERY);
}

/**
 * Ticks the opponent needs to notice an enemy blast (2.5 seconds), like a
 * player who has to look first. Most of a siege still gets out, but units
 * close to the center and slow Tanks are hit: with 1.25 seconds, a siege of
 * 18 units 3 to 5 tiles out escaped untouched (see base-blast-tactics.test.ts).
 */
export const REACTION_TICKS = 50;
/** It fires its own blast when this many enemy fighters are in its zone… */
export const SIEGE_UNITS = 3;
/** …and its headquarters is at or below this share of its health. */
export const SIEGE_HEALTH_SHARE = 0.85;

/** Units stay this far beyond the zone, so its edge is never close. */
const MARGIN = 2 * TILE;
const SAFE = BASE_BLAST_RADIUS + MARGIN;
/** After an enemy blast, units regroup this close to their headquarters. */
const HOME = 4 * TILE;

const headquartersOf = (state: GameState, owner: PlayerId) =>
  state.entities.find((e) => e.owner === owner && e.kind === "headquarters");

const fighter = (e: Entity) => DEFINITIONS[e.kind].behavior === "combat";

/** Where an order would take a unit: a destination or a target's position. */
function heading(state: GameState, unit: Entity): Point | undefined {
  const order = unit.order;
  if (order.type === "move" || order.type === "attack-move")
    return order.destination;
  if (order.type === "attack" || order.type === "escort") {
    const targetId = order.targetId;
    return state.entities.find((e) => e.id === targetId);
  }
  return undefined;
}

const clampTo = (state: GameState, point: Point): Point => {
  const clamp = (value: number, size: number) =>
    Math.round(Math.min(size * TILE - TILE / 2, Math.max(TILE / 2, value)));
  return {
    x: clamp(point.x, state.map.width),
    y: clamp(point.y, state.map.height),
  };
};

/**
 * Whether a ground unit can walk the straight line from `from` to `to`
 * without climbing a step of elevation that has no ramp, sampled every
 * quarter tile. Off such a line the walk goes around high ground and can
 * take too long to get out of the zone.
 */
function straightWay(state: GameState, from: Point, to: Point): boolean {
  const samples = Math.ceil((distance(from, to) / TILE) * 4);
  let lastX = Math.floor(from.x / TILE),
    lastY = Math.floor(from.y / TILE);
  for (let i = 1; i <= samples; i++) {
    const x = Math.floor((from.x + ((to.x - from.x) * i) / samples) / TILE),
      y = Math.floor((from.y + ((to.y - from.y) * i) / samples) / TILE);
    if (!canTraverseElevation(state, lastX, lastY, x, y)) return false;
    lastX = x;
    lastY = y;
  }
  return true;
}

/** Turns tried, in order, when the straight way out ends on blocked ground. */
const TURNS = [0, 1, -1, 2, -2, 3, -3, 4, -4, 6, -6].map(
  (step) => (step * Math.PI) / 12,
);

/**
 * A walkable point beyond the zone, straight away from its center through
 * the unit; a unit at the very center runs in the `away` direction. When
 * that point is a building, water or rock, or the straight line to it
 * climbs a cliff (see `straightWay`), it turns 15° at a time to
 * either side (up to 90°) before taking the nearest walkable tile, so the
 * order is never redirected to a spot by a building inside the zone.
 */
function escape(
  state: GameState,
  center: Point,
  unit: Entity,
  away: Point,
): Point {
  let dx = unit.x - center.x,
    dy = unit.y - center.y;
  if (Math.hypot(dx, dy) < 1) {
    dx = away.x - center.x;
    dy = away.y - center.y;
  }
  const angle = Math.atan2(dy, dx),
    reach = SAFE + TILE;
  let straight: Point | undefined;
  for (const turn of TURNS) {
    const point = clampTo(state, {
      x: center.x + Math.cos(angle + turn) * reach,
      y: center.y + Math.sin(angle + turn) * reach,
    });
    straight ??= point;
    if (
      distance(point, center) >= SAFE &&
      walkable(state, Math.floor(point.x / TILE), Math.floor(point.y / TILE)) &&
      straightWay(state, unit, point)
    )
      return point;
  }
  return nearestWalkable(state, straight!) ?? straight!;
}

/** Charging blasts this player knows about: its own at once, enemy ones late. */
function noticed(state: GameState, playerId: PlayerId): BaseBlast[] {
  return chargingBaseBlasts(state).filter(
    (blast) =>
      blast.owner === playerId ||
      state.tick - blast.startTick >= REACTION_TICKS,
  );
}

/**
 * Stage one: while a Base Blast it has noticed charges (an enemy one, or
 * its own), moves this player's units that are in or near its zone, or
 * ordered into it, straight out of it; units already moving to a safe point
 * are left alone. Returns undefined when no such blast is charging, and the
 * (possibly empty) retreat orders otherwise, so the opponent gives no other
 * orders that could send units back in until it has gone off.
 */
export function baseBlastRetreat(
  state: GameState,
  playerId: PlayerId,
): GameCommand[] | undefined {
  const blasts = noticed(state, playerId);
  if (!blasts.length) return undefined;
  const own = headquartersOf(state, playerId),
    enemy = headquartersOf(state, playerId === 0 ? 1 : 0);
  const centers = blasts
    .map((blast) => state.entities.find((e) => e.id === blast.headquartersId))
    .filter((hq): hq is Entity => !!hq);
  const commands: GameCommand[] = [];
  for (const unit of state.entities) {
    if (
      unit.owner !== playerId ||
      unit.health <= 0 ||
      unit.tunnel ||
      !isUnit(unit)
    )
      continue;
    const order = heading(state, unit);
    for (const center of centers) {
      const inDanger =
        distance(unit, center) < SAFE ||
        (order !== undefined && distance(order, center) < SAFE);
      if (!inDanger) continue;
      // Already leaving: a move whose destination is safely outside.
      if (
        unit.order.type === "move" &&
        distance(unit.order.destination, center) >= SAFE
      )
        break;
      // From its own blast it runs towards the enemy; otherwise home.
      const away = (center.owner === playerId ? enemy : own) ?? unit;
      commands.push({
        type: "move",
        playerId,
        tick: state.tick,
        entityIds: [unit.id],
        destination: escape(state, center, unit, away),
      });
      break;
    }
  }
  return commands;
}

/**
 * Stage two: after an enemy blast has gone off, and until the next attack
 * wave, sends this player's fighters that are away from home back to their
 * headquarters, so a broken siege stays broken for a while. A fighter
 * already on its way home, or attacking something, is left alone.
 */
export function regroupAfterBlast(
  state: GameState,
  playerId: PlayerId,
): GameCommand[] {
  const own = headquartersOf(state, playerId),
    enemy = headquartersOf(state, playerId === 0 ? 1 : 0);
  if (!own || !enemy) return [];
  const regrouping = state.baseBlasts.some((blast) => {
    const done = blast.startTick + BASE_BLAST_CHARGE_TICKS;
    return (
      blast.owner !== playerId &&
      state.tick >= done &&
      state.tick < nextWave(done)
    );
  });
  if (!regrouping) return [];
  // In front of the base, towards the enemy, so units don't block production.
  const toward = Math.hypot(enemy.x - own.x, enemy.y - own.y) || 1,
    spot = clampTo(state, {
      x: own.x + ((enemy.x - own.x) / toward) * 3 * TILE,
      y: own.y + ((enemy.y - own.y) / toward) * 3 * TILE,
    });
  const commands: GameCommand[] = [];
  for (const unit of state.entities) {
    if (
      unit.owner !== playerId ||
      unit.health <= 0 ||
      unit.tunnel ||
      !fighter(unit)
    )
      continue;
    if (distance(unit, own) <= HOME + 2 * TILE) continue;
    const order = unit.order;
    if (order.type === "attack" || order.type === "attack-move") continue;
    if (order.type === "move" && distance(order.destination, own) <= HOME)
      continue;
    commands.push({
      type: "move",
      playerId,
      tick: state.tick,
      entityIds: [unit.id],
      destination: spot,
    });
  }
  return commands;
}

/**
 * The opponent's own Base Blast: when its headquarters has been hit and at
 * least `SIEGE_UNITS` enemy fighters are inside its zone, it starts the
 * blast (once per match, like the player).
 */
export function siegeBlast(
  state: GameState,
  playerId: PlayerId,
): GameCommand | undefined {
  const hq = headquartersOf(state, playerId);
  if (!hq || hq.health > hq.maxHealth * SIEGE_HEALTH_SHARE) return undefined;
  if (!baseBlastAvailability(state, playerId, hq.id).ok) return undefined;
  const besiegers = state.entities.filter(
    (e) =>
      e.owner !== playerId &&
      !e.tunnel &&
      e.health > 0 &&
      fighter(e) &&
      distance(e, hq) <= BASE_BLAST_RADIUS,
  );
  if (besiegers.length < SIEGE_UNITS) return undefined;
  return {
    type: "base-blast",
    playerId,
    tick: state.tick,
    headquartersId: hq.id,
  };
}
