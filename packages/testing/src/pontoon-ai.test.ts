import { describe, expect, it } from "vitest";
import {
  PONTOON_COST,
  TERRAIN_OPEN,
  TERRAIN_WATER,
  tileCenter,
} from "@bac/content";
import { createGame, observe, spawnEntity } from "@bac/simulation";
import { findPontoonSite, planPontoons } from "@bac/computer-ai";

function aiRiverState() {
  const state = createGame(88);
  state.tick = 2400;
  state.explored[1].fill(1);
  for (let y = 14; y <= 24; y++) {
    for (let x = 14; x <= 24; x++) {
      const idx = y * state.map.width + x;
      state.map.terrain[idx] =
        x >= 18 && x <= 19 ? TERRAIN_WATER : TERRAIN_OPEN;
      if (state.map.elevation) state.map.elevation[idx] = 0;
    }
  }
  return state;
}

describe("Pontoon AI planning (#684)", () => {
  it("finds legal observed crossings and respects Fog of War", () => {
    const state = aiRiverState();
    const hq1 = state.entities.find(
      (e) => e.owner === 1 && e.kind === "headquarters",
    )!;
    expect(findPontoonSite(observe(state, 1), 1, hq1)).toBeDefined();

    // Hide the river from player 1 -> AI must not see or plan a crossing there
    state.explored[1].fill(0);
    expect(findPontoonSite(observe(state, 1), 1, hq1)).toBeUndefined();
  });

  it("produces a Bridgelayer when justified and orders idle Bridgelayer to deploy", () => {
    const state = aiRiverState();
    const hq1 = state.entities.find(
      (e) => e.owner === 1 && e.kind === "headquarters",
    )!;
    for (let i = 0; i < 5; i++) {
      spawnEntity(state, "soldier", 1, tileCenter(21, 16 + i));
    }
    const prodCmds = planPontoons(
      observe(state, 1),
      1,
      hq1,
      undefined,
      500,
      [],
    );
    expect(prodCmds).toHaveLength(1);
    expect(prodCmds[0]).toMatchObject({
      type: "produce",
      kind: "pontoon-bridgelayer",
    });

    const builder = spawnEntity(
      state,
      "pontoon-bridgelayer",
      1,
      tileCenter(21, 18),
    );
    const buildCmds = planPontoons(
      observe(state, 1),
      1,
      hq1,
      undefined,
      PONTOON_COST,
      [],
    );
    expect(
      buildCmds.some(
        (c) => c.type === "build-pontoon" && c.entityIds.includes(builder.id),
      ),
    ).toBe(true);
  });
});
