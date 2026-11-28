import { expect, test } from "vitest";
import { openingCredits } from "@bac/content";
import { reportOpening } from "./opening-diagnostics";
import { createGame, observe } from "@bac/simulation";
import { advance } from "./index";

const scenario = {
  battlefield: "verdant-divide",
  seed: 2026,
  difficulty: "normal",
  opening: "economy",
  seconds: 120,
} as const;

test("reports the first milestones at their actual tick boundaries", () => {
  const report = reportOpening(scenario);
  expect(reportOpening(scenario)).toEqual(report);
  expect(report).toMatchObject({
    ...scenario,
    endTick: 2400,
    outcome: "playing",
  });

  for (const row of report.players) {
    const player = row.player;
    const milestones = [
      [
        row.firstDeliveryTick,
        (state: ReturnType<typeof createGame>) =>
          state.players[player].gathered > 0,
      ],
      [
        row.firstProductionTick,
        (state: ReturnType<typeof createGame>) =>
          state.players[player].produced > 0,
      ],
      [
        row.firstContactTick,
        (state: ReturnType<typeof createGame>) =>
          observe(state, player).entities.some(
            (entity) => entity.owner !== player,
          ),
      ],
    ] as const;
    for (const [tick, reached] of milestones) {
      expect(tick).not.toBeNull();
      const state = createGame(
        scenario.seed,
        scenario.battlefield,
        "skirmish",
        scenario.difficulty,
        scenario.opening,
      );
      advance(state, tick! - 1, [0, 1]);
      expect(reached(state)).toBe(false);
      advance(state, 1, [0, 1]);
      expect(reached(state)).toBe(true);
    }
  }
});

test("a zero-length run preserves opening credits and leaves unreached milestones null", () => {
  const report = reportOpening({
    ...scenario,
    opening: "armored-defense",
    seconds: 0,
  });
  expect(report.endTick).toBe(0);
  expect(report.players).toEqual(
    [0, 1].map((player) => ({
      player,
      startingCredits: openingCredits("armored-defense"),
      firstDeliveryTick: null,
      firstProductionTick: null,
      firstContactTick: null,
    })),
  );
});

test("rejects out-of-range or fractional inputs and the Naval battlefield", () => {
  for (const invalid of [
    { seed: -1 },
    { seed: 2 ** 32 },
    { seconds: 1.5 },
    { seconds: 601 },
    { battlefield: "tidal-reach" },
  ] as const) {
    expect(() => reportOpening({ ...scenario, ...invalid })).toThrow();
  }
});
