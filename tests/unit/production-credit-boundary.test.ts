import { describe, expect, it } from "vitest";
import { DEFINITIONS } from "../../packages/content/src/index";
import {
  createGame,
  headquarters,
  serialize,
  step,
  submitCommand,
} from "../../packages/simulation/src/index";

describe("production affordability feedback without a live browser clock", () => {
  it.each([0, 1] as const)(
    "keeps the exact credit boundary for owner %s",
    (owner) => {
      const state = createGame();
      expect(state.players[owner].credits).toBe(360);
      const cost = DEFINITIONS.soldier.cost;
      const command = {
        type: "produce",
        playerId: owner,
        tick: state.tick,
        headquartersId: headquarters(state, owner)!.id,
        kind: "soldier",
      } as const;
      state.players[owner].credits = cost - 1;
      const before = serialize(state);
      expect(submitCommand(state, command)).toEqual({
        ok: false,
        reason: "Not enough credits.",
      });
      expect(serialize(state)).toBe(before);
      state.players[owner].credits = cost;
      expect(submitCommand(state, command).ok).toBe(true);
      step(state);
      expect(state.players[owner].credits).toBe(0);
      expect(headquarters(state, owner)!.queue).toHaveLength(1);
    },
  );
});
