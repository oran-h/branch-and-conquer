import { describe, expect, it } from "vitest";
import { DEFINITIONS } from "@bac/content";
import { WATCHTOWER_FROM_TICK, planWatchtower } from "@bac/computer-ai";
import {
  createGame,
  headquarters,
  observe,
  spawnEntity,
  submitCommand,
} from "@bac/simulation";
import type { GameState } from "@bac/shared";

// When the computer opponent builds its Observation Tower (#351).

const RED = 1;
const COST = DEFINITIONS["observation-tower"].cost;

/** Red with an explored map, a running economy and money to spare. */
function ready(): GameState {
  const state = createGame();
  state.tick = WATCHTOWER_FROM_TICK;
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
  planWatchtower(
    observe(state, RED),
    RED,
    headquarters(state, RED)!,
    headquarters(state, 0)!,
    overrides.harvesters ?? 2,
    overrides.fighters ?? 6,
    overrides.credits ?? state.players[RED].credits,
    overrides.building ?? false,
  );

describe("the opponent's Observation Tower (#351)", () => {
  it("builds one toward the player on a site its own rules accept", () => {
    const state = ready();
    const [command] = plan(state);
    expect(command).toMatchObject({
      type: "build",
      playerId: RED,
      buildingKind: "observation-tower",
    });
    // Toward the player: on the side of its headquarters facing blue.
    const red = headquarters(state, RED)!,
      blue = headquarters(state, 0)!;
    const site = command as { tileX: number; tileY: number };
    expect(
      Math.hypot(site.tileX * 1000 - blue.x, site.tileY * 1000 - blue.y),
    ).toBeLessThan(Math.hypot(red.x - blue.x, red.y - blue.y));
    expect(submitCommand(state, command!)).toEqual({ ok: true });
  });

  it("waits for the opening, its economy, its army, spare credits and a free builder", () => {
    const state = ready();
    expect(plan(state, { harvesters: 1 })).toEqual([]);
    expect(plan(state, { fighters: 5 })).toEqual([]);
    expect(plan(state, { credits: COST })).toEqual([]);
    expect(plan(state, { building: true })).toEqual([]);
    state.tick = WATCHTOWER_FROM_TICK - 100;
    expect(plan(state)).toEqual([]);
  });

  it("never builds a second one", () => {
    const state = ready();
    const hq = headquarters(state, RED)!;
    spawnEntity(state, "observation-tower", RED, { x: hq.x, y: hq.y + 4000 });
    expect(plan(state)).toEqual([]);
  });
});
