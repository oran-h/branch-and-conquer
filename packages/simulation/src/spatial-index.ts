import {
  ELEVATION_HIGH_GROUND,
  ELEVATION_RANGE_BONUS,
  ELEVATION_VALLEY,
  TILE,
  VANTAGE_RANGE_BONUS,
  type Entity,
  type GameState,
} from "@bac/shared";
import { DEFINITIONS, FOOTPRINT, isBuildingKind } from "@bac/content";

/**
 * A per-tick grid of entities bucketed by tile, so "who is near this point?"
 * checks only nearby tiles instead of every entity (#260).
 *
 * It is derived data and never part of GameState: `step` builds it right
 * before the unit loop and drops it afterwards. Callers must give the same
 * answers with or without it: they apply their usual filters and tie-breaks
 * to the candidates, and fall back to `state.entities` when no index is active
 * (code outside the unit loop, or a test calling a system directly).
 */
interface SpatialIndex {
  state: GameState;
  /** The array and length it was built from; any change means a rebuild. */
  entities: Entity[];
  count: number;
  buckets: Map<number, Entity[]>;
  /** The first building in entity order whose footprint covers each tile. */
  structures: Map<number, Entity>;
}

const radii = Object.entries(DEFINITIONS).map(([kind, def]) => ({
  unit: !isBuildingKind(kind as keyof typeof DEFINITIONS),
  radius: def.radius,
}));
/** The largest radius of any entity, building or unit. */
export const MAX_RADIUS = Math.max(...radii.map((r) => r.radius));
/** The largest radius of a mobile unit. */
export const MAX_UNIT_RADIUS = Math.max(
  ...radii.filter((r) => r.unit).map((r) => r.radius),
);

/**
 * The most that terrain can add to a weapon's range: firing from high ground
 * into a valley, from a vantage point (see effectiveAttackRange).
 */
export const MAX_RANGE_BONUS =
  (ELEVATION_HIGH_GROUND - ELEVATION_VALLEY) * ELEVATION_RANGE_BONUS +
  VANTAGE_RANGE_BONUS;

/**
 * The one index in use, if any. Module-level on purpose: step is synchronous,
 * withSpatialIndex restores the previous value, and current() checks the
 * state, so nested calls or another GameState fall back to a plain scan.
 */
let active: SpatialIndex | undefined;
let enabled = true;

/**
 * Turns the index off (or back on) so a test can run the same scenario with a
 * plain scan and compare it tick for tick. Never used by the game itself.
 */
export function setSpatialIndexEnabled(on: boolean): void {
  enabled = on;
}

const keyOf = (x: number, y: number): number =>
  Math.floor(y / TILE) * 65536 + Math.floor(x / TILE);

function build(state: GameState): SpatialIndex {
  const buckets = new Map<number, Entity[]>();
  const structures = new Map<number, Entity>();
  for (const entity of state.entities) {
    const key = keyOf(entity.x, entity.y);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(entity);
    else buckets.set(key, [entity]);
    if (!isBuildingKind(entity.kind)) continue;
    // Same square as footprintCovers; buildings never move, so this stays true.
    const tileX = Math.floor(entity.x / TILE),
      tileY = Math.floor(entity.y / TILE),
      half = FOOTPRINT[entity.kind];
    for (let y = tileY - half; y <= tileY + half; y++)
      for (let x = tileX - half; x <= tileX + half; x++) {
        const tile = y * 65536 + x;
        if (!structures.has(tile)) structures.set(tile, entity);
      }
  }
  return {
    state,
    entities: state.entities,
    count: state.entities.length,
    buckets,
    structures,
  };
}

function current(state: GameState): SpatialIndex | undefined {
  if (!active || active.state !== state) return undefined;
  // Spawns push to the array and removals replace it; both are rare mid-loop.
  if (
    active.entities !== state.entities ||
    active.count !== state.entities.length
  )
    active = build(state);
  return active;
}

/** Runs `update` with an index of `state`'s entities active. */
export function withSpatialIndex(state: GameState, update: () => void): void {
  if (!enabled) return update();
  const previous = active;
  active = build(state);
  try {
    update();
  } finally {
    active = previous;
  }
}

/**
 * Every entity whose centre may lie within `reach` of (x, y): a superset that
 * callers filter exactly. Undefined when no index is active, or when the area
 * covers more tiles than there are entities, where a plain scan is cheaper.
 */
export function entitiesNear(
  state: GameState,
  x: number,
  y: number,
  reach: number,
): Entity[] | undefined {
  const index = current(state);
  if (!index) return undefined;
  const left = Math.floor((x - reach) / TILE),
    right = Math.floor((x + reach) / TILE),
    top = Math.floor((y - reach) / TILE),
    bottom = Math.floor((y + reach) / TILE);
  if ((right - left + 1) * (bottom - top + 1) > index.count) return undefined;
  const found: Entity[] = [];
  for (let tileY = top; tileY <= bottom; tileY++)
    for (let tileX = left; tileX <= right; tileX++) {
      const bucket = index.buckets.get(tileY * 65536 + tileX);
      if (bucket) for (const entity of bucket) found.push(entity);
    }
  return found;
}

/**
 * The building covering tile (x, y), as `structureAt` finds it: null when
 * there is none, undefined when no index is active.
 */
export function indexedStructureAt(
  state: GameState,
  x: number,
  y: number,
): Entity | null | undefined {
  const index = current(state);
  if (!index) return undefined;
  return index.structures.get(y * 65536 + x) ?? null;
}

/** Keeps the index current after `entity` moved from (fromX, fromY). */
export function relocated(
  state: GameState,
  entity: Entity,
  fromX: number,
  fromY: number,
): void {
  const index = current(state);
  if (!index) return;
  const from = keyOf(fromX, fromY),
    to = keyOf(entity.x, entity.y);
  if (from === to) return;
  const bucket = index.buckets.get(from);
  const at = bucket?.indexOf(entity) ?? -1;
  if (!bucket || at < 0) {
    // Not where we expected (should not happen): start again from the truth.
    active = build(state);
    return;
  }
  bucket.splice(at, 1);
  const target = index.buckets.get(to);
  if (target) target.push(entity);
  else index.buckets.set(to, [entity]);
}
