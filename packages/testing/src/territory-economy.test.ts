import { describe, expect, it } from "vitest";
import { createGame } from "@bac/simulation";
import { routeBack, runEconomyExperiment } from "./territory-economy";

/**
 * The paired economic validation (#365): the measurement runs through
 * `pnpm experiment:territory`; these tests check its route rule and that it
 * pairs every scenario, map and condition deterministically.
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

  it("pairs both scenarios, maps and conditions deterministically", () => {
    const rows = runEconomyExperiment({ maxTicks: 600 });
    expect(rows).toHaveLength(8);
    const keys = rows.map((r) => `${r.scenario}/${r.map}/${r.restriction}`);
    expect(new Set(keys).size).toBe(8);
    for (const row of rows) {
      expect(row.income[0]).toBeGreaterThanOrEqual(0);
      expect(row.income[1]).toBeGreaterThanOrEqual(0);
      for (const tick of [
        row.lostTick,
        row.regainedTick,
        row.harvestAgainTick,
        row.disconnectedTick,
        row.reconnectedTick,
      ])
        if (tick !== null) {
          expect(tick).toBeGreaterThanOrEqual(0);
          expect(tick).toBeLessThanOrEqual(600);
        }
      expect(row.routeBlockedTicks).toBeGreaterThanOrEqual(0);
    }
    expect(runEconomyExperiment({ maxTicks: 600 })).toEqual(rows);
  });

  it("with the restriction blue never loads crystals at the deposit while red owns it", () => {
    const rows = runEconomyExperiment({ maxTicks: 3000 });
    for (const row of rows.filter((r) => r.restriction))
      expect(row.pickupsWhileHostile, `${row.scenario}/${row.map}`).toBe(0);
    expect(
      rows.some(
        (r) =>
          r.scenario === "held-ground" &&
          !r.restriction &&
          r.pickupsWhileHostile > 0,
      ),
    ).toBe(true);
  });
});
