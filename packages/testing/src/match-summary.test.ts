import { describe, expect, it } from "vitest";
import { createGame } from "@bac/simulation";
import type { GameState } from "@bac/shared";
import {
  formatMatchTime,
  matchSummary,
} from "../../../apps/web/src/ui/match-summary";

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

describe("match summary", () => {
  it("formats ticks with the HUD mm:ss convention", () => {
    expect(formatMatchTime(0)).toBe("00:00");
    expect(formatMatchTime(19)).toBe("00:00");
    expect(formatMatchTime(20)).toBe("00:01");
    expect(formatMatchTime(1199)).toBe("00:59");
    expect(formatMatchTime(1200)).toBe("01:00");
    expect(formatMatchTime(72000)).toBe("60:00");
  });

  it("two staged end states with different counters never share values", () => {
    // The reducer reads final counters; production and combat are tested separately.
    const first = createGame();
    first.tick = 260;
    first.outcome = "blue";
    const second = createGame();
    second.tick = 1500;
    second.outcome = "red";
    for (const owner of [0, 1] as const) {
      Object.assign(first.players[owner], {
        gathered: 10 + owner,
        produced: 1,
        lost: 1,
      });
      Object.assign(second.players[owner], {
        gathered: 200 + owner,
        produced: 4,
        lost: 3,
      });
    }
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
});
