import {
  TILE,
  type BridgeSpan,
  type CommandResult,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import {
  BRIDGE_DAMAGE_PERCENT,
  BRIDGE_HEALTH,
  DEFINITIONS,
  TARGET_RULES,
  TERRAIN_BRIDGE,
  TERRAIN_WATER,
  canAttack,
  domainOf,
  findBridgeSpans,
  spanCentre,
} from "@bac/content";
import { isGroundUnit, isUnit, tileOf } from "../buildings/occupancy";
import { setOrder } from "../orders";
import { weaponDamage } from "../research";
import { moveIntoArea } from "./movement";
import { reveal } from "./camouflage";
import { bridgeSpotted } from "./siege";
import { event } from "../events";
import { isAirborne } from "../targeting";
import { isSetUp } from "./combat";
import { smokeBlocksPoint } from "./smoke";

/**
 * Destructible bridges (#594). A bridge span is not an entity: it belongs to
 * neither player, so it never appears in automatic target scans, outcome
 * counts or fog-of-war entity filtering. It is damaged only by an explicit
 * `attack-bridge` order and by airstrike missiles. At 0 health its tiles turn
 * into water at once: ground units standing on it are destroyed, ground
 * units whose route crosses it plan a new one, and ships sail through.
 */

/**
 * Whether `kind` may be ordered to attack a bridge. Only units whose update
 * runs through `updateCombatUnit` carry the order out, so a kind with its own
 * update path is left out: a UAV (`munitions`, #589) flies and fires under
 * `updateUav`, which knows only move and attack orders.
 */
export function canDemolish(kind: Entity["kind"]): boolean {
  const def = DEFINITIONS[kind];
  return (
    def.behavior === "combat" &&
    def.munitions === undefined &&
    canAttack(kind) &&
    def.weapon !== undefined &&
    (def.targets ?? ["ground"]).includes("ground") &&
    // A restricted weapon may hit a bridge where it may hit a building.
    (TARGET_RULES[kind]?.ordered.includes("building") ?? true)
  );
}

export function intactBridge(
  state: Readonly<GameState>,
  bridgeId: unknown,
): BridgeSpan | undefined {
  return state.bridges.find((span) => span.id === bridgeId && span.health > 0);
}

/** The intact bridge on tile (tileX, tileY), if any. */
export function bridgeAt(
  state: Readonly<GameState>,
  tileX: number,
  tileY: number,
): BridgeSpan | undefined {
  if (tileX < 0 || tileY < 0 || tileX >= state.map.width) return undefined;
  const tile = tileY * state.map.width + tileX;
  return state.bridges.find(
    (span) => span.health > 0 && span.tiles.includes(tile),
  );
}

function explored(
  state: Readonly<GameState>,
  player: PlayerId,
  span: BridgeSpan,
): boolean {
  const seen = state.explored[player];
  return span.tiles.some((tile) => seen?.[tile] === 1);
}

export function validateAttackBridge(
  state: Readonly<GameState>,
  playerId: PlayerId,
  entityIds: unknown,
  bridgeId: unknown,
): CommandResult {
  if (
    !Array.isArray(entityIds) ||
    entityIds.length < 1 ||
    entityIds.length > 200 ||
    entityIds.some((id) => !Number.isSafeInteger(id))
  )
    return { ok: false, reason: "Select at least one unit." };
  const units = entityIds.map((id) => state.entities.find((e) => e.id === id));
  if (units.some((e) => !e || e.owner !== playerId || !isUnit(e)))
    return { ok: false, reason: "Orders require your own units." };
  if (units.some((e) => e?.tunnel))
    return {
      ok: false,
      reason: "Underground units automatically continue to the opposite exit.",
    };
  if (units.some((e) => !canDemolish(e!.kind)))
    return { ok: false, reason: "Selected units cannot attack a bridge." };
  const span = intactBridge(state, bridgeId);
  // A destroyed, missing or unexplored bridge receives the same rejection.
  if (!span || !explored(state, playerId, span))
    return { ok: false, reason: "Choose an intact bridge you have explored." };
  return { ok: true };
}

export function applyAttackBridge(
  state: GameState,
  command: Extract<GameCommand, { type: "attack-bridge" }>,
  entities: readonly Entity[],
): void {
  if (!intactBridge(state, command.bridgeId)) return;
  for (const entity of entities)
    if (canDemolish(entity.kind))
      setOrder(entity, { type: "attack-bridge", bridgeId: command.bridgeId });
}

/** The point of a tile square nearest to `point`. */
function nearestOnTile(point: Point, tile: number, width: number): Point {
  const tileX = tile % width,
    tileY = (tile - tileX) / width;
  return {
    x: Math.max(tileX * TILE, Math.min(point.x, (tileX + 1) * TILE)),
    y: Math.max(tileY * TILE, Math.min(point.y, (tileY + 1) * TILE)),
  };
}

/** The point of the span nearest to `point` (ties: lowest tile index). */
export function nearestBridgePoint(
  point: Point,
  span: BridgeSpan,
  width: number,
): Point {
  let best = nearestOnTile(point, span.tiles[0]!, width);
  let bestSq = (best.x - point.x) ** 2 + (best.y - point.y) ** 2;
  for (const tile of span.tiles) {
    const near = nearestOnTile(point, tile, width);
    const sq = (near.x - point.x) ** 2 + (near.y - point.y) ** 2;
    if (sq < bestSq) {
      best = near;
      bestSq = sq;
    }
  }
  return best;
}

/** Whether `point` is within `range` of any part of the span (integer math). */
export function inBridgeRange(
  point: Point,
  span: BridgeSpan,
  width: number,
  range: number,
): boolean {
  const near = nearestBridgePoint(point, span, width);
  return (near.x - point.x) ** 2 + (near.y - point.y) ** 2 <= range * range;
}

/** Damage one shot from `attacker` deals to a bridge, never below 1. */
export function bridgeShotDamage(
  state: Readonly<GameState>,
  attacker: Entity,
): number {
  const weapon = DEFINITIONS[attacker.kind].weapon;
  const raw = weaponDamage(state, attacker);
  if (!weapon || raw <= 0) return 0;
  return Math.max(
    1,
    Math.floor((raw * BRIDGE_DAMAGE_PERCENT[weapon.class] + 50) / 100),
  );
}

/**
 * Carries out an `attack-bridge` order: close in until the weapon reaches
 * the span, then fire on cooldown. A weapon that needs a spotter holds fire,
 * keeping the order, until its side currently sees a tile of the span, as it
 * would at any other target; it holds fire the same way until set up and
 * while a smoke edge lies between it and the span. The order ends when the
 * span is gone or no route brings the unit into range.
 */
export function updateBridgeAttack(state: GameState, entity: Entity): void {
  if (entity.order.type !== "attack-bridge") return;
  const span = intactBridge(state, entity.order.bridgeId);
  if (!span) {
    setOrder(entity, { type: "idle" });
    return;
  }
  const { width } = state.map;
  const def = DEFINITIONS[entity.kind];
  const weapon = def.weapon;
  const reload = entity.weapon;
  if (!weapon || !reload) return;
  if (inBridgeRange(entity, span, width, weapon.range)) {
    if (entity.movement) {
      entity.movement.path = [];
      entity.movement.pathGoal = "";
      entity.movement.blockedTicks = 0;
    }
    const aim = nearestBridgePoint(entity, span, width);
    entity.facing = Math.atan2(aim.y - entity.y, aim.x - entity.x);
    // Each rule below keeps the order and the reload, as at any other target:
    // a weapon that needs a spotter waits until its side sees the span; one
    // that needs setting up waits until the unit has stood still long enough
    // (see `isSetUp`); and across a smoke edge (#630) it waits until shooter
    // and aim point are on the same side. The aim point is `aim`, the point
    // of the span nearest the shooter, which is also where the shot lands.
    if (def.needsSpotter && !bridgeSpotted(state, entity.owner, span)) return;
    if (!isSetUp(state, entity)) return;
    if (smokeBlocksPoint(state, entity, aim)) return;
    if (reload.nextAttack > state.tick) return;
    // Firing gives a camouflaged unit away, as at any other target (#321).
    reveal(entity);
    reload.nextAttack = state.tick + weapon.cooldown;
    event(state, "shot", entity, aim);
    damageBridge(state, span, bridgeShotDamage(state, entity), entity.owner);
    return;
  }
  // A flyer has no route to an area: it heads straight for the nearest
  // point of the span until that is within its weapon range. Ground units
  // and ships keep planning their own route into range.
  const result = moveIntoArea(
    state,
    entity,
    `bridge:${span.id}`,
    (point) => inBridgeRange(point, span, width, weapon.range),
    isAirborne(entity) ? nearestBridgePoint(entity, span, width) : undefined,
  );
  if (result === "unreachable") setOrder(entity, { type: "idle" });
}

/**
 * Deals `amount` to the span; `owner` is the side that dealt it. At 0 health
 * the span collapses on the spot, so the rest of the tick already sees water.
 */
export function damageBridge(
  state: GameState,
  span: BridgeSpan,
  amount: number,
  owner: PlayerId,
): void {
  if (span.health <= 0 || amount <= 0) return;
  span.health = Math.max(0, span.health - amount);
  if (span.health === 0) collapse(state, span, owner);
}

/** Tiles from `a` to `b` along a straight (or diagonal) passage. */
function passageTiles(state: Readonly<GameState>, a: Point, b: Point) {
  const from = tileOf(a),
    to = tileOf(b);
  const steps = Math.max(
    Math.abs(to.tileX - from.tileX),
    Math.abs(to.tileY - from.tileY),
  );
  const tiles: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = from.tileX + Math.sign(to.tileX - from.tileX) * i;
    const y = from.tileY + Math.sign(to.tileY - from.tileY) * i;
    tiles.push(y * state.map.width + x);
  }
  return tiles;
}

