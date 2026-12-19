import { DEFINITIONS, WORKER_BEHAVIORS, isHarvester } from "@bac/content";
import {
  ELEVATION_PLAIN,
  ELEVATION_VALLEY,
  ELEVATION_RANGE_BONUS,
  ELEVATION_UPHILL_RANGE_PENALTY,
  TERRAIN_RAMP,
  TILE,
  VANTAGE_BUILD_RADIUS_TILES,
  VANTAGE_CONTROL_RADIUS,
  VANTAGE_RANGE_BONUS,
  type Entity,
  type EntityKind,
  type GameState,
  type PlayerId,
  type Point,
  type VantagePoint,
} from "@bac/shared";

/** A position, and optionally the kind of entity standing or flying there. */
type Placed = Pick<Entity, "x" | "y"> & { kind?: EntityKind };

/**
 * Whether the terrain under this entity counts for combat. A flyer is above
 * the hills, so elevation and vantage give it no bonus or penalty, and a
 * shot at it is not uphill or downhill (#328). A bare position counts.
 */
function onTerrain(entity: Placed): boolean {
  return !entity.kind || DEFINITIONS[entity.kind].layer !== "air";
}

export function tileElevation(
  state: Readonly<GameState>,
  tileX: number,
  tileY: number,
): number {
  const { width, height, elevation } = state.map;
  if (!elevation || tileX < 0 || tileY < 0 || tileX >= width || tileY >= height)
    return ELEVATION_PLAIN;
  return elevation[tileY * width + tileX] ?? ELEVATION_PLAIN;
}

export function entityElevation(
  state: Readonly<GameState>,
  entity: Pick<Entity, "x" | "y">,
): number {
  return tileElevation(
    state,
    Math.floor(entity.x / TILE),
    Math.floor(entity.y / TILE),
  );
}

/**
 * Units may move between adjacent tiles of different elevation only when the
 * elevation step is 1 and at least one of the two tiles is a ramp (`TERRAIN_RAMP`).
 */
export function canTraverseElevation(
  state: Readonly<GameState>,
  fromTileX: number,
  fromTileY: number,
  toTileX: number,
  toTileY: number,
): boolean {
  if (!state.map.elevation) return true;
  const fromE = tileElevation(state, fromTileX, fromTileY);
  const toE = tileElevation(state, toTileX, toTileY);
  if (fromE === toE) return true;
  if (Math.abs(fromE - toE) !== 1) return false;
  const { width, terrain } = state.map;
  const fromTerrain = terrain[fromTileY * width + fromTileX];
  const toTerrain = terrain[toTileY * width + toTileX];
  return fromTerrain === TERRAIN_RAMP || toTerrain === TERRAIN_RAMP;
}

/**
 * A Vantage Point is controlled by `owner` when at least one living non-harvester
 * friendly entity is within `VANTAGE_CONTROL_RADIUS` and no enemy entity is within
 * that radius.
 */
export function vantageOwner(
  state: Readonly<GameState>,
  vantage: VantagePoint,
): PlayerId | null {
  // Single source of truth: when Strategic Objectives are active and this
  // VantagePoint is unified with an objective, its ownership is the objective's.
  if (state.objectives?.length && state.map.objectives?.length) {
    const idx = state.map.objectives.findIndex(
      (spec) => spec.vantagePointId === vantage.id,
    );
    if (idx >= 0) return state.objectives[idx]?.owner ?? null;
  }
  const rSq = VANTAGE_CONTROL_RADIUS * VANTAGE_CONTROL_RADIUS;
  let bluePresent = false;
  let redPresent = false;
  for (const entity of state.entities) {
    if (
      entity.health <= 0 ||
      entity.construction > 0 ||
      entity.tunnel ||
      isHarvester(entity.kind)
    )
      continue;
    const def = DEFINITIONS[entity.kind];
    if (
      def.layer === "air" ||
      def.domain === "water" ||
      WORKER_BEHAVIORS.includes(def.behavior)
    )
      continue;
    // A camouflaged unit neither holds nor contests a vantage point (#819).
    if (entity.camouflagedUntil > state.tick) continue;
    const dx = entity.x - vantage.x;
    const dy = entity.y - vantage.y;
    if (dx * dx + dy * dy <= rSq) {
      if (entity.owner === 0) bluePresent = true;
      else redPresent = true;
    }
  }
  if (bluePresent && !redPresent) return 0;
  if (redPresent && !bluePresent) return 1;
  return null;
}

export function controlledVantagePoints(
  state: Readonly<GameState>,
  owner: PlayerId,
): VantagePoint[] {
  const vps = state.map.vantagePoints;
  if (!vps || vps.length === 0) return [];
  return vps.filter((vp) => vantageOwner(state, vp) === owner);
}

