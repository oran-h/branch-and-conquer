import { describe, expect, it } from "vitest";
import { DEFINITIONS } from "@bac/content";
import { EXTRACTOR_FROM_TICK, planExtractor } from "@bac/computer-ai";
import {
  createGame,
  headquarters,
  observe,
  spawnEntity,
  submitCommand,
} from "@bac/simulation";
import type { GameState } from "@bac/shared";

// When the computer opponent builds its Crystal Extractor (#350).

const RED = 1;
const COST = DEFINITIONS["crystal-extractor"].cost;

/** Red with an explored map, a running economy and money to spare. */
function ready(): GameState {
  const state = createGame();
  state.tick = EXTRACTOR_FROM_TICK;
  state.explored[RED]!.fill(1);
  state.players[RED].credits = COST + 1000;
  return state;
}

const plan = (
  state: GameState,
  overrides: Partial<{
    harvesters: number;
    fighters: number;
    credits: number;
    building: boolean;
  }> = {},
) =>
  planExtractor(
    observe(state, RED),
    RED,
    headquarters(state, RED)!,
    overrides.harvesters ?? 2,
    overrides.fighters ?? 6,
    overrides.credits ?? state.players[RED].credits,
    overrides.building ?? false,
  );

describe("the opponent's Crystal Extractor (#350)", () => {
  it("builds one on a legal site its own rules accept", () => {
    const state = ready();
    const [command] = plan(state);
    expect(command).toMatchObject({
      type: "build",
      playerId: RED,
      buildingKind: "crystal-extractor",
    });
    expect(submitCommand(state, command!)).toEqual({ ok: true });
  });

  it("waits for the opening, its economy, its army, spare credits and a free builder", () => {
    const state = ready();
    expect(plan(state, { harvesters: 1 })).toEqual([]);
    expect(plan(state, { fighters: 5 })).toEqual([]);
    expect(plan(state, { credits: COST })).toEqual([]);
    expect(plan(state, { building: true })).toEqual([]);
    state.tick = EXTRACTOR_FROM_TICK - 1;
    expect(plan(state)).toEqual([]);
  });

  it("never builds a second one", () => {
    const state = ready();
    const hq = headquarters(state, RED)!;
    spawnEntity(state, "crystal-extractor", RED, { x: hq.x, y: hq.y + 4000 });
    expect(plan(state)).toEqual([]);
  });
});
