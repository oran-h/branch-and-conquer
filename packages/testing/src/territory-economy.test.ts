import { describe, expect, it } from "vitest";
import { createGame } from "@bac/simulation";
import { routeBack } from "./territory-economy";

/**
 * The paired economic validation (#365): the measurement runs through
 * `pnpm experiment:territory`; these fast tests check its route rule. Paired experiment runs are an
 * explicit measurement, rather than repeated whole-match unit tests.
 */
describe("territory economy experiment", () => {
  it("routeBack is false when red owns a full cut line, and true once it opens", () => {
    const state = createGame();
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const { width, height } = state.map;
    state.map.terrain.fill(0);
    state.territory!.owner.fill(-1);
    const target = { x: 32, y: 24 };
    expect(routeBack(state, target)).toBe(true);
    for (let y = 0; y < height; y++) state.territory!.owner[y * width + 20] = 1;
    expect(routeBack(state, target)).toBe(false);
    state.territory!.owner[30 * width + 20] = -1;
    expect(routeBack(state, target)).toBe(true);
  });

  it("routeBack with a reach succeeds at the edge of enemy ground around the target", () => {
    const state = createGame();
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const { width } = state.map;
    state.map.terrain.fill(0);
    state.territory!.owner.fill(-1);
    const target = { x: 32, y: 24 };
    // Red owns a disc of radius 3 around the target: the target itself is
    // unreachable without crossing it, but its edge is not.
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++)
        if (dx * dx + dy * dy <= 9)
          state.territory!.owner[(target.y + dy) * width + target.x + dx] = 1;
    expect(routeBack(state, target)).toBe(false);
    expect(routeBack(state, target, 4)).toBe(true);
  });

  it("routeBack is false, not an error, when nothing is walkable", () => {
    const state = createGame();
    state.map.terrain.fill(1);
    expect(routeBack(state, { x: 32, y: 24 })).toBe(false);
  });
});
