import { describe, expect, it } from "vitest";
import {
  createGame,
  hashState,
  headquarters,
  restore,
  serialize,
  step,
  submitCommand,
} from "@bac/simulation";
import type { GameState, PlayerId } from "@bac/shared";
import {
  formatMatchTime,
  matchSummary,
} from "../../../apps/web/src/ui/match-summary";
import { advance } from "./index";

const LABELS = [
  ["gathered", "Credits gathered"],
  ["produced", "Units produced"],
  ["lost", "Units and buildings lost"],
] as const;

/** Every row must report exactly the final counters of each player. */
function expectSummaryMatchesCounters(state: GameState): void {
  const summary = matchSummary(state);
  expect(summary.tick).toBe(state.tick);
  expect(summary.time).toBe(formatMatchTime(state.tick));
  expect(summary.rows.map((row) => [row.key, row.label])).toEqual(LABELS);
  for (const row of summary.rows) {
    expect(row.you, row.key).toBe(state.players[0][row.key]);
    expect(row.red, row.key).toBe(state.players[1][row.key]);
  }
}

/**
 * Staged end state: the given headquarters are set to zero health, so the
 * next simulation step removes them and decides the outcome, as their
 * destruction in combat would.
 */
function stageEnd(state: GameState, losers: PlayerId[]): void {
  for (const owner of losers) headquarters(state, owner)!.health = 0;
  step(state);
}

function produce(state: GameState, playerId: PlayerId, kind: "soldier") {
  const hq = headquarters(state, playerId)!;
  expect(
    submitCommand(state, {
      type: "produce",
      playerId,
      kind,
      headquartersId: hq.id,
      tick: state.tick,
    }).ok,
  ).toBe(true);
}

describe("match summary", () => {
  it("formats ticks with the HUD mm:ss convention", () => {
    expect(formatMatchTime(0)).toBe("00:00");
    expect(formatMatchTime(19)).toBe("00:00");
    expect(formatMatchTime(20)).toBe("00:01");
    expect(formatMatchTime(1199)).toBe("00:59");
    expect(formatMatchTime(1200)).toBe("01:00");
    expect(formatMatchTime(72000)).toBe("60:00");
  });

  it("staged victory: reports both players' final counters", () => {
    const state = createGame();
    advance(state, 300, [1]);
    stageEnd(state, [1]);
    expect(state.outcome).toBe("blue");
    expectSummaryMatchesCounters(state);
    expect(matchSummary(state).rows[2]!.red).toBeGreaterThanOrEqual(1);
  });

  it("staged defeat: reports both players' final counters", () => {
    const state = createGame();
    advance(state, 450, [1]);
    stageEnd(state, [0]);
    expect(state.outcome).toBe("red");
    expectSummaryMatchesCounters(state);
    expect(matchSummary(state).rows[2]!.you).toBeGreaterThanOrEqual(1);
  });

  it("staged draw: reports both players' final counters", () => {
    const state = createGame();
    advance(state, 600, [1]);
    stageEnd(state, [0, 1]);
    expect(state.outcome).toBe("draw");
    expectSummaryMatchesCounters(state);
    const lost = matchSummary(state).rows[2]!;
    expect(lost.you).toBeGreaterThanOrEqual(1);
    expect(lost.red).toBeGreaterThanOrEqual(1);
  });

  it("two staged end states with different counters never share values", () => {
    // Match A: short, nobody produces, Red loses its headquarters.
    const first = createGame();
    advance(first, 260);
    stageEnd(first, [1]);
    // Match B: longer, both sides produce, Blue loses its headquarters.
    const second = createGame();
    produce(second, 0, "soldier");
    produce(second, 1, "soldier");
    produce(second, 1, "soldier");
    advance(second, 1500);
    stageEnd(second, [0]);

    // Guard the fixture first, so the comparison cannot pass by coincidence.
    expect(first.tick).not.toBe(second.tick);
    expect(formatMatchTime(first.tick)).not.toBe(formatMatchTime(second.tick));
    for (const key of ["gathered", "produced", "lost"] as const)
      for (const owner of [0, 1] as const)
        expect(first.players[owner][key], `${key} ${owner}`).not.toBe(
          second.players[owner][key],
        );

    expectSummaryMatchesCounters(first);
    expectSummaryMatchesCounters(second);
    const a = matchSummary(first),
      b = matchSummary(second);
    expect(a.time).not.toBe(b.time);
    for (const [index, row] of a.rows.entries()) {
      expect(row.you, row.key).not.toBe(b.rows[index]!.you);
      expect(row.red, row.key).not.toBe(b.rows[index]!.red);
    }
  });

  it("reads state without mutating it and survives snapshot continuation", () => {
    const state = createGame();
    produce(state, 0, "soldier");
    advance(state, 700, [1]);
    stageEnd(state, [1]);
    const before = hashState(state);
    const summary = matchSummary(state);
    expect(hashState(state)).toBe(before);
    const restored = restore(serialize(state));
    expect(hashState(restored)).toBe(before);
    expect(matchSummary(restored)).toEqual(summary);
  });
});
