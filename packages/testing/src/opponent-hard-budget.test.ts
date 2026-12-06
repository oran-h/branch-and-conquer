import { describe, expect, it } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import { IRON_CURTAIN_COST, tileCenter } from "@bac/content";
import type { GameCommand, GameState, PlayerId } from "@bac/shared";
import {
  commandCost,
  revealVision,
  step,
  submitCommand,
} from "@bac/simulation";
import { OWNERS, emptyCurtainGame, other, place } from "./iron-curtain-helpers";

// #914: every spending planner in one Hard decision sees the credits left
// after the commands already planned in that decision, so the opponent never
// issues an order its own earlier orders have made unaffordable.

/**
 * A Hard opponent (`owner`) whose five Sentinels were just shot by a visible
 * enemy, so it casts its Iron Curtain, with `credits` to spend.
 */
function curtainFight(owner: PlayerId, credits: number): GameState {
  const state = emptyCurtainGame();
  state.difficulty = "hard";
  state.tick = 400;
  const enemy = place(state, "soldier", other(owner), tileCenter(34, 20));
  for (let i = 0; i < 5; i++) {
    const unit = place(
      state,
      "soldier",
      owner,
      tileCenter(30 + (i % 2), 19 + (i >> 1)),
    );
    unit.lastAttackerId = enemy.id;
    unit.lastAttackedTick = state.tick;
  }
  revealVision(state);
  state.players[owner].credits = credits;
  return state;
}

/** One decision, submitted in order; returns each command with its result. */
function decideAndSubmit(state: GameState, owner: PlayerId) {
  const commands = new SkirmishOpponent().commands(state, owner);
  return commands.map((command: GameCommand) => ({
    command,
    result: submitCommand(state, command),
  }));
}

describe("the Hard opponent's budget within one decision (#914)", () => {
  it.each(OWNERS)(
    "buys after its Iron Curtain only what is left, at the affordability boundary (owner %i)",
    (owner) => {
      // What it buys next to the curtain with money to spare: a Harvester.
      const rich = curtainFight(owner, 5000);
      const produce = new SkirmishOpponent()
        .commands(rich, owner)
        .find((c) => c.type === "produce");
      expect(produce).toBeDefined();
      const price = commandCost(rich, produce!, owner);
      const boundary = IRON_CURTAIN_COST + price;

      for (const credits of [boundary - 1, boundary, boundary + 1]) {
        const state = curtainFight(owner, credits);
        const submitted = decideAndSubmit(state, owner);
        const where = `owner ${owner}, ${credits} credits`;
        for (const { command, result } of submitted)
          expect(result, `${where}: ${command.type}`).toEqual({ ok: true });
        const types = submitted.map(({ command }) => command.type);
        // The curtain is still cast, and the unit only when both fit.
        expect(types, where).toContain("iron-curtain");
        expect(types.includes("produce"), where).toBe(credits >= boundary);
        step(state);
        expect(state.players[owner].credits, where).toBeGreaterThanOrEqual(0);
      }
    },
  );

  it.each(OWNERS)(
    "issues only accepted commands at any balance during the fight (owner %i)",
    (owner) => {
      for (let credits = 0; credits <= 2000; credits += 20) {
        const state = curtainFight(owner, credits);
        for (const { command, result } of decideAndSubmit(state, owner))
          expect(
            result,
            `owner ${owner}, ${credits} credits: ${command.type}`,
          ).toEqual({ ok: true });
      }
    },
  );
});
