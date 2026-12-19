import {
  TILE,
  type Entity,
  type GameState,
  type ObjectivePhase,
  type ObjectiveSpec,
  type ObjectiveState,
  type PlayerId,
  type ResourceDeposit,
  type StrategicObjectivesSetting,
} from "@bac/shared";
import {
  OBJECTIVE_RULES,
  canCaptureObjective,
  canContestObjective,
  type ObjectiveRules,
} from "@bac/content";
import { canTraverseElevation } from "../topography";
import { isCamouflaged } from "./camouflage";
import { isFrozen } from "./pin";
import { isOwnable } from "./territory";
import { isVisible } from "./vision";

/** Whether Strategic Objective Control is active in this match. */
export function objectivesEnabled(state: Readonly<GameState>): boolean {
  return (
    Array.isArray(state.objectives) &&
    state.objectives.length > 0 &&
    Array.isArray(state.map.objectives) &&
    state.map.objectives.length > 0
  );
}

/**
 * Initializes neutral ObjectiveState records for all map objectives according
 * to `setting` (`"recommended"` | `"enabled"` | `"disabled"`).
 * Survival and Combat Laboratory keep objectives off regardless of setting.
 */
export function startObjectives(
  state: Readonly<GameState>,
  setting: StrategicObjectivesSetting = "recommended",
): ObjectiveState[] | undefined {
  if (
    setting === "disabled" ||
    state.mode === "survival" ||
    state.mode === "laboratory"
  )
    return undefined;
  const specs = state.map.objectives;
  if (!specs || specs.length === 0) return undefined;
  return specs.map((spec) => ({
    id: spec.id,
    owner: null,
    progress: 0,
    progressPlayer: null,
    contested: false,
    graceTicks: 0,
  }));
}

/**
 * Fast, allocation-minimal terrain-clipped flood fill directly into `mask`
 * (`1` = reachable ownable tile within `radiusTiles`). Used by `authorizedBuildTiles`
 * so AI and placement checks avoid per-tile `Set` hashing.
 */
export function fillTerrainClippedMask(
  state: Readonly<GameState>,
  mask: Uint8Array,
  anchorX: number,
  anchorY: number,
  radiusTiles: number,
): void {
  if (radiusTiles <= 0) return;
  const { width, height } = state.map;
  if (anchorX < 0 || anchorY < 0 || anchorX >= width || anchorY >= height)
    return;
  if (!isOwnable(state, anchorX, anchorY)) return;

  const limitSq = radiusTiles * radiusTiles;
  const seen = new Uint8Array(width * height);
  const start = anchorY * width + anchorX;
  seen[start] = 1;
  mask[start] = 1;
  const queue = new Int32Array(
    Math.min(width * height, (radiusTiles * 2 + 1) * (radiusTiles * 2 + 1)),
  );
  let head = 0;
  let tail = 0;
  queue[tail++] = start;

  while (head < tail) {
    const idx = queue[head++]!;
    const x = idx % width;
    const y = (idx - x) / width;

    const visit = (nx: number, ny: number) => {
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) return;
      const nIdx = ny * width + nx;
      if (seen[nIdx] === 1) return;
      const dx = nx - anchorX;
      const dy = ny - anchorY;
      if (dx * dx + dy * dy > limitSq) return;
      if (!isOwnable(state, nx, ny)) return;
      if (!canTraverseElevation(state, x, y, nx, ny)) return;
      seen[nIdx] = 1;
      mask[nIdx] = 1;
      queue[tail++] = nIdx;
    };

    visit(x + 1, y);
    visit(x - 1, y);
    visit(x, y + 1);
    visit(x, y - 1);
  }
}

/**
 * Computes a terrain-clipped, elevation-traversable tile set around `(anchorX, anchorY)`.
 * Water, rock, and unclimbable cliffs block expansion so capture and build areas
 * never bleed across rivers or sheer cliffs.
 */
