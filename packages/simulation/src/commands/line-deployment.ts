import {
  TILE,
  type Domain,
  type Entity,
  type GameState,
  type Point,
} from "@bac/shared";
import { domainOf } from "@bac/content";
import { isAirborne } from "../targeting";
import { FLYER_SPACING } from "../systems/flight";
import { tileOf } from "../buildings/occupancy";
import { canStand, mirroredFor, nearestWalkable } from "../pathfinding";

export const LINE_GROUND_GAP = 650;

export type LineSlotStatus = "valid" | "snapped" | "blocked";

export interface LineSlotAssignment {
  readonly unitId: number;
  readonly ideal: Point;
  readonly destination: Point;
  readonly status: LineSlotStatus;
}

function clampPoint(state: Readonly<GameState>, x: number, y: number): Point {
  return {
    x: Math.max(0, Math.min(state.map.width * TILE - 1, Math.round(x))),
    y: Math.max(0, Math.min(state.map.height * TILE - 1, Math.round(y))),
  };
}

function tileKey(
  state: Readonly<GameState>,
  tileX: number,
  tileY: number,
): number {
  return tileY * state.map.width + tileX;
}

/**
 * Finds the nearest unused legal tile center around `ideal` for `unit`'s
 * movement domain, expanding in a bounded deterministic ring before falling
 * back to `nearestWalkable`.
 */
function findUnusedLegalPoint(
  state: Readonly<GameState>,
  unit: Entity,
  domain: Domain,
  ideal: Point,
  usedTiles: Set<number>,
): Point | null {
  const origin = tileOf(ideal);
  const maxRadius = 6;
  for (let r = 1; r <= maxRadius; r++) {
    let best: { point: Point; distSq: number; key: number } | null = null;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = origin.tileX + dx;
        const ty = origin.tileY + dy;
        if (tx < 0 || ty < 0 || tx >= state.map.width || ty >= state.map.height)
          continue;
        const key = tileKey(state, tx, ty);
        if (usedTiles.has(key)) continue;
        if (!canStand(state, domain, tx, ty, unit)) continue;
        const point = {
          x: tx * TILE + Math.floor(TILE / 2),
          y: ty * TILE + Math.floor(TILE / 2),
        };
        const distSq = (point.x - ideal.x) ** 2 + (point.y - ideal.y) ** 2;
        if (
          !best ||
          distSq < best.distSq ||
          (distSq === best.distSq && key < best.key)
        ) {
          best = { point, distSq, key };
        }
      }
    }
    if (best) {
      usedTiles.add(best.key);
      return best.point;
    }
  }
  const fallback = nearestWalkable(
    state as GameState,
    ideal,
    unit,
    mirroredFor(unit),
  );
  if (fallback) {
    const t = tileOf(fallback);
    const key = tileKey(state, t.tileX, t.tileY);
    if (!usedTiles.has(key)) {
      usedTiles.add(key);
      return fallback;
    }
  }
  return null;
}

/**
 * Deterministic Position-Based Projection Sorting + Auto-Rank Wrapping for
 * Line Deployment. Shared by `applyMoveOrders` (simulation) and the client
 * live preview (on `observed()` state, never leaking FoW).
 *
 * Units are separated by movement domain (`ground`, `air`, `water`) so ships
 * never receive land destinations and ground units never receive water slots.
 */
export function computeLineDeploymentSlots(
  state: Readonly<GameState>,
  units: readonly Entity[],
  start: Point,
  end: Point,
): LineSlotAssignment[] {
  if (!units.length) return [];

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  const ux = len >= 1 ? dx / len : 1;
  const uy = len >= 1 ? dy / len : 0;

  // Rear normal points from the line midpoint toward the group's centroid so
  // wrapped rear ranks always form behind the front line.
  const midX = (start.x + end.x) / 2;
  const midY = (start.y + end.y) / 2;
  let cx = 0;
  let cy = 0;
  for (const u of units) {
    cx += u.x;
    cy += u.y;
  }
  cx /= units.length;
  cy /= units.length;
  let nx = -uy;
  let ny = ux;
  if ((cx - midX) * nx + (cy - midY) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }

  const buckets: {
    kind: "ground" | "air" | "water";
    units: Entity[];
  }[] = [
    { kind: "ground", units: [] },
    { kind: "air", units: [] },
    { kind: "water", units: [] },
  ];
  for (const u of units) {
    if (isAirborne(u)) buckets[1]!.units.push(u);
    else if (domainOf(u.kind) === "water") buckets[2]!.units.push(u);
    else buckets[0]!.units.push(u);
  }

  const assignments: LineSlotAssignment[] = [];
  const usedTiles = new Set<number>();

  for (const bucket of buckets) {
    const group = bucket.units;
    if (!group.length) continue;
    const minGap = bucket.kind === "air" ? FLYER_SPACING : LINE_GROUND_GAP;
    const perRow = Math.max(
      1,
      Math.min(group.length, Math.floor(len / minGap) + 1),
    );

    // Front-to-back sort by projection along rear normal (closest units take front rank)
    const byDepth = [...group].sort((a, b) => {
      const da = (a.x - midX) * nx + (a.y - midY) * ny;
      const db = (b.x - midX) * nx + (b.y - midY) * ny;
      return da - db || a.y - b.y || a.x - b.x || a.id - b.id;
    });

    const rowCount = Math.ceil(byDepth.length / perRow);
    for (let row = 0; row < rowCount; row++) {
      const slice = byDepth.slice(row * perRow, (row + 1) * perRow);
      // Within each rank, sort by 1D projection along the line axis to minimize path crossings
      slice.sort((a, b) => {
        const pa = (a.x - start.x) * ux + (a.y - start.y) * uy;
        const pb = (b.x - start.x) * ux + (b.y - start.y) * uy;
        return pa - pb || a.y - b.y || a.x - b.x || a.id - b.id;
      });

      const k = slice.length;
      for (let i = 0; i < k; i++) {
        const unit = slice[i]!;
        const t = k === 1 ? 0.5 : i / (k - 1);
        const ideal = clampPoint(
          state,
          start.x + dx * t + nx * row * minGap,
          start.y + dy * t + ny * row * minGap,
        );

        if (bucket.kind === "air") {
          assignments.push({
            unitId: unit.id,
            ideal,
            destination: ideal,
            status: "valid",
          });
          continue;
        }

        const domain: Domain = bucket.kind;
        const { tileX, tileY } = tileOf(ideal);
        const key = tileKey(state, tileX, tileY);
        if (
          !usedTiles.has(key) &&
          canStand(state, domain, tileX, tileY, unit)
        ) {
          usedTiles.add(key);
          assignments.push({
            unitId: unit.id,
            ideal,
            destination: ideal,
            status: "valid",
          });
        } else {
          const snapped = findUnusedLegalPoint(
            state,
            unit,
            domain,
            ideal,
            usedTiles,
          );
          if (snapped) {
            assignments.push({
              unitId: unit.id,
              ideal,
              destination: snapped,
              status: "snapped",
            });
          } else {
            assignments.push({
              unitId: unit.id,
              ideal,
              destination: ideal,
              status: "blocked",
            });
          }
        }
      }
    }
  }

  return assignments;
}
