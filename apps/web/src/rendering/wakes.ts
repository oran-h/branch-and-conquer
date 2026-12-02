import type Phaser from "phaser";
import {
  TERRAIN_BRIDGE,
  TERRAIN_LAKE,
  TERRAIN_MUD,
  type EntityKind,
  type GameState,
} from "@bac/shared";
import type { PreviousPosition } from "./sentinel-stride";
import { WORLD_TO_SCREEN as scale } from "./metrics";

/** Maximum number of active dust/water wake particles kept in memory. */
export const MAX_WAKES = 96;
/** Lifetime of each wake puff / foam chevron in simulation ticks. */
export const WAKE_LIFETIME = 18;
/**
 * World-unit stern emitter offsets for the 144px 42° PBR Gunboat hull
 * (`z = -1.32` at `34.6 px/unit` -> ~45.7px horizontal, ~30.6px vertical).
 * Placing the apex slightly past the transom guarantees fresh V-wake foam
 * renders outside the opaque hull on every heading without drawing over it.
 */
export const GUNBOAT_STERN_OFFSET_X = 1450;
export const GUNBOAT_STERN_OFFSET_Y = 1050;
const STERN_OFFSETS: Partial<Record<EntityKind, readonly [number, number]>> = {
  gunboat: [GUNBOAT_STERN_OFFSET_X, GUNBOAT_STERN_OFFSET_Y],
  "jet-ski": [1150, 770],
  warship: [2430, 1630],
};

/** Computes the stern foam emission point in world units behind a Gunboat. */
export function gunboatSternPoint(
  x: number,
  y: number,
  heading: number,
): { x: number; y: number } {
  return {
    x: x - Math.cos(heading) * GUNBOAT_STERN_OFFSET_X,
    y: y - Math.sin(heading) * GUNBOAT_STERN_OFFSET_Y,
  };
}

const DUST_VEHICLES = new Set<EntityKind>([
  "tank",
  "artillery",
  "bulldozer",
  "harvester",
  "heavy-harvester",
]);

export interface MovementWake {
  kind: "dust" | "water";
  /** World coordinates (1000 units per tile). */
  x: number;
  y: number;
  /** Movement heading in radians. */
  heading: number;
  tick: number;
  color: number;
}

/**
 * Purely cosmetic ground-vehicle dust trails and Gunboat water wakes rendered
 * on `groundMarks` beneath units and bridge decks.
 *
 * Fog-of-War & Live-Sight safe: only emits wakes for entities currently present
 * in `observed().entities` that were also observed on the immediately preceding
 * tick. Hidden, destroyed, or tunneled entities never emit wakes.
 */
export class WakeRenderer {
  private wakes: MovementWake[] = [];
  private lastTick = -1;
  private observedIds = new Set<number>();

