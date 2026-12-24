import { DEFINITIONS, FOOTPRINT, isBuildingKind } from "@bac/content";
import {
  TILE,
  type BuildingKind,
  type Entity,
  type GameState,
} from "@bac/shared";
import { isAirborne } from "./targeting";

export interface SpatialIndex {
  readonly state: GameState;
  entities: Entity[];
  entityCount: number;
  readonly width: number;
  readonly height: number;
  readonly buildingGrid: ((Entity & { kind: BuildingKind }) | undefined)[];
  readonly buildings: (Entity & { kind: BuildingKind })[];
  readonly groundUnits: Entity[];
  readonly airborneUnits: Entity[];
  readonly unitBuckets: (Entity[] | undefined)[];
  readonly unitTiles: Map<number, number>;
  maxUnitRadius: number;
  ordinals: Map<number, number> | null;
}

let activeIndex: SpatialIndex | null = null;

function clampTileIndex(index: SpatialIndex, x: number, y: number): number {
  const tx = Math.max(0, Math.min(index.width - 1, Math.floor(x / TILE)));
  const ty = Math.max(0, Math.min(index.height - 1, Math.floor(y / TILE)));
  return ty * index.width + tx;
}

function buildSpatialIndex(state: GameState): SpatialIndex {
  const { width, height } = state.map;
  const total = width * height;
  const buildingGrid = new Array<(Entity & { kind: BuildingKind }) | undefined>(
    total,
  );
  const buildings: (Entity & { kind: BuildingKind })[] = [];
  const groundUnits: Entity[] = [];
  const airborneUnits: Entity[] = [];
  const unitBuckets = new Array<Entity[] | undefined>(total);
  const unitTiles = new Map<number, number>();
  let maxUnitRadius = 0;

  const index: SpatialIndex = {
    state,
    entities: state.entities,
    entityCount: state.entities.length,
    width,
    height,
    buildingGrid,
    buildings,
    groundUnits,
    airborneUnits,
    unitBuckets,
    unitTiles,
    maxUnitRadius: 0,
    ordinals: null,
  };

  for (const entity of state.entities) {
    if (isBuildingKind(entity.kind)) {
      const building = entity as Entity & { kind: BuildingKind };
      buildings.push(building);
      const tx = Math.floor(building.x / TILE);
      const ty = Math.floor(building.y / TILE);
      const half = FOOTPRINT[building.kind];
      for (
        let y = Math.max(0, ty - half);
        y <= Math.min(height - 1, ty + half);
        y++
      ) {
        const row = y * width;
        for (
          let x = Math.max(0, tx - half);
          x <= Math.min(width - 1, tx + half);
          x++
        ) {
          // Keep the first building in entity order, matching `structureAt` scan.
          buildingGrid[row + x] ??= building;
        }
      }
      continue;
    }

    if (isAirborne(entity)) {
      airborneUnits.push(entity);
      continue;
    }

    groundUnits.push(entity);
    const r = DEFINITIONS[entity.kind].radius;
    if (r > maxUnitRadius) maxUnitRadius = r;
    const tile = clampTileIndex(index, entity.x, entity.y);
    let bucket = unitBuckets[tile];
    if (!bucket) {
      bucket = [];
      unitBuckets[tile] = bucket;
    }
    bucket.push(entity);
    unitTiles.set(entity.id, tile);
  }

  index.maxUnitRadius = maxUnitRadius;
  return index;
}

/**
 * Runs `fn` with a transient per-tick spatial index for `state`. The index is
 * never stored on `GameState`, and is torn down even if `fn` throws.
 */
export function withSpatialIndex<T>(state: GameState, fn: () => T): T {
  const previous = activeIndex;
  activeIndex = buildSpatialIndex(state);
  try {
    return fn();
  } finally {
    activeIndex = previous;
  }
}

/**
 * Active spatial index for `state`, rebuilding automatically if `state.entities`
 * was replaced or mutated mid-tick. Returns null for different/observed state copies.
 */
export function spatialIndexFor(
  state: Readonly<GameState>,
): SpatialIndex | null {
  if (!activeIndex || activeIndex.state !== state) return null;
  if (
    activeIndex.entities !== state.entities ||
    activeIndex.entityCount !== state.entities.length
  ) {
    activeIndex = buildSpatialIndex(state as GameState);
  }
  return activeIndex;
}

/** Updates a ground unit's bucket after its world coordinates change mid-tick. */
export function relocateEntity(
  state: Readonly<GameState>,
  entity: Entity,
): void {
  const index = spatialIndexFor(state);
  if (!index || isBuildingKind(entity.kind) || isAirborne(entity)) return;
  const nextTile = clampTileIndex(index, entity.x, entity.y);
  const prevTile = index.unitTiles.get(entity.id);
  if (prevTile === nextTile) return;
  if (prevTile !== undefined) {
    const oldBucket = index.unitBuckets[prevTile];
    if (oldBucket) {
      const i = oldBucket.indexOf(entity);
      if (i !== -1) {
        const last = oldBucket.pop()!;
        if (i < oldBucket.length) oldBucket[i] = last;
      }
    }
  } else {
    index.groundUnits.push(entity);
    const r = DEFINITIONS[entity.kind].radius;
    if (r > index.maxUnitRadius) index.maxUnitRadius = r;
  }
  let bucket = index.unitBuckets[nextTile];
  if (!bucket) {
    bucket = [];
    index.unitBuckets[nextTile] = bucket;
  }
  bucket.push(entity);
  index.unitTiles.set(entity.id, nextTile);
}

