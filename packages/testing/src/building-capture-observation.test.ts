import { describe, expect, it } from "vitest";
import { DEFINITIONS } from "@bac/content";
import type { GameState } from "@bac/shared";
import { hashState, observe, step } from "@bac/simulation";
import {
  battlefield,
  buildingOn,
  farTile,
  stageFlip,
} from "./building-capture-helpers";

/**
 * Building capture reveals nothing hidden (#365 phase 2). The capturer always
 * sees what it takes (presence never reaches beyond sight); the loser sees
 * the transfer only on ground it has explored; neither side's observation
 * carries the other's refund.
 */

/** A blue building captured by red in one step; vision runs in that step. */
function capture(kind: "turret" | "port", queued = false) {
  const state = battlefield();
  const tile = farTile(state);
  const building = buildingOn(state, kind, 0, tile);
  if (queued)
    building.queue = [
      {
        id: 1,
        kind: "gunboat",
        price: DEFINITIONS.gunboat.cost,
        total: DEFINITIONS.gunboat.buildTicks,
        remaining: 100,
      },
    ];
  stageFlip(state, tile, 1);
  step(state);
  expect(building.owner).toBe(1);
  return { state, tile, building };
}

const ids = (state: GameState) => state.entities.map((e) => e.id);

describe("observation of a captured building", () => {
  it("the capturer sees the building it took", () => {
    const { state, building } = capture("turret");
    const seen = observe(state, 1).entities.find((e) => e.id === building.id);
    expect(seen?.owner).toBe(1);
  });

  it("the loser sees the transfer on ground it has explored", () => {
    const { state, tile, building } = capture("turret");
    state.explored[0][tile.y * state.map.width + tile.x] = 1;
    const seen = observe(state, 0).entities.find((e) => e.id === building.id);
    expect(seen?.owner).toBe(1);
  });

  it("the loser sees nothing of it on ground it has not explored", () => {
    const { state, tile, building } = capture("turret");
    state.explored[0][tile.y * state.map.width + tile.x] = 0;
    expect(ids(observe(state, 0))).not.toContain(building.id);
  });

  it("the capturer's observation does not carry the previous owner's refund", () => {
    const withRefund = capture("port", true).state;
    const without = capture("port", false).state;
    expect(withRefund.players[0].credits).toBeGreaterThan(
      without.players[0].credits,
    );
    expect(observe(withRefund, 1).players[0]).toEqual(
      observe(without, 1).players[0],
    );
    expect(hashState(observe(withRefund, 1))).toBe(
      hashState(observe(without, 1)),
    );
  });

  it("the previous owner's observation does not carry the capturer's credits or events", () => {
    const { state } = capture("turret");
    const seen = observe(state, 0);
    expect(seen.players[1].credits).toBe(0);
    expect(seen.explored[1]).toEqual([]);
  });

  it("unexplored ground stays unowned in both observations after a capture", () => {
    const { state } = capture("turret");
    for (const player of [0, 1] as const) {
      const seen = observe(state, player);
      const hidden = state.explored[player].findIndex((e) => e === 0);
      expect(hidden).toBeGreaterThanOrEqual(0);
      expect(seen.territory!.owner[hidden]).toBe(-1);
      expect(seen.territory!.progress[hidden]).toBe(0);
    }
  });
});