export function terrainClippedTiles(
  state: Readonly<GameState>,
  anchorX: number,
  anchorY: number,
  radiusTiles: number,
): Set<number> {
  const result = new Set<number>();
  if (radiusTiles <= 0) return result;
  const { width, height } = state.map;
  if (anchorX < 0 || anchorY < 0 || anchorX >= width || anchorY >= height)
    return result;
  if (!isOwnable(state, anchorX, anchorY)) return result;

  const limitSq = radiusTiles * radiusTiles;
  const start = anchorY * width + anchorX;
  result.add(start);
  const queue = [start];

  for (let q = 0; q < queue.length; q++) {
    const idx = queue[q]!;
    const x = idx % width;
    const y = (idx - x) / width;
    for (const [ox, oy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = x + ox;
      const ny = y + oy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const nIdx = ny * width + nx;
      if (result.has(nIdx)) continue;
      const dx = nx - anchorX;
      const dy = ny - anchorY;
      if (dx * dx + dy * dy > limitSq) continue;
      if (!isOwnable(state, nx, ny)) continue;
      if (!canTraverseElevation(state, x, y, nx, ny)) continue;
      result.add(nIdx);
      queue.push(nIdx);
    }
  }
  return result;
}

const captureTileCache = new WeakMap<
  GameState["map"],
  Map<string, { sig: number; tiles: Set<number> }>
>();

function localTerrainSignature(
  state: Readonly<GameState>,
  cx: number,
  cy: number,
  radius: number,
): number {
  const { width, height, terrain } = state.map;
  let sig = 2166136261;
  const x0 = Math.max(0, cx - radius);
  const x1 = Math.min(width - 1, cx + radius);
  const y0 = Math.max(0, cy - radius);
  const y1 = Math.min(height - 1, cy + radius);
  for (let y = y0; y <= y1; y++) {
    const row = y * width;
    for (let x = x0; x <= x1; x++) {
      sig = Math.imul(sig ^ (terrain[row + x] ?? 0), 16777619);
    }
  }
  return sig >>> 0;
}

/** Legal walkable capture tiles for one objective (cached per local terrain signature). */
export function objectiveCaptureTiles(
  state: Readonly<GameState>,
  spec: Readonly<ObjectiveSpec>,
): Set<number> {
  const sig = localTerrainSignature(
    state,
    spec.tileX,
    spec.tileY,
    spec.captureRadiusTiles,
  );
  let bySpec = captureTileCache.get(state.map);
  const cached = bySpec?.get(spec.id);
  if (cached && cached.sig === sig) return cached.tiles;
  const tiles = terrainClippedTiles(
    state,
    spec.tileX,
    spec.tileY,
    spec.captureRadiusTiles,
  );
  if (!bySpec) {
    bySpec = new Map();
    captureTileCache.set(state.map, bySpec);
  }
  bySpec.set(spec.id, { sig, tiles });
  return tiles;
}

/** Legal terrain-clipped construction tiles for one objective. */
export function objectiveBuildTiles(
  state: Readonly<GameState>,
  spec: Readonly<ObjectiveSpec>,
): Set<number> {
  if (spec.buildPrivilege === "none" || spec.buildRadiusTiles <= 0)
    return new Set();
  return terrainClippedTiles(
    state,
    spec.tileX,
    spec.tileY,
    spec.buildRadiusTiles,
  );
}

/** Pure derived phase from `ObjectiveState` (single source of truth). */
export function objectivePhase(
  obj: Readonly<ObjectiveState>,
  rules: ObjectiveRules = OBJECTIVE_RULES,
): ObjectivePhase {
  if (obj.contested) return "contested";
  if (obj.owner === null) return obj.progress > 0 ? "capturing" : "neutral";
  if (obj.progress < rules.captureMax) {
    return obj.progressPlayer !== null && obj.progressPlayer !== obj.owner
      ? "neutralizing"
      : "recovering";
  }
  return "controlled";
}

function isEntityPresentOnSurface(
  state: Readonly<GameState>,
  entity: Readonly<Entity>,
): boolean {
  return (
    entity.health > 0 &&
    entity.construction === 0 &&
    !entity.tunnel &&
    !isCamouflaged(state, entity) &&
    !isFrozen(state, entity)
  );
}

function captureRateForCount(count: number, rules: ObjectiveRules): number {
  if (count <= 0) return 0;
  const clamped = Math.min(count, rules.captureRatesByCount.length - 1);
  return rules.captureRatesByCount[clamped]!;
}

/**
 * Advances all Strategic Objectives by one deterministic tick.
 * Runs after combat and vision so units destroyed this tick neither capture nor contest.
 */
export function updateObjectives(
  state: GameState,
  rules: ObjectiveRules = OBJECTIVE_RULES,
): void {
  if (!objectivesEnabled(state) || state.outcome !== "playing") return;
  const specs = state.map.objectives!;
  const objectives = state.objectives!;
  const { width, height } = state.map;

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i]!;
    const obj = objectives[i];
    if (!obj || obj.id !== spec.id) continue;

    const tiles = objectiveCaptureTiles(state, spec);
    let blueCapturers = 0;
    let redCapturers = 0;
    let blueContesters = 0;
    let redContesters = 0;

    for (const entity of state.entities) {
      if (!isEntityPresentOnSurface(state, entity)) continue;
      const canCap = canCaptureObjective(entity.kind);
      const canCont = canCap || canContestObjective(entity.kind);
      if (!canCont) continue;

      const tx = Math.floor(entity.x / TILE);
      const ty = Math.floor(entity.y / TILE);
      if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
      if (!tiles.has(ty * width + tx)) continue;

      if (entity.owner === 0) {
        blueContesters++;
        if (canCap) blueCapturers++;
      } else {
        redContesters++;
        if (canCap) redCapturers++;
      }
    }

    const wasContested = obj.contested;
    const isContested = blueContesters > 0 && redContesters > 0;
    obj.contested = isContested;

    if (isContested) {
      obj.graceTicks = rules.decayGraceTicks;
      if (!wasContested) {
        state.events.push({
          type: "objective-contested",
          objectiveId: spec.id,
          label: spec.label,
          tick: state.tick,
          entityId: 0,
          from: { x: spec.x, y: spec.y },
          to: { x: spec.x, y: spec.y },
          owner: obj.owner ?? 0,
        });
      }
      continue;
    }

    // Exactly one side has contesters or neither side is present.
    const activePlayer: PlayerId | null =
      blueContesters > 0 ? 0 : redContesters > 0 ? 1 : null;
    const activeCapturers =
      activePlayer === 0
        ? blueCapturers
        : activePlayer === 1
          ? redCapturers
          : 0;

    if (activePlayer !== null && activeCapturers > 0) {
      const rate = captureRateForCount(activeCapturers, rules);
      obj.graceTicks = rules.decayGraceTicks;

      if (obj.owner === activePlayer) {
        // Friendly capturers recover any partial enemy neutralization.
        obj.progressPlayer = activePlayer;
        if (obj.progress < rules.captureMax) {
          obj.progress = Math.min(rules.captureMax, obj.progress + rate);
        }
      } else if (obj.owner !== null) {
        // Enemy-owned: neutralize down toward 0 first.
        obj.progressPlayer = activePlayer;
        obj.progress = Math.max(0, obj.progress - rate);
        if (obj.progress === 0) {
          const previousOwner = obj.owner;
          obj.owner = null;
          obj.progressPlayer = null;
          state.events.push({
            type: "objective-lost",
            objectiveId: spec.id,
            label: spec.label,
            tick: state.tick,
            entityId: 0,
            from: { x: spec.x, y: spec.y },
            to: { x: spec.x, y: spec.y },
            owner: previousOwner,
          });
        }
      } else {
        // Neutral objective: drain rival partial progress if any, then climb.
        if (
          obj.progress > 0 &&
          obj.progressPlayer !== null &&
          obj.progressPlayer !== activePlayer
        ) {
          obj.progress = Math.max(0, obj.progress - rate);
          if (obj.progress === 0) obj.progressPlayer = activePlayer;
        } else {
          obj.progressPlayer = activePlayer;
          obj.progress = Math.min(rules.captureMax, obj.progress + rate);
          if (obj.progress >= rules.captureMax) {
            obj.owner = activePlayer;
            obj.progress = rules.captureMax;
            obj.progressPlayer = activePlayer;
            state.events.push({
              type: "objective-captured",
              objectiveId: spec.id,
              label: spec.label,
              tick: state.tick,
              entityId: 0,
              from: { x: spec.x, y: spec.y },
              to: { x: spec.x, y: spec.y },
              owner: activePlayer,
            });
          }
        }
      }
      continue;
    }

    if (activePlayer !== null && activeCapturers === 0) {
      // Vehicles/Medic alone hold progress steady without capturing or neutralizing.
      obj.graceTicks = rules.decayGraceTicks;
      continue;
    }

    // Abandoned: hold for graceTicks, then decay neutral progress or recover owned progress.
    if (obj.owner === null) {
      if (obj.progress > 0) {
        if (obj.graceTicks > 0) {
          obj.graceTicks--;
        } else {
          obj.progress = Math.max(0, obj.progress - rules.decayRate);
          if (obj.progress === 0) obj.progressPlayer = null;
        }
      }
    } else if (obj.progress < rules.captureMax) {
      obj.progressPlayer = obj.owner;
      if (obj.graceTicks > 0) {
        obj.graceTicks--;
      } else {
        obj.progress = Math.min(
          rules.captureMax,
          obj.progress + rules.decayRate,
        );
      }
    }
  }
}

