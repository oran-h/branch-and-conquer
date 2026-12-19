import { describe, expect, it } from "vitest";
import { createGame, headquarters, step, submitCommand } from "@bac/simulation";
import {
  EXTRACTOR_FROM_TICK,
  REPAIR_DEPOT_FROM_TICK,
  SkirmishOpponent,
  WATCHTOWER_FROM_TICK,
  planExtractor,
  planRepairDepot,
  planWatchtower,
} from "@bac/computer-ai";
import type { PlayerId } from "@bac/shared";

describe("AI build planners respect building cooldown", () => {
  for (const playerId of [0, 1] as const satisfies readonly PlayerId[]) {
    it(`omits build commands while player ${playerId} is on build cooldown`, () => {
      const state = createGame(7, "verdant-divide", "skirmish", "normal");
      state.tick = Math.max(
        EXTRACTOR_FROM_TICK,
        WATCHTOWER_FROM_TICK,
        REPAIR_DEPOT_FROM_TICK,
      );
      state.players[playerId].credits = 5000;
      state.players[playerId].nextBuildTick = state.tick + 100;
      const hq = headquarters(state, playerId)!;
      const enemyHq = headquarters(state, playerId === 0 ? 1 : 0)!;

      expect(planExtractor(state, playerId, hq, 3, 8, 5000, false)).toEqual([]);
      expect(
        planWatchtower(state, playerId, hq, enemyHq, 3, 8, 5000, false),
      ).toEqual([]);
      expect(
        planRepairDepot(state, playerId, hq, enemyHq, 5000, false),
      ).toEqual([]);
    });
  }

  it("submits zero cooldown-rejected build commands across an AI vs AI match", () => {
    const state = createGame(7, "verdant-divide", "skirmish", "normal");
    const ai0 = new SkirmishOpponent();
    const ai1 = new SkirmishOpponent();
    let cooldownRejections = 0;
    for (let t = 0; t < 4000 && state.outcome === "playing"; t++) {
      for (const cmd of [
        ...ai0.commands(state, 0),
        ...ai1.commands(state, 1),
      ]) {
        const res = submitCommand(state, cmd);
        if (!res.ok && cmd.type === "build" && /wait/i.test(res.reason)) {
          cooldownRejections++;
        }
      }
      step(state);
    }
    expect(cooldownRejections).toBe(0);
  });
});
