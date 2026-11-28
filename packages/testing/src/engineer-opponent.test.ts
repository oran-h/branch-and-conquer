import { describe, expect, it } from "vitest";
import { DEFINITIONS } from "@bac/content";
import { SkirmishOpponent } from "@bac/computer-ai";
import type { Difficulty, GameState, PlayerId } from "@bac/shared";
import { step, submitCommand, validateCommand } from "@bac/simulation";
import { OWNERS, capture, field, other } from "./engineer-helpers";

// The computer opponent around Engineers and the buildings they take
// (#142): it never trains or orders one yet, but it must keep working when
// it loses a building to one, or meets one, and take a gained one as its
// own.

/** The opponent playing `player` for `ticks`; every command is accepted. */
function play(state: GameState, player: PlayerId, ticks: number) {
  const opponent = new SkirmishOpponent();
  for (let i = 0; i < ticks && state.outcome === "playing"; i++) {
    for (const command of opponent.commands(state, player)) {
      expect(validateCommand(state, command), command.type).toEqual({
        ok: true,
      });
      expect(submitCommand(state, command).ok).toBe(true);
      expect(command.type).not.toBe("capture");
    }
    step(state);
  }
}

describe("the opponent and the Engineer's captures (#142)", () => {
  it.each(OWNERS)(
    "both opponents issue only accepted commands after a Turret is taken (capturer %i)",
    (owner) => {
      for (const difficulty of ["normal", "hard"] as Difficulty[])
        for (const player of OWNERS) {
          const { state, turret, engineers } = field(owner);
          state.difficulty = difficulty;
          turret.health = Math.floor(turret.maxHealth / 2) - 1;
          capture(state, owner, engineers, turret);
          for (let i = 0; i < 200 && turret.owner !== owner; i++) step(state);
          expect(turret.owner).toBe(owner);
          play(state, player, 300);
        }
    },
  );

  it.each(OWNERS)(
    "keeps working with an enemy Engineer walking at its building (opponent %i)",
    (player) => {
      const { state, turret, engineers } = field(other(player));
      capture(state, other(player), engineers, turret);
      expect(() => play(state, player, 300)).not.toThrow();
      expect(DEFINITIONS.engineer.behavior).toBe("capture");
    },
  );
});
