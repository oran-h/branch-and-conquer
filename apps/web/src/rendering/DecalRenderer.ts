import type Phaser from "phaser";
import { HIDDEN_SOURCE } from "@bac/simulation";
import {
  TERRAIN_BRIDGE,
  TERRAIN_LAKE,
  TERRAIN_MUD,
  type BattleEvent,
  type EntityKind,
  type GameState,
} from "@bac/shared";
import { altitudeOf, PRESENTATION } from "../art/presentation";
import { WORLD_TO_SCREEN as scale } from "./metrics";

/** Maximum number of active persistent decals kept in the ring buffer. */
export const MAX_DECALS = 120;
/** Total lifetime of a land decal in simulation ticks (20s at Normal speed). */
export const DECAL_LIFETIME = 400;
/** Tick age at which a land decal begins fading smoothly to zero. */
export const DECAL_FADE_START = 280;
/** Shorter lifetime for concentric water-impact ripples (1.8s). */
export const WATER_RIPPLE_LIFETIME = 36;

export type DecalKind = "crater" | "scorch" | "burn" | "water-ripple";
export type DecalSurface = "land" | "mud" | "bridge" | "water";

export interface BattleDecal {
  kind: DecalKind;
  surface: DecalSurface;
  /** World coordinates (1000 units per tile). */
  x: number;
  y: number;
  /** Simulation tick when the decal was created. */
  tick: number;
  lifetime: number;
  /** Base radius in screen pixels at zoom 1. */
  radius: number;
  /** Deterministic hash for organic shape variation (never Math.random). */
  seed: number;
}

/** Deterministic 32-bit integer hash for organic decal variation. */
function hashSeed(
  tick: number,
  x: number,
  y: number,
  entityId: number,
  occurrence: number,
): number {
  let h = Math.imul(tick ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ x, 0xc2b2ae35);
  h = Math.imul(h ^ y, 0x27d4eb2d);
  h = Math.imul(h ^ entityId, 0x165667b1);
  h = Math.imul(h ^ (occurrence + 1), 0x45d9f3b);
  return (h ^ (h >>> 15)) >>> 0 || 1;
}

function tileExplored(
  state: Pick<GameState, "map" | "explored">,
  x: number,
  y: number,
): boolean {
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  if (tx < 0 || ty < 0 || tx >= state.map.width || ty >= state.map.height) {
    return false;
  }
  const explored = state.explored[0];
  return (
    !explored ||
    explored.length === 0 ||
    explored[ty * state.map.width + tx] === 1
  );
}

function surfaceAt(
  state: Pick<GameState, "map">,
  x: number,
  y: number,
): DecalSurface {
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  if (tx < 0 || ty < 0 || tx >= state.map.width || ty >= state.map.height) {
    return "land";
  }
  const t = state.map.terrain[ty * state.map.width + tx];
  if (t === TERRAIN_LAKE) return "water";
  if (t === TERRAIN_BRIDGE) return "bridge";
  if (t === TERRAIN_MUD) return "mud";
  return "land";
}

function classifyEvent(
  event: BattleEvent,
  shooterKind: EntityKind | undefined,
  victimKind: EntityKind | undefined,
): { kind: DecalKind; radius: number } | undefined {
  if (event.tunnelId !== undefined) return undefined;

  if (event.type === "shot") {
    // Redacted target: shooter is visible, target is in unexplored shroud (`to` collapsed onto `from`).
    // Never place an impact decal at the shooter's position.
    if (
      event.entityId !== HIDDEN_SOURCE &&
      event.from.x === event.to.x &&
      event.from.y === event.to.y
    ) {
      return undefined;
    }
    if (event.entityId === HIDDEN_SOURCE) {
      // Shot originated in unexplored shroud; only impact at `to` is visible.
      return { kind: "burn", radius: 7 };
    }
    if (event.hit && altitudeOf(event.hit.targetKind) > 0) {
      return undefined;
    }
    const tracer = shooterKind ? PRESENTATION[shooterKind]?.tracer : undefined;
    if (tracer === "artillery") return { kind: "crater", radius: 22 };
    if (tracer === "rocket" || tracer === "salvo" || tracer === "grenade") {
      return { kind: "scorch", radius: 14 };
    }
    if (tracer === "heavy") return { kind: "burn", radius: 7.5 };
    // Plain light rifle shots do not clutter the ground with persistent craters.
    return undefined;
  }

  if (
    event.type === "airstrike-impact" ||
    event.type === "strike-drone-impact" ||
    event.type === "wreck-impact"
  ) {
    return {
      kind: "crater",
      radius: event.type === "strike-drone-impact" ? 24 : 20,
    };
  }

  if (
    event.type === "drone-impact" ||
    event.type === "drone-splash-hit" ||
    event.type === "splash-hit"
  ) {
    return { kind: "scorch", radius: event.type === "drone-impact" ? 16 : 12 };
  }

  if (event.type === "destroyed") {
    if (victimKind === "headquarters") return { kind: "crater", radius: 26 };
    if (victimKind && PRESENTATION[victimKind]?.wreckSmoke) {
      return { kind: "scorch", radius: 16 };
    }
    return undefined;
  }

  return undefined;
}