function collapse(state: GameState, span: BridgeSpan, owner: PlayerId): void {
  const { width } = state.map;
  const tiles = new Set(span.tiles);
  for (const tile of span.tiles) state.map.terrain[tile] = TERRAIN_WATER;
  const onSpan = (point: Point) => {
    const { tileX, tileY } = tileOf(point);
    return tiles.has(tileY * width + tileX);
  };
  for (const entity of state.entities) {
    if (entity.health <= 0) continue;
    const ground = isGroundUnit(entity) && domainOf(entity.kind) === "ground";
    // Ground units on the span fall with it; `resolveOutcome` counts them
    // as lost. Ships under it and flyers above it are unharmed. A Harvester's
    // cargo sinks with it: a salvage pile on water could never be collected.
    if (ground && onSpan(entity)) {
      entity.health = 0;
      entity.cargo = 0;
      delete entity.cargoValue;
      continue;
    }
    if (
      entity.order.type === "attack-bridge" &&
      entity.order.bridgeId === span.id
    ) {
      setOrder(entity, { type: "idle" });
      continue;
    }
    const movement = entity.movement;
    if (!ground || !movement) continue;
    // A route or a single-file crossing over the span is no longer valid:
    // plan again from where the unit stands.
    const plan = entity.passageMove;
    if (
      plan &&
      passageTiles(state, plan.entry, plan.exit).some((t) => tiles.has(t))
    ) {
      delete entity.passageMove;
      movement.path = [];
      movement.pathGoal = "";
    } else if (movement.path.some(onSpan)) {
      movement.path = [];
      movement.pathGoal = "";
    }
  }
  state.mines = state.mines.filter(
    (mine) => !tiles.has(mine.tileY * width + mine.tileX),
  );
  const at = { x: span.x, y: span.y };
  // `entityId` is required on every BattleEvent and many consumers treat it
  // as an entity id (camouflage concealment, feed and effect lookups). A
  // bridge is not an entity, so its id lives in `bridgeId`. Entity ids start
  // at 1, so 0 never matches or conceals a real entity; making `entityId`
  // optional would widen the type for every other event kind instead.
  state.events.push({
    tick: state.tick,
    type: "bridge-destroyed",
    entityId: 0,
    bridgeId: span.id,
    from: at,
    to: at,
    owner,
  });
}

