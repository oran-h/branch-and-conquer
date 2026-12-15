import { describe, expect, it } from "vitest";
import {
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
} from "@bac/simulation";
import {
  CLEAR_TICKS,
  DEFINITIONS,
  RAIN_SPEED_PERCENT,
  RAIN_TICKS,
  raining,
  ticksUntilWeatherChange,
  TERRAIN_OPEN,
  TERRAIN_WATER,
  tileCenter,
} from "@bac/content";
import type { PlayerId } from "@bac/shared";

describe("rain cycle", () => {
  it("is clear first, rains for RAIN_TICKS, then repeats", () => {
    expect(raining(0)).toBe(false);
    expect(raining(CLEAR_TICKS - 1)).toBe(false);
    expect(raining(CLEAR_TICKS)).toBe(true);
    expect(raining(CLEAR_TICKS + RAIN_TICKS - 1)).toBe(true);
    expect(raining(CLEAR_TICKS + RAIN_TICKS)).toBe(false);
    expect(raining(2 * CLEAR_TICKS + RAIN_TICKS)).toBe(true);
  });

  it("counts down to the next change", () => {
    expect(ticksUntilWeatherChange(0)).toBe(CLEAR_TICKS);
    expect(ticksUntilWeatherChange(CLEAR_TICKS)).toBe(RAIN_TICKS);
    expect(ticksUntilWeatherChange(CLEAR_TICKS + RAIN_TICKS - 1)).toBe(1);
  });
});

type Walker = "soldier" | "tank" | "harvester" | "heavy-harvester" | "gunboat";

/**
 * Distance a lone unit of `kind` covers in 20 ticks starting at `tick`, on a
 * flat field of one terrain (open ground, or water for a ship), so the walk
 * measures the weather alone and not the map's terrain or hills.
 */
function walk(
  tick: number,
  kind: Walker = "soldier",
  owner: PlayerId = 0,
): number {
  const state = createGame(1);
  state.map = {
    ...state.map,
    terrain: state.map.terrain.map(() =>
      kind === "gunboat" ? TERRAIN_WATER : TERRAIN_OPEN,
    ),
    elevation: undefined,
  };
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.tick = tick;
  const unit = spawnEntity(state, kind, owner, tileCenter(12, 10));
  unit.order = { type: "move", destination: tileCenter(28, 10) };
  const start = unit.x;
  for (let i = 0; i < 20; i++) step(state);
  return unit.x - start;
}

/** Rain multiplies a ground unit's speed and rounds once (`movement.ts`). */
const rainy = (kind: Walker) =>
  Math.max(
    1,
    Math.round((DEFINITIONS[kind].movement!.speed * RAIN_SPEED_PERCENT) / 100),
  );

describe("rain slows ground units", () => {
  it("moves units at RAIN_SPEED_PERCENT while it rains and at full speed otherwise", () => {
    const speed = DEFINITIONS.soldier.movement!.speed;
    expect(walk(0)).toBe(20 * speed);
    expect(walk(CLEAR_TICKS)).toBe(20 * rainy("soldier"));
    expect(walk(CLEAR_TICKS + RAIN_TICKS)).toBe(20 * speed);
  });

  it.each(
    (["soldier", "tank", "harvester", "heavy-harvester"] as const).flatMap(
      (kind) => [0, 1].map((owner) => [kind, owner as PlayerId] as const),
    ),
  )("slows a %s of player %i in rain", (kind, owner) => {
    expect(walk(0, kind, owner)).toBe(20 * DEFINITIONS[kind].movement!.speed);
    expect(walk(CLEAR_TICKS, kind, owner)).toBe(20 * rainy(kind));
  });

  it("leaves ships at full speed: rain slows ground units only", () => {
    expect(walk(CLEAR_TICKS, "gunboat")).toBe(walk(0, "gunboat"));
    expect(walk(CLEAR_TICKS, "gunboat")).toBeGreaterThan(0);
  });

  it("continues identically across a weather change after restore", () => {
    const state = createGame(2);
    state.tick = CLEAR_TICKS - 30;
    for (let i = 0; i < 10; i++) step(state);
    const copy = restore(serialize(state));
    for (let i = 0; i < 60; i++) {
      step(state);
      step(copy);
    }
    expect(hashState(copy)).toBe(hashState(state));
  });
});
