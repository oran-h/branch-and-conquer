import { describe, expect, it } from "vitest";
import { createGame, spawnEntity } from "@bac/simulation";
import { tileCenter } from "@bac/content";
import type { Entity, Point } from "@bac/shared";
import { pickAt } from "../../../apps/web/src/input/pick";
import {
  altitudeOf,
  PRESENTATION,
} from "../../../apps/web/src/art/presentation";
import { clickDistance } from "../../../apps/web/src/art/units3d";
import { WORLD_TO_SCREEN } from "../../../apps/web/src/rendering/metrics";

const lift = altitudeOf("aircraft") / WORLD_TO_SCREEN;

/** An aircraft and a Sentinel standing on the ground right under it. */
function scene() {
  const state = createGame();
  state.entities = [];
  const ground = tileCenter(10, 13);
  const plane = spawnEntity(state, "aircraft", 0, ground);
  const sentinel = spawnEntity(state, "soldier", 0, ground);
  return { state, plane, sentinel, ground };
}

const above = (point: Point, world: number): Point => ({
  x: point.x,
  y: point.y - world,
});

describe("aircraft drawn altitude", () => {
  it("lifts only flyers", () => {
    expect(altitudeOf("aircraft")).toBeGreaterThan(0);
    for (const kind of [
      "soldier",
      "harvester",
      "turret",
      "headquarters",
    ] as const)
      expect(altitudeOf(kind)).toBe(0);
  });

  it("measures a click to the drawn body, not the ground position", () => {
    const { plane, ground } = scene();
    expect(clickDistance(plane, above(ground, lift))).toBe(0);
    expect(clickDistance(plane, ground)).toBeCloseTo(lift);
  });
});

describe("picking an aircraft", () => {
  it("selects the aircraft by clicking its body, even over a unit below it", () => {
    const { state, plane, ground } = scene();
    const picked = pickAt(state.entities, above(ground, lift));
    expect(picked?.id).toBe(plane.id);
  });

  it("hits within the body's hit radius and not beyond it", () => {
    const { state, plane, ground } = scene();
    const body = above(ground, lift);
    const hit = PRESENTATION.aircraft.hitRadius;
    const near = pickAt([plane], { x: body.x + hit * 0.8, y: body.y });
    const far = pickAt([plane], { x: body.x + hit * 1.2, y: body.y });
    expect(near?.id).toBe(plane.id);
    expect(far).toBeUndefined();
    expect(state.entities).toContain(plane);
  });

  it("picks the visible body when a ground unit is drawn at the same screen spot", () => {
    // The projected overlap: the plane's lifted body is drawn exactly where a
    // Sentinel stands further up the screen, so both are under the cursor.
    const state = createGame();
    state.entities = [];
    const spot = tileCenter(10, 13);
    const sentinel = spawnEntity(state, "soldier", 0, spot);
    const plane = spawnEntity(state, "aircraft", 0, {
      x: spot.x,
      y: spot.y + lift,
    });
    const hit = PRESENTATION.aircraft.hitRadius;
    // A tie, and a click nearer the Sentinel than the body, both pick the plane.
    expect(pickAt(state.entities, spot)?.id).toBe(plane.id);
    const nearSentinel = { x: spot.x, y: spot.y - hit * 0.5 };
    expect(clickDistance(sentinel, nearSentinel)).toBeLessThan(
      clickDistance(plane, nearSentinel),
    );
    expect(pickAt(state.entities, nearSentinel)?.id).toBe(plane.id);
    // Beyond the body's radius the Sentinel is still pickable.
    const away = { x: spot.x, y: spot.y - hit * 1.5 };
    expect(clickDistance(plane, away)).toBeGreaterThan(hit);
    expect(pickAt(state.entities, away)?.id).toBe(sentinel.id);
  });

  it("does not take a click on the ground under it, which belongs to the unit there", () => {
    const { state, sentinel, plane, ground } = scene();
    expect(lift).toBeGreaterThan(PRESENTATION.aircraft.hitRadius);
    expect(pickAt(state.entities, ground)?.id).toBe(sentinel.id);
    // With nothing on the ground, the shadow alone is not a target.
    expect(pickAt([plane] as Entity[], ground)).toBeUndefined();
  });
});