export function hasVantageBonus(
  state: Readonly<GameState>,
  entity: Pick<Entity, "x" | "y" | "owner"> & { kind?: EntityKind },
): boolean {
  if (!onTerrain(entity)) return false;
  if (entityElevation(state, entity) <= ELEVATION_PLAIN) return false;
  const vps = state.map.vantagePoints;
  if (!vps || vps.length === 0) return false;
  for (const vp of vps) {
    const dx = entity.x - vp.x;
    const dy = entity.y - vp.y;
    if (
      dx * dx + dy * dy <= vp.radius * vp.radius &&
      vantageOwner(state, vp) === entity.owner
    ) {
      return true;
    }
  }
  return false;
}

/** Public build radius, independent of occupants and capture state. */
export function inVantageBuildRadius(
  state: Readonly<GameState>,
  tileX: number,
  tileY: number,
): boolean {
  return (state.map.vantagePoints ?? []).some(
    (vp) =>
      Math.hypot(tileX - vp.tileX, tileY - vp.tileY) <=
      VANTAGE_BUILD_RADIUS_TILES,
  );
}

export function isVantageTile(
  state: Readonly<GameState>,
  tileX: number,
  tileY: number,
): boolean {
  const vps = state.map.vantagePoints;
  if (!vps || vps.length === 0) return false;
  return vps.some((vp) => vp.tileX === tileX && vp.tileY === tileY);
}

export function effectiveAttackRange(
  state: Readonly<GameState>,
  attacker: Pick<Entity, "x" | "y" | "owner"> & { kind?: EntityKind },
  target: Placed,
  baseRange: number,
): number {
  if (baseRange <= 0) return 0;
  if (!onTerrain(attacker)) return baseRange;
  if (!onTerrain(target))
    return (
      baseRange + (hasVantageBonus(state, attacker) ? VANTAGE_RANGE_BONUS : 0)
    );
  const deltaE =
    entityElevation(state, attacker) - entityElevation(state, target);
  const vantageBonus = hasVantageBonus(state, attacker)
    ? VANTAGE_RANGE_BONUS
    : 0;
  if (deltaE > 0) {
    return baseRange + deltaE * ELEVATION_RANGE_BONUS + vantageBonus;
  }
  if (deltaE < 0) {
    const reduced = Math.max(
      Math.floor((baseRange * 3) / 4),
      baseRange + deltaE * ELEVATION_UPHILL_RANGE_PENALTY,
    );
    return reduced + vantageBonus;
  }
  return baseRange + vantageBonus;
}

export function maxEffectiveRange(
  state: Readonly<GameState>,
  attacker: Pick<Entity, "x" | "y" | "owner"> & { kind?: EntityKind },
  baseRange: number,
): number {
  if (baseRange <= 0) return 0;
  if (!onTerrain(attacker)) return baseRange;
  const attackerE = entityElevation(state, attacker);
  const { elevation, width, height } = state.map;
  const levelRange =
    baseRange + (hasVantageBonus(state, attacker) ? VANTAGE_RANGE_BONUS : 0);
  if (!elevation) return levelRange;

  // A lower tier extends the ring only if a target on that tier can be in range.
  for (let tier = ELEVATION_VALLEY; tier < attackerE; tier++) {
    const range = levelRange + (attackerE - tier) * ELEVATION_RANGE_BONUS;
    const left = Math.max(0, Math.floor((attacker.x - range) / TILE));
    const right = Math.min(width - 1, Math.floor((attacker.x + range) / TILE));
    const top = Math.max(0, Math.floor((attacker.y - range) / TILE));
    const bottom = Math.min(
      height - 1,
      Math.floor((attacker.y + range) / TILE),
    );
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        if (elevation[y * width + x] !== tier) continue;
        const dx = Math.max(
          0,
          x * TILE - attacker.x,
          attacker.x - ((x + 1) * TILE - 1),
        );
        const dy = Math.max(
          0,
          y * TILE - attacker.y,
          attacker.y - ((y + 1) * TILE - 1),
        );
        if (dx * dx + dy * dy <= range * range) return range;
      }
    }
  }
  return levelRange;
}

export function effectiveAttackDamage(
  state: Readonly<GameState>,
  attacker: Placed,
  target: Placed,
  baseDamage: number,
): number {
  if (baseDamage <= 0) return 0;
  if (!onTerrain(attacker) || !onTerrain(target)) return baseDamage;
  const deltaE =
    entityElevation(state, attacker) - entityElevation(state, target);
  if (deltaE > 0) {
    return Math.round((baseDamage * (100 + 15 * Math.min(deltaE, 2))) / 100);
  }
  if (deltaE < 0) {
    return Math.max(1, Math.round((baseDamage * 80) / 100));
  }
  return baseDamage;
}

export function elevationAdjustedSpeed(
  state: Readonly<GameState>,
  entity: Pick<Entity, "x" | "y">,
  nextPoint: Point,
  baseSpeed: number,
): number {
  if (baseSpeed <= 0) return 0;
  const currE = entityElevation(state, entity);
  const nextE = tileElevation(
    state,
    Math.floor(nextPoint.x / TILE),
    Math.floor(nextPoint.y / TILE),
  );
  if (nextE > currE) {
    return Math.max(1, Math.floor((baseSpeed * 80) / 100));
  }
  if (nextE < currE) {
    return Math.floor((baseSpeed * 110) / 100);
  }
  return baseSpeed;
}