/**
 * Checks the snapshot's bridge spans against its terrain, or, for a snapshot
 * made before #594, finds them in the terrain at full health. An intact span
 * must lie on bridge tiles and a collapsed one on water; every bridge tile
 * must belong to an intact span, and an `attack-bridge` order must name one.
 */
export function restoreBridges(state: GameState): void {
  if (!Object.hasOwn(state, "bridges")) {
    state.bridges = findBridgeSpans(state.map);
    return;
  }
  const invalid = () => new Error("Invalid bridges in snapshot");
  const { width, height, terrain } = state.map;
  const spans: unknown = state.bridges;
  if (!Array.isArray(spans)) throw invalid();
  const owner = new Map<number, BridgeSpan>();
  spans.forEach((span: BridgeSpan, index) => {
    if (
      !span ||
      typeof span !== "object" ||
      Object.keys(span).length !== 5 ||
      span.id !== index + 1 ||
      !Number.isSafeInteger(span.health) ||
      span.health < 0 ||
      span.health > BRIDGE_HEALTH ||
      !Array.isArray(span.tiles) ||
      span.tiles.length === 0 ||
      !span.tiles.every(
        (tile, i) =>
          Number.isSafeInteger(tile) &&
          tile >= 0 &&
          tile < width * height &&
          (i === 0 || tile > span.tiles[i - 1]!) &&
          terrain[tile] ===
            (span.health > 0 ? TERRAIN_BRIDGE : TERRAIN_WATER) &&
          !owner.has(tile),
      )
    )
      throw invalid();
    const centre = spanCentre(span.tiles, width);
    if (span.x !== centre.x || span.y !== centre.y) throw invalid();
    for (const tile of span.tiles) owner.set(tile, span);
  });
  terrain.forEach((tile, i) => {
    if (tile === TERRAIN_BRIDGE && !owner.get(i)) throw invalid();
  });
  for (const entity of state.entities)
    if (
      entity.order?.type === "attack-bridge" &&
      !intactBridge(state, entity.order.bridgeId)
    )
      throw invalid();
}
