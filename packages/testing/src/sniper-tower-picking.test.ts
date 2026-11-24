import { describe, expect, it } from "vitest";
import { createGame, spawnEntity } from "@bac/simulation";
import { tileCenter } from "@bac/content";
import type { Entity, Point } from "@bac/shared";
import { pickAt } from "../../../apps/web/src/input/pick";
import { muzzle, onBarrel } from "../../../apps/web/src/rendering/buildings";
import { PRESENTATION } from "../../../apps/web/src/art/presentation";
import { clickDistance } from "../../../apps/web/src/art/units3d";
import { WORLD_TO_SCREEN } from "../../../apps/web/src/rendering/metrics";

/** A lone building of `kind` on an otherwise empty battlefield. */
function lone(kind: "sniper-tower" | "turret", facing: number) {
  const state = createGame();
  state.entities = [];
  const building = spawnEntity(state, kind, 0, tileCenter(10, 13));
  building.facing = facing;
  return { state, building };
}

/**
 * The simulation point `share` of the way along a building's drawn barrel,
 * from its pivot to its muzzle, moved `side` screen pixels across it.
 */
function alongBarrel(building: Entity, share: number, side = 0): Point {
  const barrel = PRESENTATION[building.kind].barrel!;
  const x = building.x * WORLD_TO_SCREEN,
    y = building.y * WORLD_TO_SCREEN;
  const end = muzzle(building.kind, x, y, building.facing)!;
  const dx = end.x - x,
    dy = end.y - (y - barrel.pivotY),
    length = Math.hypot(dx, dy);
  return {
    x: (x + dx * share - (dy / length) * side) / WORLD_TO_SCREEN,
    y:
      (y - barrel.pivotY + dy * share + (dx / length) * side) / WORLD_TO_SCREEN,
  };
}

const FACINGS = [0, Math.PI / 2, Math.PI, -Math.PI / 3, 2.5];

describe("clicking a Sniper Tower's rifle", () => {
  it.each(FACINGS)(
    "hits the tower beyond its hit radius when aimed at %s",
    (facing) => {
      const { state, building } = lone("sniper-tower", facing);
      const point = alongBarrel(building, 0.9);
      expect(onBarrel(building, point)).toBe(true);
      expect(pickAt(state.entities, point)?.id).toBe(building.id);
    },
  );

  it("covers the point the review found outside the hit radius", () => {
    // 27 pixels right of the tower, at the height of its rifle on the baked
    // tower's platform: the rifle, aimed east.
    const { state, building } = lone("sniper-tower", 0);
    const point = {
      x: building.x + 27 / WORLD_TO_SCREEN,
      y:
        building.y -
        PRESENTATION["sniper-tower"].barrel!.pivotY / WORLD_TO_SCREEN,
    };
    expect(clickDistance(building, point)).toBeGreaterThan(
      PRESENTATION["sniper-tower"].hitRadius,
    );
    expect(pickAt(state.entities, point)?.id).toBe(building.id);
  });

  it("misses past the muzzle and beside the barrel", () => {
    const { state, building } = lone("sniper-tower", 0);
    for (const point of [
      alongBarrel(building, 1.25),
      alongBarrel(building, 0.9, 7),
      alongBarrel(building, 0.9, -7),
    ]) {
      expect(onBarrel(building, point)).toBe(false);
      expect(pickAt(state.entities, point)).toBeUndefined();
    }
  });

  it("still lets a closer unit win the click", () => {
    const { state, building } = lone("sniper-tower", 0);
    const point = alongBarrel(building, 0.9);
    const sentinel = spawnEntity(state, "soldier", 0, {
      x: Math.round(point.x + 200),
      y: Math.round(point.y + 300),
    });
    expect(clickDistance(sentinel, point)).toBeLessThan(
      clickDistance(building, point),
    );
    expect(pickAt(state.entities, point)?.id).toBe(sentinel.id);
  });

  it("follows the Turret's shorter barrel the same way", () => {
    const { state, building } = lone("turret", Math.PI / 4);
    expect(pickAt(state.entities, alongBarrel(building, 0.9))?.id).toBe(
      building.id,
    );
    expect(onBarrel(building, alongBarrel(building, 1.4))).toBe(false);
  });
});