/**
 * Persistent, purely cosmetic battlefield decals (craters, scorch marks, and
 * water impact ripples) rendered on `groundMarks` beneath units, selection
 * rings, and Fog of War.
 *
 * Strictly consumes `observed()` state, deduplicates events across frames and
 * save-load boundaries, and uses deterministic integer hashing (no Math.random).
 */
export class DecalRenderer {
  private decals: BattleDecal[] = [];
  private lastTick = -1;
  private seenAtLastTick = new Map<string, number>();
  private readonly kinds = new Map<number, EntityKind>();

  update(
    state: Pick<GameState, "tick" | "map" | "explored" | "entities" | "events">,
  ): void {
    // Reset cleanly on new match, rewind, or forward save-load jump.
    if (
      this.lastTick >= 0 &&
      (state.tick < this.lastTick || state.tick > this.lastTick + 40)
    ) {
      this.reset();
      this.lastTick = state.tick;
      for (const e of state.entities) this.kinds.set(e.id, e.kind);
      return;
    }

    for (const e of state.entities) this.kinds.set(e.id, e.kind);

    if (state.tick > this.lastTick) {
      this.seenAtLastTick.clear();
    }

    const tickOccurrences = new Map<string, number>();
    for (const event of state.events) {
      if (this.lastTick >= 0 && event.tick < this.lastTick) continue;
      if (event.tick > state.tick) continue;

      const key = `${event.tick}:${event.type}:${event.entityId}:${event.to.x}:${event.to.y}`;
      const occ = tickOccurrences.get(key) ?? 0;
      tickOccurrences.set(key, occ + 1);

      if (event.tick === this.lastTick) {
        const already = this.seenAtLastTick.get(key) ?? 0;
        if (occ < already) continue;
      }
      if (event.tick === state.tick) {
        this.seenAtLastTick.set(key, occ + 1);
      }

      if (!tileExplored(state, event.to.x, event.to.y)) continue;

      const entityKind = this.kinds.get(event.entityId);
      const classified = classifyEvent(event, entityKind, entityKind);
      if (!classified) continue;

      const surface = surfaceAt(state, event.to.x, event.to.y);
      const isWater = surface === "water";
      const seed = hashSeed(
        event.tick,
        event.to.x,
        event.to.y,
        event.entityId,
        occ,
      );

      this.decals.push({
        kind: isWater ? "water-ripple" : classified.kind,
        surface,
        x: event.to.x,
        y: event.to.y,
        tick: event.tick,
        lifetime: isWater ? WATER_RIPPLE_LIFETIME : DECAL_LIFETIME,
        radius: classified.radius,
        seed,
      });
    }

    this.lastTick = state.tick;
    this.decals = this.decals
      .filter((d) => state.tick - d.tick < d.lifetime)
      .slice(-MAX_DECALS);
  }

