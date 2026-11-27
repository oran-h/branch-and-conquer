import { describe, expect, it } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import type { Difficulty, GameState, PlayerId } from "@bac/shared";
import {
  createGame,
  hashState,
  headquarters,
  observe,
  restore,
  serialize,
  step,
  submitCommand,
  validateCommand,
} from "@bac/simulation";
import { OWNERS, other, smoke } from "./smoke-screen-helpers";

// The Smoke Screen in whole matches (#630): public, revealing nothing,
// deterministic, and safe for the computer opponent.

/** A match a little in, with the enemy's half explored, and a cloud there. */
function clouded(owner: PlayerId, difficulty: Difficulty = "normal") {
  const state = createGame(2026, "verdant-divide", "skirmish", difficulty);
  for (let i = 0; i < 300; i++) step(state);
  state.explored[owner].fill(1);
  state.players[owner].credits += 1000;
  const enemy = headquarters(state, other(owner))!;
  const tileX = Math.floor(enemy.x / 1000) + (owner === 0 ? -6 : 6);
  const tileY = Math.floor(enemy.y / 1000);
  expect(smoke(state, owner, tileX, tileY)).toEqual({ ok: true });
  step(state);
  return state;
}

const ids = (state: GameState, player: PlayerId) =>
  observe(state, player)
    .entities.map((e) => e.id)
    .sort((a, b) => a - b);

describe("the Smoke Screen in a match (#630)", () => {
  it.each(OWNERS)(
    "is public and changes nothing either side sees (owner %i)",
    (owner) => {
      const state = clouded(owner);
      for (const player of OWNERS) {
        expect(observe(state, player).smokeScreens).toEqual(state.smokeScreens);
        const seen = ids(state, player);
        const clear = { ...state, smokeScreens: [] };
        expect(seen).toEqual(ids(clear, player));
      }
    },
  );

  it.each(OWNERS)(
    "continues identically from a snapshot taken while a cloud is up (owner %i)",
    (owner) => {
      const state = clouded(owner);
      for (let i = 0; i < 40; i++) step(state);
      const resumed = restore(serialize(state));
      for (let i = 0; i < 200; i++) {
        step(state);
        step(resumed);
      }
      expect(hashState(resumed)).toBe(hashState(state));
    },
  );

  it.each(OWNERS)(
    "both opponents keep issuing only accepted commands around a cloud (layer %i)",
    (owner) => {
      for (const difficulty of ["normal", "hard"] as Difficulty[])
        for (const player of OWNERS) {
          const state = clouded(owner, difficulty);
          const opponent = new SkirmishOpponent();
          for (let i = 0; i < 300 && state.outcome === "playing"; i++) {
            for (const command of opponent.commands(state, player)) {
              expect(validateCommand(state, command), command.type).toEqual({
                ok: true,
              });
              expect(command.type).not.toBe("smoke-screen");
              submitCommand(state, command);
            }
            step(state);
          }
        }
    },
  );
});
