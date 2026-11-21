import { describe, expect, it } from "vitest";
import {
  createGame,
  headquarters,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import {
  DEFINITIONS,
  POPULATION_LIMIT,
  QUEUE_LIMIT,
  tileCenter,
} from "@bac/content";
import { advance } from "./index";

describe("production limits and blocked exits", () => {
  it("reserves same-tick requests against the queue limit without charging rejected commands", () => {
    const state = createGame();
    state.players[0].credits = 10000;
    const command = {
      type: "produce",
      playerId: 0,
      tick: 0,
      headquartersId: 1,
      kind: "soldier",
    };
    for (let i = 0; i < QUEUE_LIMIT; i++)
      expect(submitCommand(state, command).ok).toBe(true);
    expect(submitCommand(state, command)).toEqual({
      ok: false,
      reason: "Production queue is full.",
    });
    step(state);
    expect(headquarters(state, 0)!.queue).toHaveLength(QUEUE_LIMIT);
    expect(state.players[0].credits).toBe(
      10000 - QUEUE_LIMIT * DEFINITIONS.soldier.cost,
    );
  });

  it("includes pending and queued units in the population limit", () => {
    const state = createGame();
    state.players[0].credits = 10000;
    for (let i = 4; i < POPULATION_LIMIT - 1; i++)
      spawnEntity(state, "soldier", 0, tileCenter(10, 3));
    const command = {
      type: "produce",
      playerId: 0,
      tick: 0,
      headquartersId: 1,
      kind: "soldier",
    };
    expect(submitCommand(state, command).ok).toBe(true);
    expect(submitCommand(state, command)).toEqual({
      ok: false,
      reason: "Unit capacity reached.",
    });
    step(state);
    expect(submitCommand(state, { ...command, tick: state.tick }).ok).toBe(
      false,
    );
    expect(state.players[0].credits).toBe(10000 - DEFINITIONS.soldier.cost);
  });

  it("keeps a paid unit ready until an exit opens, then produces it exactly once", () => {
    const state = createGame();
    state.entities = state.entities.filter(
      (entity) => entity.kind === "headquarters",
    );
    // Only the front strip is passable; its Harvester blockers can leave.
    state.map.terrain.fill(1);
    for (let ring = 2; ring <= 4; ring++) {
      for (let dy = -ring; dy <= ring; dy++) {
        state.map.terrain[(37 + dy) * state.map.width + 8 + ring] = 0;
        const blocker = spawnEntity(
          state,
          "harvester",
          0,
          tileCenter(8 + ring, 37 + dy),
        );
        blocker.order = { type: "idle" };
      }
    }
    expect(
      submitCommand(state, {
        type: "produce",
        playerId: 0,
        tick: 0,
        headquartersId: 1,
        kind: "soldier",
      }).ok,
    ).toBe(true);
    advance(state, 120);
    expect(headquarters(state, 0)!.queue[0]!.remaining).toBe(0);
    expect(state.players[0].produced).toBe(0);
    expect(state.players[0].credits).toBe(360 - DEFINITIONS.soldier.cost);
    state.entities.find((entity) => entity.kind === "harvester")!.health = 0;
    advance(state, 10);
    expect(state.players[0].produced).toBe(1);
    expect(headquarters(state, 0)!.queue).toHaveLength(0);
    expect(state.players[0].credits).toBe(360 - DEFINITIONS.soldier.cost);
  });
});