  update(
    state: Pick<GameState, "tick" | "map" | "entities">,
    previousPositions: ReadonlyMap<number, PreviousPosition>,
    reduced = false,
  ): void {
    if (
      this.lastTick >= 0 &&
      (state.tick < this.lastTick || state.tick > this.lastTick + 40)
    ) {
      this.reset();
    }

    const currentIds = new Set<number>();
    for (const e of state.entities) {
      if (!e.tunnel && e.health > 0) currentIds.add(e.id);
    }

    if (!reduced && state.tick > this.lastTick) {
      const mapId = state.map.id ?? "verdant-divide";
      for (const e of state.entities) {
        if (e.tunnel || e.health <= 0) continue;
        // Require continuity in observed() so newly revealed or hidden units never leak a wake.
        if (!this.observedIds.has(e.id)) continue;

        const prev = previousPositions.get(e.id);
        if (!prev) continue;
        const dx = e.x - prev.x;
        const dy = e.y - prev.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 18) continue;

        // Throttle emission to every 3 ticks per entity (staggered by entity id)
        if ((state.tick + e.id) % 3 !== 0) continue;

        const tx = Math.floor(e.x / 1000);
        const ty = Math.floor(e.y / 1000);
        if (
          tx < 0 ||
          ty < 0 ||
          tx >= state.map.width ||
          ty >= state.map.height
        ) {
          continue;
        }
        const terrain = state.map.terrain[ty * state.map.width + tx];
        const heading = Math.atan2(dy, dx);

        const sternOffset = STERN_OFFSETS[e.kind];
        if (sternOffset && terrain === TERRAIN_LAKE) {
          const stern = {
            x: e.x - Math.cos(heading) * sternOffset[0],
            y: e.y - Math.sin(heading) * sternOffset[1],
          };
          this.wakes.push({
            kind: "water",
            x: stern.x,
            y: stern.y,
            heading,
            tick: state.tick,
            color: 0xdff4fc,
          });
        } else if (DUST_VEHICLES.has(e.kind) && terrain !== TERRAIN_LAKE) {
          const dustColor =
            terrain === TERRAIN_MUD
              ? 0x4f4331
              : terrain === TERRAIN_BRIDGE
                ? 0x8f8c84
                : mapId === "alpine-spring"
                  ? 0xcbd5dc
                  : mapId === "copper-spring"
                    ? 0xb5956c
                    : 0x8c8264;
          this.wakes.push({
            kind: "dust",
            x: e.x - Math.cos(heading) * 280,
            y: e.y - Math.sin(heading) * 280,
            heading,
            tick: state.tick,
            color: dustColor,
          });
        }
      }
    }

    this.observedIds = currentIds;
    this.lastTick = state.tick;
    this.wakes = this.wakes
      .filter((w) => state.tick - w.tick < WAKE_LIFETIME)
      .slice(-MAX_WAKES);
  }

  render(
    state: Pick<GameState, "tick" | "map" | "entities">,
    previousPositions: ReadonlyMap<number, PreviousPosition>,
    ground: Phaser.GameObjects.Graphics,
    reduced = false,
  ): void {
    this.update(state, previousPositions, reduced);
    if (reduced) return;

    for (const w of this.wakes) {
      const age = state.tick - w.tick;
      if (age < 0 || age >= WAKE_LIFETIME) continue;
      const progress = age / WAKE_LIFETIME;
      const alpha = (1 - progress) * (w.kind === "water" ? 0.52 : 0.24);
      const x = w.x * scale;
      const y = w.y * scale;

      if (w.kind === "water") {
        // V-shaped stern foam chevron expanding cleanly behind the Gunboat hull
        const waterAlpha = (1 - progress) * 0.62;
        const spread = 8 + progress * 15;
        const back = 10 + progress * 12;
        const cos = Math.cos(w.heading);
        const sin = Math.sin(w.heading);
        const perpX = -sin;
        const perpY = cos;
        const leftX = x - cos * back + perpX * spread;
        const leftY = y - sin * back + perpY * spread * 0.72;
        const rightX = x - cos * back - perpX * spread;
        const rightY = y - sin * back - perpY * spread * 0.72;
        ground.lineStyle(2.2, w.color, waterAlpha);
        ground.lineBetween(x, y, leftX, leftY);
        ground.lineBetween(x, y, rightX, rightY);
        ground.lineStyle(1.1, 0xffffff, waterAlpha * 0.65);
        ground.lineBetween(
          x,
          y,
          x - cos * (back * 0.7) + perpX * (spread * 0.55),
          y - sin * (back * 0.7) + perpY * (spread * 0.55) * 0.72,
        );
        ground.lineBetween(
          x,
          y,
          x - cos * (back * 0.7) - perpX * (spread * 0.55),
          y - sin * (back * 0.7) - perpY * (spread * 0.55) * 0.72,
        );
      } else {
        // Subtle dual-tread earthen dust puff that never obscures units
        const r = 3.5 + progress * 5.5;
        ground.fillStyle(w.color, alpha);
        ground.fillEllipse(x, y + 3, r * 2, r * 1.25);
      }
    }
  }

  active(): readonly MovementWake[] {
    return this.wakes;
  }

  reset(): void {
    this.wakes = [];
    this.lastTick = -1;
    this.observedIds.clear();
  }
}
