import { describe, expect, it } from "vitest";
import { DEFINITIONS } from "@bac/content";
import {
  canObserve,
  createGame,
  headquarters,
  siteCheck,
  spawnEntity,
  step,
  walkable,
} from "@bac/simulation";
import { TICKS_PER_SECOND, TILE, type GameState } from "@bac/shared";
import { ownEverything } from "./territory-helpers";

// Does an Observation Tower (#351) buy enough warning to be worth its
// price? A squad of red Sentinels walks from mid-map toward the blue
// headquarters; the trial measures the tick blue first observes one of
// them, with and without a finished tower in front of its base.

/** The nearest tile to (tx, ty) with walkable ground on it and below it. */
function openNear(state: GameState, tx: number, ty: number) {
  for (let r = 0; r < 10; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++)
        if ([0, 1, 2].every((i) => walkable(state, tx + dx, ty + dy + i)))
          return { x: tx + dx, y: ty + dy };
  throw new Error("no open ground");
}

function raid(withTower: boolean): number {
  const state: GameState = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  ownEverything(state, 0);
  const hq = headquarters(state, 0)!;
  const hx = Math.floor(hq.x / TILE),
    hy = Math.floor(hq.y / TILE);
  if (withTower) {
    let placed = false;
    for (let d = 5; d < 12 && !placed; d++)
      for (const dy of [-2, -1, 0, 1, 2])
        if (
          !placed &&
          siteCheck(state, 0, "observation-tower", hx + d, hy + dy).ok
        ) {
          spawnEntity(state, "observation-tower", 0, {
            x: (hx + d + 0.5) * TILE,
            y: (hy + dy + 0.5) * TILE,
          });
          placed = true;
        }
    expect(placed).toBe(true);
  }
  // Open ground about 30 tiles out, toward the middle of the map.
  const start = openNear(state, hx + 30, hy - 8);
  const raiders = [0, 1, 2].map((i) => {
    const raider = spawnEntity(state, "soldier", 1, {
      x: (start.x + 0.5) * TILE,
      y: (start.y + i + 0.5) * TILE,
    });
    raider.order = {
      type: "move",
      destination: { x: hq.x + 3 * TILE, y: hq.y },
    };
    return raider;
  });
  for (let tick = 0; tick < 2400; tick++) {
    step(state);
    if (raiders.some((r) => canObserve(state, 0, r))) return state.tick;
  }
  throw new Error("never seen");
}

describe("the Observation Tower's early warning (#351)", () => {
  it("shows a raid several seconds sooner than the base alone", () => {
    const without = raid(false);
    const withTower = raid(true);
    const seconds = (without - withTower) / TICKS_PER_SECOND;
    // About as long as the tower's extra reach takes a Sentinel to walk.
    const reach =
      (DEFINITIONS["observation-tower"].vision -
        DEFINITIONS.headquarters.vision) /
      DEFINITIONS.soldier.movement!.speed;
    expect(seconds).toBeGreaterThan(5);
    expect(seconds).toBeLessThan(reach + 10);
  });
});
