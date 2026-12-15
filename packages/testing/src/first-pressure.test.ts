import { describe, expect, it } from "vitest";
import {
  DIFFICULTY_PROFILES,
  FIRST_PRESSURE,
  FIRST_PRESSURE_OFFSETS,
  firstPressureOffset,
  firstPressureTick,
  SkirmishOpponent,
} from "@bac/computer-ai";
import { DEFAULT_BATTLEFIELD } from "@bac/content";
import { TILE, type Difficulty, type GameState } from "@bac/shared";
import {
  createGame,
  headquarters,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";

const SEEDS = [1, 2, 3, 7, 11, 42, 77, 2026] as const;
// Literal draws for SEEDS with owner 1, and their owner-0 mirrors. The tests
// below compare against these numbers rather than recomputing the hash.
const OWNER_1_OFFSETS = [-80, 0, 0, -80, 0, 80, 0, -80] as const;
const OWNER_0_OFFSETS = [80, 0, 0, 80, 0, -80, 0, 80] as const;
const FIRST_TICKS = {
  normal: [920, 1000, 1000, 920, 1000, 1080, 1000, 920],
  hard: [1620, 1700, 1700, 1620, 1700, 1780, 1700, 1620],
} as const;

const fresh = (seed: number, difficulty: Difficulty): GameState =>
  createGame(seed, DEFAULT_BATTLEFIELD, "skirmish", difficulty);

const baseTick = (difficulty: Difficulty): number =>
  difficulty === "normal"
    ? FIRST_PRESSURE
    : DIFFICULTY_PROFILES.hard.firstAttackTick;

/**
 * Stages the real Hard opponent just before its literal first-wave window with
 * a full home army, then watches for its first group attack. No command is
 * submitted for player 0, and the short window avoids replaying a whole match.
 */
function firstHardGroupAttackTick(
  seed: number,
  firstTick: number,
): number | undefined {
  const state = fresh(seed, "hard");
  const home = headquarters(state, 1)!;
  state.tick = firstTick - 20;
  for (let i = 0; i < 8; i++)
    spawnEntity(state, "soldier", 1, {
      x: home.x + 4 * TILE,
      y: home.y + (i - 4) * TILE,
    });
  const ai = new SkirmishOpponent();
  for (; state.tick <= firstTick && state.outcome === "playing";) {
    const commands = ai.commands(state, 1);
    if (
      commands.some(
        (command) =>
          command.type === "attack-move" && command.entityIds.length >= 3,
      )
    )
      return state.tick;
    for (const command of commands) {
      expect(submitCommand(state, command).ok).toBe(true);
    }
    step(state);
  }
  return undefined;
}

describe("seeded first pressure (issue #344)", () => {
  it("chooses only fixed variants, with the other owner's mirrored offset", () => {
    // 0 and 0xffffffff cover the hash boundaries, and 31337 is an extra fixed
    // seed used elsewhere in this file.
    for (const seed of [...SEEDS, 31337, 0, 0xffffffff]) {
      const blue = firstPressureOffset(seed, 0);
      const red = firstPressureOffset(seed, 1);
      expect(FIRST_PRESSURE_OFFSETS).toContain(blue);
      expect(FIRST_PRESSURE_OFFSETS).toContain(red);
      // The pair is a reflection: no owner gets an independent extra draw.
      // Sum, rather than `-blue`, so the centre variant's +0 matches 0.
      expect(red + blue).toBe(0);
    }
    const variants = new Set(
      [...SEEDS, 31337].map((seed) => firstPressureOffset(seed, 0)),
    );
    expect([...variants].sort((a, b) => a - b)).toEqual([
      ...FIRST_PRESSURE_OFFSETS,
    ]);
  });

  it("sends Hard's real first group attack at the seed's literal tick", () => {
    // These are observed ticks from the real opponent on the default map, not
    // values recomputed with firstPressureTick. Reverting either call site to
    // its old fixed tick would make both seeds attack at 1700 and fail here.
    const cases = [
      { seed: 1, expectedTick: 1620 },
      { seed: 42, expectedTick: 1780 },
    ] as const;
    const actual = cases.map(({ seed, expectedTick }) => {
      const tick = firstHardGroupAttackTick(seed, expectedTick);
      expect(tick).toBe(expectedTick);
      return tick;
    });
    expect(actual[0]).not.toBe(actual[1]);
  });

  it("gives the mirrored tick when the owner role is swapped", () => {
    for (const seed of SEEDS) {
      for (const difficulty of ["normal", "hard"] as const) {
        const state = fresh(seed, difficulty);
        const base = baseTick(difficulty);
        const blue = firstPressureTick(state, 0, base);
        const red = firstPressureTick(state, 1, base);
        expect(blue + red).toBe(base * 2);
        expect(Math.max(blue, red) - base).toBe(
          Math.abs(firstPressureOffset(seed, 0)),
        );
      }
    }
  });

  it.each(
    SEEDS.flatMap((seed) =>
      ([0, 1] as const).map((owner) => ({ seed, owner })),
    ),
  )(
    "seed $seed, owner $owner: Hard's first attack precedes Normal's first base push",
    ({ seed, owner }) => {
      const state = fresh(seed, "hard");
      const hardFirst = firstPressureTick(
        state,
        owner,
        DIFFICULTY_PROFILES.hard.firstAttackTick,
      );
      // Normal's first base push is the regular 1800-tick wave. The seeded
      // variants stay inside the 100-tick gap, so this is strict for every
      // seed and owner (issue #344).
      expect(hardFirst).toBeLessThan(1800);
    },
  );

  it.each(["normal", "hard"] as const)(
    "%s: a small fixed seed set changes the first-pressure tick",
    (difficulty) => {
      const offsets = SEEDS.map((seed) => firstPressureOffset(seed, 1));
      expect(offsets).toEqual([...OWNER_1_OFFSETS]);
      expect(SEEDS.map((seed) => firstPressureOffset(seed, 0))).toEqual([
        ...OWNER_0_OFFSETS,
      ]);
      const ticks = SEEDS.map((seed) =>
        firstPressureTick(fresh(seed, difficulty), 1, baseTick(difficulty)),
      );
      expect(new Set(ticks).size).toBeGreaterThan(1);
      // Literal expected ticks catch a changed hash or a call site that stops
      // using the seeded tick; comparing with the formula would not.
      expect(ticks).toEqual([...FIRST_TICKS[difficulty]]);
    },
  );
});
