import type Phaser from "phaser";
import type { BattleEvent, EntityKind, GameState } from "@bac/shared";
import { PRESENTATION } from "../art/presentation";
import { WORLD_TO_SCREEN as scale } from "./metrics";

/** A destroyed Tank or building smokes for 2.5 seconds (20 ticks/second). */
export const PLUME_TICKS = 50;
/** Each airstrike impact leaves a puff for 1.5 seconds. */
export const PUFF_TICKS = 30;
/** At most this many smoke sources are drawn; the oldest go first. */
export const SMOKE_LIMIT = 24;

export interface SmokeSource {
  kind: "plume" | "puff";
  /** World position. */
  x: number;
  y: number;
  /** Tick of the event that started it. */
  tick: number;
  lifetime: number;
  /** Varies the puffs between sources without randomness. */
  seed: number;
  /** False for scenery smoke, which already sits on its own scorch decal. */
  scorch?: boolean;
}

function sourceOf(
  event: BattleEvent,
  kind: EntityKind | undefined,
): SmokeSource | undefined {
  const at = { x: event.to.x, y: event.to.y, tick: event.tick };
  // A crashed helicopter's wreck burns where it lands (#328).
  if (event.type === "wreck-impact")
    return {
      kind: "plume",
      ...at,
      lifetime: PLUME_TICKS,
      seed: at.x + at.y,
    };
  if (event.type === "airstrike-impact")
    return { kind: "puff", ...at, lifetime: PUFF_TICKS, seed: at.x + at.y };
  if (event.type === "destroyed" && kind && PRESENTATION[kind].wreckSmoke)
    return {
      kind: "plume",
      ...at,
      lifetime: PLUME_TICKS,
      seed: event.entityId,
    };
  return undefined;
}

/**
 * Remembers smoke from battle events for longer than the simulation keeps
 * the events themselves (40 ticks). Rendering only: it reads the state and
 * never changes it, so replays and state hashes are unaffected.
 */
export class SmokeTracker {
  private sources: SmokeSource[] = [];
  /** Events from this tick on have not been seen yet. */
  private nextTick = 0;
  /**
   * Kinds of every entity seen this match: a destroyed entity has left the
   * state by the time its event is drawn. Ids are never reused in a match.
   */
  private readonly kinds = new Map<number, EntityKind>();

  update(state: Pick<GameState, "tick" | "entities" | "events">): void {
    // A new match starts again from tick 0.
    if (state.tick < this.nextTick) this.reset();
    for (const entity of state.entities) this.kinds.set(entity.id, entity.kind);
    for (const event of state.events) {
      // step() has finished every tick before state.tick, and each event is
      // seen on many frames: record it only the first time.
      if (event.tick < this.nextTick) continue;
      const source = sourceOf(event, this.kinds.get(event.entityId));
      if (source) this.sources.push(source);
    }
    this.nextTick = state.tick;
    this.sources = this.sources
      .filter((source) => state.tick - source.tick < source.lifetime)
      .slice(-SMOKE_LIMIT);
  }

  active(): readonly SmokeSource[] {
    return this.sources;
  }

  reset(): void {
    this.sources = [];
    this.nextTick = 0;
    this.kinds.clear();
  }
}

/** Screen pixels at zoom 1 (a tile is 40 pixels; a Tank is drawn 54 wide). */
const SIZES = {
  plume: { puffs: 8, rise: 70, radius: 12, grow: 18, alpha: 0.5, scorch: 48 },
  puff: { puffs: 4, rise: 34, radius: 8, grow: 12, alpha: 0.42, scorch: 28 },
};

export interface DrawnSmoke {
  kind: SmokeSource["kind"];
  x: number;
  y: number;
  /** Ticks since the event, when the frame was drawn. */
  age: number;
  /** Whether rising puffs were drawn (false with reduced motion). */
  rising: boolean;
}

let drawn: readonly DrawnSmoke[] = [];

/** The smoke drawn in the last rendered frame (for development checks). */
export function drawnSmoke(): readonly DrawnSmoke[] {
  return drawn;
}

/**
 * Draws a dark scorch mark on the ground layer, under units, and light,
 * translucent smoke rising above it. The caller draws the smoke before team,
 * selection and target markers, so those stay readable on top of it.
 */
export function drawSmoke(
  g: Phaser.GameObjects.Graphics,
  ground: Phaser.GameObjects.Graphics,
  sources: readonly SmokeSource[],
  tick: number,
  reduced: boolean,
): void {
  drawn = sources.map((source) => ({
    kind: source.kind,
    x: source.x,
    y: source.y,
    age: tick - source.tick,
    rising: !reduced,
  }));
  for (const source of sources) {
    const size = SIZES[source.kind],
      age = tick - source.tick,
      fade = 1 - age / source.lifetime,
      x = source.x * scale,
      y = source.y * scale;
    if (source.scorch !== false) {
      ground.fillStyle(0x1d1b16, 0.35 * fade);
      ground.fillEllipse(x, y + 4, size.scorch, size.scorch * 0.45);
    }
    if (reduced) {
      // A still haze that only fades.
      g.fillStyle(0x6e726b, size.alpha * 0.8 * fade);
      g.fillCircle(x, y - size.rise * 0.3, size.radius + size.grow * 0.5);
      continue;
    }
    for (let puff = 0; puff < size.puffs; puff++) {
      // Puffs leave one after another, rise, spread and thin out.
      const start = (puff / size.puffs) * source.lifetime * 0.35,
        life = Math.min(
          1,
          Math.max(0, (age - start) / (source.lifetime * 0.65)),
        );
      if (life <= 0 || life >= 1) continue;
      const drift = Math.sin(source.seed * 0.7 + puff * 1.9) * size.grow * life;
      g.fillStyle(puff % 2 ? 0x7d817a : 0x5f635d, size.alpha * (1 - life));
      g.fillCircle(
        x + drift,
        y - 6 - size.rise * life,
        size.radius + size.grow * life,
      );
    }
  }
}
