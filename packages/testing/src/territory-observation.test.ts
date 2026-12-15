import { describe, expect, it } from "vitest";
import type { GameState, PlayerId } from "@bac/shared";
import { createGame, hashState, observe } from "@bac/simulation";

/**
 * Observed territory (#365) follows the same rule as observed entities: the
 * real border on ground the observer has explored, nothing elsewhere. Enemy
 * units on explored ground are always visible, so this reveals nothing new.
 */

/** The first tile explored by `seer` and not by the other player, or neither. */
function tileWhere(
  state: GameState,
  test: (blue: number, red: number) => boolean,
): number {
  const i = state.explored[0].findIndex((blue, j) =>
    test(blue, state.explored[1][j]!),
  );
  expect(i).toBeGreaterThanOrEqual(0);
  return i;
}

function stage(state: GameState, i: number, owner: PlayerId, progress: number) {
  state.territory!.owner[i] = owner;
  state.territory!.progress[i] = progress;
}

describe("observed territory", () => {
  it("an observer sees the real border only on explored ground", () => {
    const state = createGame();
    const hidden = tileWhere(state, (blue, red) => !blue && !red);
    const seen = tileWhere(state, (blue, red) => blue === 1 && !red);
    stage(state, hidden, 1, -300);
    stage(state, seen, 1, -300);
    const observed = observe(state, 0).territory!;
    expect([observed.owner[hidden], observed.progress[hidden]]).toEqual([
      -1, 0,
    ]);
    expect([observed.owner[seen], observed.progress[seen]]).toEqual([1, -300]);
  });

  it("each player's observation uses its own exploration", () => {
    const state = createGame();
    const redOnly = tileWhere(state, (blue, red) => !blue && red === 1);
    stage(state, redOnly, 1, 0);
    expect(observe(state, 1).territory!.owner[redOnly]).toBe(1);
    expect(observe(state, 0).territory!.owner[redOnly]).toBe(-1);
  });

  it("the revealed state after the match keeps the full territory", () => {
    const state = createGame();
    const hidden = tileWhere(state, (blue, red) => !blue && !red);
    stage(state, hidden, 1, -300);
    state.outcome = "blue";
    expect(observe(state, 0).territory).toEqual(state.territory);
  });

  it("observing does not change the simulation", () => {
    const state = createGame();
    const hidden = tileWhere(state, (blue, red) => !blue && !red);
    stage(state, hidden, 1, -300);
    const before = hashState(state);
    observe(state, 0);
    observe(state, 1);
    expect(hashState(state)).toBe(before);
  });
});