/**
 * Tests candidate ground/water units whose centers lie near `(x, y)` within
 * `rangeWorld + index.maxUnitRadius`. Returns true as soon as `predicate` matches.
 */
export function someNearbyUnit(
  index: SpatialIndex,
  x: number,
  y: number,
  rangeWorld: number,
  predicate: (entity: Entity) => boolean,
): boolean {
  const reach = rangeWorld + index.maxUnitRadius;
  const left = Math.max(0, Math.floor((x - reach) / TILE));
  const right = Math.min(index.width - 1, Math.floor((x + reach) / TILE));
  const top = Math.max(0, Math.floor((y - reach) / TILE));
  const bottom = Math.min(index.height - 1, Math.floor((y + reach) / TILE));
  if (right < left || bottom < top) return false;
  for (let ty = top; ty <= bottom; ty++) {
    const row = ty * index.width;
    for (let tx = left; tx <= right; tx++) {
      const bucket = index.unitBuckets[row + tx];
      if (!bucket) continue;
      for (const candidate of bucket) {
        if (predicate(candidate)) return true;
      }
    }
  }
  return false;
}

/** Visits all non-airborne units within `rangeWorld + index.maxUnitRadius` of `(x, y)`. */
export function forEachNearbyUnit(
  index: SpatialIndex,
  x: number,
  y: number,
  rangeWorld: number,
  visitor: (entity: Entity) => void,
): void {
  const reach = rangeWorld + index.maxUnitRadius;
  const left = Math.max(0, Math.floor((x - reach) / TILE));
  const right = Math.min(index.width - 1, Math.floor((x + reach) / TILE));
  const top = Math.max(0, Math.floor((y - reach) / TILE));
  const bottom = Math.min(index.height - 1, Math.floor((y + reach) / TILE));
  if (right < left || bottom < top) return;
  for (let ty = top; ty <= bottom; ty++) {
    const row = ty * index.width;
    for (let tx = left; tx <= right; tx++) {
      const bucket = index.unitBuckets[row + tx];
      if (!bucket) continue;
      for (const candidate of bucket) visitor(candidate);
    }
  }
}

/**
 * Returns `entity`'s 0-based ordinal among same-owner entities ordered by `id`,
 * identical to counting `other.owner === entity.owner && other.id < entity.id`.
 */
export function entityOrdinal(state: GameState, entity: Entity): number {
  const index = spatialIndexFor(state);
  if (!index) {
    let ordinal = 0;
    for (const other of state.entities)
      if (other.owner === entity.owner && other.id < entity.id) ordinal++;
    return ordinal;
  }
  if (!index.ordinals) {
    const byOwner: [number[], number[]] = [[], []];
    for (const e of state.entities) byOwner[e.owner].push(e.id);
    const map = new Map<number, number>();
    for (const ids of byOwner) {
      ids.sort((a, b) => a - b);
      for (let i = 0; i < ids.length; i++) map.set(ids[i]!, i);
    }
    index.ordinals = map;
  }
  return index.ordinals.get(entity.id) ?? 0;
}

/**
 * Verifies that an active `SpatialIndex` for `state` matches `state.entities`
 * bucket-for-bucket across all surface non-building, non-airborne units (#847, #1003, #1044).
 * Returns `null` when no index is active or when the index is consistent, or a diagnostic string on mismatch.
 */
export function verifyActiveSpatialIndex(
  state: Readonly<GameState>,
): string | null {
  const index = spatialIndexFor(state);
  if (!index) return null;
  let expectedGroundCount = 0;
  for (const entity of state.entities) {
    if (isBuildingKind(entity.kind) || isAirborne(entity)) continue;
    expectedGroundCount++;
    if (entity.tunnel || entity.health <= 0) continue;
    const expectedTile = clampTileIndex(index, entity.x, entity.y);
    const recordedTile = index.unitTiles.get(entity.id);
    if (recordedTile !== expectedTile) {
      return `Entity #${entity.id} (${entity.kind}) at tile ${expectedTile} recorded in unitTiles at ${String(recordedTile)}`;
    }
    const bucket = index.unitBuckets[expectedTile];
    if (!bucket || !bucket.includes(entity)) {
      return `Entity #${entity.id} (${entity.kind}) missing from unitBuckets[${expectedTile}]`;
    }
  }
  if (index.groundUnits.length < expectedGroundCount) {
    return `groundUnits length (${index.groundUnits.length}) < expected (${expectedGroundCount})`;
  }
  for (let tileIdx = 0; tileIdx < index.unitBuckets.length; tileIdx++) {
    const bucket = index.unitBuckets[tileIdx];
    if (!bucket || bucket.length === 0) continue;
    const seenIds = new Set<number>();
    for (const member of bucket) {
      if (seenIds.has(member.id)) {
        return `Duplicate entity #${member.id} (${member.kind}) in unitBuckets[${tileIdx}]`;
      }
      seenIds.add(member.id);
      const recordedTile = index.unitTiles.get(member.id);
      if (recordedTile !== tileIdx) {
        return `Stale entity #${member.id} (${member.kind}) in unitBuckets[${tileIdx}] (unitTiles=${String(recordedTile)})`;
      }
    }
  }
  return null;
}