  render(
    state: Pick<GameState, "tick" | "map" | "explored" | "entities" | "events">,
    ground: Phaser.GameObjects.Graphics,
    reduced = false,
  ): void {
    this.update(state);
    const mapId = state.map.id ?? "verdant-divide";

    for (const d of this.decals) {
      const age = state.tick - d.tick;
      if (age < 0 || age >= d.lifetime) continue;
      const x = d.x * scale;
      const y = d.y * scale;

      if (d.kind === "water-ripple") {
        const progress = age / d.lifetime;
        const alpha = (1 - progress) * 0.55;
        const r = reduced
          ? d.radius * 0.85
          : d.radius * (0.45 + progress * 1.15);
        ground.lineStyle(1.6, 0xd4eef7, alpha);
        ground.strokeEllipse(x, y, r * 2, r * 1.12);
        if (!reduced && progress < 0.7) {
          ground.lineStyle(1.1, 0x9fd8ec, alpha * 0.65);
          ground.strokeEllipse(x, y, r * 1.25, r * 0.7);
        }
        continue;
      }

      const fade =
        age <= DECAL_FADE_START
          ? 1
          : Math.max(
              0,
              1 - (age - DECAL_FADE_START) / (d.lifetime - DECAL_FADE_START),
            );

      const rimColor =
        d.surface === "bridge"
          ? 0x3b3f40
          : d.surface === "mud"
            ? 0x2b2419
            : mapId === "copper-spring"
              ? 0x5c4631
              : mapId === "alpine-spring"
                ? 0x4b5357
                : 0x453b29;

      const angleBase = ((d.seed & 0xff) / 255) * Math.PI * 2;
      const squash = 0.68; // Matches 42° oblique ground foreshortening

      if (d.kind === "crater") {
        // Outer upturned earth / concrete debris ring
        ground.fillStyle(rimColor, 0.34 * fade);
        ground.fillEllipse(x, y, d.radius * 2.15, d.radius * 2.15 * squash);
        // Radial scorch streaks so craters never read as plain black circles
        ground.lineStyle(2.2, 0x1e1b16, 0.36 * fade);
        for (let i = 0; i < 5; i++) {
          const a =
            angleBase + i * 1.26 + (((d.seed >>> (i * 3)) & 7) - 3.5) * 0.08;
          const len = d.radius * (0.85 + ((d.seed >>> (i * 4)) & 7) / 14);
          ground.lineBetween(
            x + Math.cos(a) * d.radius * 0.25,
            y + Math.sin(a) * d.radius * 0.25 * squash,
            x + Math.cos(a) * len,
            y + Math.sin(a) * len * squash,
          );
        }
        // Deep charred crater pit
        ground.fillStyle(0x181511, 0.48 * fade);
        ground.fillEllipse(x, y, d.radius * 1.18, d.radius * 1.18 * squash);
        // Subtle sunlit rim highlight on SE lip (NW sun)
        ground.lineStyle(
          1.2,
          d.surface === "bridge" ? 0x6b7070 : 0x736449,
          0.24 * fade,
        );
        ground.strokeEllipse(x, y, d.radius * 1.45, d.radius * 1.45 * squash);
      } else if (d.kind === "scorch") {
        ground.fillStyle(rimColor, 0.26 * fade);
        ground.fillEllipse(x, y, d.radius * 1.9, d.radius * 1.9 * squash);
        ground.fillStyle(0x1b1814, 0.4 * fade);
        ground.fillEllipse(x, y, d.radius * 1.15, d.radius * 1.15 * squash);
        ground.lineStyle(1.5, 0x1c1914, 0.32 * fade);
        for (let i = 0; i < 4; i++) {
          const a =
            angleBase + i * 1.57 + (((d.seed >>> (i * 3)) & 3) - 1.5) * 0.14;
          const len = d.radius * 0.95;
          ground.lineBetween(
            x,
            y,
            x + Math.cos(a) * len,
            y + Math.sin(a) * len * squash,
          );
        }
      } else {
        // Subtle heavy-shot impact burn mark
        ground.fillStyle(rimColor, 0.24 * fade);
        ground.fillEllipse(x, y, d.radius * 1.7, d.radius * 1.7 * squash);
        ground.fillStyle(0x1d1a15, 0.34 * fade);
        ground.fillEllipse(x, y, d.radius * 0.95, d.radius * 0.95 * squash);
      }
    }
  }

  active(): readonly BattleDecal[] {
    return this.decals;
  }

  reset(): void {
    this.decals = [];
    this.lastTick = -1;
    this.seenAtLastTick.clear();
    this.kinds.clear();
  }
}
