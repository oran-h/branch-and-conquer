import {
  TERRAIN_RAMP,
  TILE,
  VANTAGE_BUILD_RADIUS_TILES,
  type BuildingKind,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import {
  DEFINITIONS,
  OBJECTIVE_RULES,
  PORT_RADIUS_TILES,
  REFINERY_RADIUS_TILES,
  canCaptureObjective,
  objectiveAllowsBuilding,
  type ObjectiveRules,
} from "@bac/content";
import { headquarters } from "../entities";
import { tileOf } from "../buildings/occupancy";
import { controlledVantagePoints, tileElevation } from "../topography";
import {
  fillTerrainClippedMask,
  objectiveDepositOpenTo,
  objectivesEnabled,
} from "../systems/objectives";
import { isExplored } from "../systems/vision";

const EXPANSION_ANCHOR_KINDS = new Set<string>([
  "refinery",
  "crystal-extractor",
  "port",
]);

/**
 * Computes the unified terrain-clipped build-zone mask (`1` = authorized, `0` = not)
 * for `(player, kind)` across both objective-enabled and zero-objective matches.
 *
 * Shared between simulation placement validation (`siteCheck`) and the renderer's
 * placement preview so legal sites always match 1:1.
 */
export function authorizedBuildTiles(
  state: Readonly<GameState>,
  player: PlayerId,
  kind: BuildingKind,
  rules: ObjectiveRules = OBJECTIVE_RULES,
): Uint8Array {
  const { width, height, terrain } = state.map;
  const mask = new Uint8Array(width * height);

  // 1. HQ Core Zone (terrain-clipped around own living HQ; Ports on land maps
  // may reach river/canal banks within PORT_RADIUS_TILES of HQ).
  const hq = headquarters(state, player);
  if (hq) {
    const { tileX, tileY } = tileOf(hq);
    const radius =
      kind === "port" && state.mode !== "naval"
        ? PORT_RADIUS_TILES
        : rules.hqBuildRadiusTiles;
    fillTerrainClippedMask(state, mask, tileX, tileY, radius);
  }

  // 1b. Open Crystal Deposits authorize Refineries & Crystal Extractors within
  // their legal mining radius, provided the deposit is explored and not locked
  // by an enemy Resource Objective.
  if (kind === "refinery" || kind === "crystal-extractor") {
    const depRadius =
      kind === "refinery"
        ? REFINERY_RADIUS_TILES
        : (DEFINITIONS["crystal-extractor"].extractor?.rangeTiles ?? 3);
    for (const deposit of state.map.deposits) {
      if (deposit.salvage || deposit.amount <= 0) continue;
      const dx = Math.floor(deposit.x / TILE);
      const dy = Math.floor(deposit.y / TILE);
      if (!isExplored(state, player, dx, dy)) continue;
      if (!objectiveDepositOpenTo(state, player, deposit, true)) continue;
      fillTerrainClippedMask(state, mask, dx, dy, depRadius);
    }
  }

  // 2. Controlled Strategic Objective Build Zones (when objectives are active)
  if (objectivesEnabled(state)) {
    const specs = state.map.objectives!;
    const objs = state.objectives!;
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i]!;
      const obj = objs[i];
      if (!obj || obj.owner !== player) continue;
      if (!objectiveAllowsBuilding(spec.buildPrivilege, kind)) continue;
      if (spec.buildPrivilege !== "none" && spec.buildRadiusTiles > 0) {
        fillTerrainClippedMask(
          state,
          mask,
          spec.tileX,
          spec.tileY,
          spec.buildRadiusTiles,
        );
      }
    }
  } else {
    // 2b. Classic Expansion Anchors (0-objective maps / objectives disabled):
    // Own completed Refineries, Crystal Extractors, and Ports project a 5-tile
    // terrain-clipped build zone (excluding superweapon Storm Beacon).
    if (kind !== "storm-beacon") {
      for (const entity of state.entities) {
        if (
          entity.owner !== player ||
          entity.health <= 0 ||
          entity.construction > 0 ||
          !EXPANSION_ANCHOR_KINDS.has(entity.kind)
        )
          continue;
        const { tileX, tileY } = tileOf(entity);
        fillTerrainClippedMask(
          state,
          mask,
          tileX,
          tileY,
          rules.expansionAnchorRadiusTiles,
        );
      }
    }
    // Naval beachhead fallback when Naval Warfare runs with objectives disabled:
    // A landed combat infantry unit authorizes building a forward Port nearby.
    if (state.mode === "naval" && kind === "port") {
      for (const entity of state.entities) {
        if (
          entity.owner !== player ||
          entity.health <= 0 ||
          entity.tunnel ||
          !canCaptureObjective(entity.kind)
        )
          continue;
        const tx = Math.floor(entity.x / TILE);
        const ty = Math.floor(entity.y / TILE);
        fillTerrainClippedMask(state, mask, tx, ty, 4);
      }
    }
  }

  // 3. Controlled Vantage Build Zones (same elevation or ramp, excl. refinery/port/tunnel)
  if (kind !== "refinery" && kind !== "port" && kind !== "tunnel-entrance") {
    for (const vp of controlledVantagePoints(state, player)) {
      const vpElev = tileElevation(state, vp.tileX, vp.tileY);
      const r = VANTAGE_BUILD_RADIUS_TILES;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > r * r) continue;
          const x = vp.tileX + dx;
          const y = vp.tileY + dy;
          if (x < 0 || y < 0 || x >= width || y >= height) continue;
          const idx = y * width + x;
          if (
            tileElevation(state, x, y) === vpElev ||
            terrain[idx] === TERRAIN_RAMP
          ) {
            mask[idx] = 1;
          }
        }
      }
    }
  }

  return mask;
}