/** Looks up the objective linked to a VantagePoint id, if objectives are enabled. */
export function objectiveForVantage(
  state: Readonly<GameState>,
  vantagePointId: number,
): ObjectiveState | undefined {
  if (!objectivesEnabled(state)) return undefined;
  const specs = state.map.objectives!;
  const idx = specs.findIndex((s) => s.vantagePointId === vantagePointId);
  return idx >= 0 ? state.objectives![idx] : undefined;
}

/**
 * Checks whether a crystal deposit is accessible to `player` under Strategic Objectives.
 * Unlinked deposits and salvage piles are always open; deposits linked to an objective
 * are open when neutral or owned by `player`, and blocked when owned by the enemy.
 */
export function objectiveDepositOpenTo(
  state: Readonly<GameState>,
  player: PlayerId,
  deposit: Readonly<ResourceDeposit>,
  knownOnly = false,
): boolean {
  if (deposit.salvage || !objectivesEnabled(state)) return true;
  const specs = state.map.objectives!;
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i]!;
    if (!spec.linkedDepositIds?.includes(deposit.id)) continue;
    const obj = state.objectives![i];
    if (!obj) return true;
    let holder: PlayerId | null = obj.owner;
    if (
      knownOnly &&
      state.liveSight &&
      state.rememberedObjectives?.[player] &&
      !isVisible(state, player, spec.tileX, spec.tileY)
    ) {
      holder = state.rememberedObjectives[player][spec.id] ?? null;
    }
    return holder === null || holder === player;
  }
  return true;
}
