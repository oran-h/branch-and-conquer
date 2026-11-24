import { describe, expect, it } from "vitest";
import {
  DIFFICULTY_PROFILES,
  chooseNextUnit,
  planHeadquartersProduction,
} from "@bac/computer-ai";
import { DEFAULT_BATTLEFIELD, DEFINITIONS, isHarvester } from "@bac/content";
import {
  createGame,
  headquarters,
  productionPrice,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import type { GameState, PlayerId } from "@bac/shared";
import { exploreAll } from "./explore";

// Issue #278 x Hard opponent: Hard opens with 3 Harvesters, so its third
// Harvester costs 220 + 100 = 320 credits. The HQ planner must price it with
// `productionPrice`, never the flat definition cost, or it emits a produce
// command the simulation rejects and books the wrong credits.
const THIRD_HARVESTER = 320;
const OWNERS = [0, 1] as const;
const HARD = DIFFICULTY_PROFILES.hard;

/**
 * A Hard battlefield where `owner` has exactly two idle Harvesters beside an
 * empty-queued headquarters and `credits` credits.
 */
function hardField(owner: PlayerId, credits: number) {
  const state: GameState = exploreAll(
    createGame(2026, DEFAULT_BATTLEFIELD, "skirmish", "hard"),
  );
  state.entities = state.entities.filter(
    (e) => !(e.owner === owner && isHarvester(e.kind)),
  );
  const hq = headquarters(state, owner)!;
  hq.queue = [];
  const side = owner === 0 ? 1 : -1;
  const harvesters = [0, 1].map((i) => {
    const worker = spawnEntity(state, "harvester", owner, {
      x: hq.x + side * 2500,
      y: hq.y - side * (1500 - i * 700),
    });
    worker.order = { type: "idle" };
    return worker;
  });
  state.players[owner].credits = credits;
  return { state, hq, harvesters };
}

function plan(owner: PlayerId, credits: number) {
  const { state, hq, harvesters } = hardField(owner, credits);
  const result = planHeadquartersProduction(
    state,
    owner,
    hq,
    harvesters,
    [],
    [],
    state.players[owner].credits,
    HARD,
  );
  return { state, hq, harvesters, result };
}

describe("Hard opponent prices its third Harvester with the escalating rule", () => {
  for (const owner of OWNERS) {
    it(`owner ${owner}: setup wants a Harvester priced at 320, not the flat cost`, () => {
      const { state, hq, harvesters } = hardField(owner, THIRD_HARVESTER);
      expect(HARD.openingHarvesters).toBe(3);
      expect(chooseNextUnit(hq, harvesters, [], [], HARD)).toBe("harvester");
      expect(productionPrice(state, owner, "harvester")).toBe(THIRD_HARVESTER);
      expect(DEFINITIONS.harvester.cost).toBeLessThan(THIRD_HARVESTER);
    });

    it(`owner ${owner}: at 319 credits the planner orders no Harvester and keeps savings`, () => {
      const { state, result } = plan(owner, THIRD_HARVESTER - 1);
      const produces = result.commands.filter((c) => c.type === "produce");
      expect(produces).toEqual([]);
      // Saving for the 320-credit Harvester: nothing is free for optional spending.
      expect(result.creditsLeft).toBe(0);
      for (const command of result.commands) {
        expect(submitCommand(state, command).ok).toBe(true);
      }
    });

    it(`owner ${owner}: at 320 credits the planner orders the Harvester, books 320, and it is accepted`, () => {
      const { state, hq, result } = plan(owner, THIRD_HARVESTER);
      const produces = result.commands.filter((c) => c.type === "produce");
      expect(produces).toEqual([
        expect.objectContaining({
          type: "produce",
          playerId: owner,
          headquartersId: hq.id,
          kind: "harvester",
        }),
      ]);
      expect(result.creditsLeft).toBe(0);
      for (const command of result.commands) {
        expect(submitCommand(state, command).ok).toBe(true);
      }
      step(state);
      expect(hq.queue.map((item) => [item.kind, item.price])).toEqual([
        ["harvester", THIRD_HARVESTER],
      ]);
      expect(state.players[owner].credits).toBe(0);
    });

    it(`owner ${owner}: every produce the planner emits across the 200-400 credit band is accepted`, () => {
      for (let credits = 200; credits <= 400; credits += 1) {
        const { state, result } = plan(owner, credits);
        for (const command of result.commands) {
          const res = submitCommand(state, command);
          expect(
            res.ok,
            `credits ${credits}: ${command.type} ${JSON.stringify(res)}`,
          ).toBe(true);
        }
        const ordered = result.commands.some((c) => c.type === "produce");
        expect(ordered, `credits ${credits}`).toBe(credits >= THIRD_HARVESTER);
        expect(result.creditsLeft, `credits ${credits}`).toBe(
          credits >= THIRD_HARVESTER ? credits - THIRD_HARVESTER : 0,
        );
      }
    });
  }
});
