import { describe, expect, test } from "vitest";
import {
  SURVIVAL_WAVES,
  survivalUnitsThrough,
} from "../../packages/content/src/index";
import {
  createGame,
  headquarters,
  step,
  submitCommand,
} from "../../packages/simulation/src/index";
import { SurvivalOpponent } from "../../packages/computer-ai/src/index";
import {
  survivalLabel,
  survivalProgress,
  survivalResult,
} from "../../apps/web/src/ui/survival";

describe("survival interface", () => {
  test("is absent in a skirmish", () => {
    const state = createGame();
    expect(survivalProgress(state)).toBeNull();
    expect(survivalResult(state)).toBeNull();
  });

  test("counts down to the next wave and then shows the final wave", () => {
    const state = createGame(2026, undefined, "survival");
    expect(survivalLabel(survivalProgress(state)!)).toBe("Wave 1/3 in 1:00");
    for (let i = 0; i < 20 * 18; i++) step(state);
    expect(survivalLabel(survivalProgress(state)!)).toBe("Wave 1/3 in 0:42");
    while (state.tick <= SURVIVAL_WAVES[0]!.tick) step(state);
    expect(survivalLabel(survivalProgress(state)!)).toBe("Wave 2/3 in 1:00");
    while (state.tick <= SURVIVAL_WAVES[2]!.tick) step(state);
    expect(survivalLabel(survivalProgress(state)!)).toBe("Wave 3/3 · final");
  });

  test("counts a wave as cleared only when all of its own units are destroyed", () => {
    const state = createGame(2026, undefined, "survival");
    // Keep wave-1 attackers alive until wave 2 arrives; this tests HUD wave counting, not combat.
    state.entities = state.entities.filter(
      (e) => e.owner !== 0 || e.kind === "headquarters",
    );
    const opponent = new SurvivalOpponent();
    // Run into wave 2 with the player kept alive, until some wave-2 units exist.
    while (
      state.survival!.units.length < survivalUnitsThrough(1) + 2 &&
      state.tick < 20_000
    ) {
      for (const c of opponent.commands(state, 1)) submitCommand(state, c);
      step(state);
      headquarters(state, 0)!.health = headquarters(state, 0)!.maxHealth;
    }
    const units = state.survival!.units;
    const firstWave = units.slice(0, survivalUnitsThrough(1));
    const later = units.slice(survivalUnitsThrough(1));
    const kill = (ids: number[]) => {
      for (const e of state.entities) if (ids.includes(e.id)) e.health = 0;
      step(state);
    };
    // The reviewer's case: wave-2 units die while wave-1 units are alive.
    for (const e of state.entities)
      if (firstWave.includes(e.id)) e.health = e.maxHealth;
    kill(later);
    expect(survivalProgress(state)!.cleared).toBe(0);
    kill(firstWave);
    expect(survivalProgress(state)!.cleared).toBe(1);
    state.outcome = "red";
    expect(survivalResult(state)).toBe(
      "Waves survived: 1/3. Your headquarters was destroyed.",
    );
    state.outcome = "blue";
    expect(survivalResult(state)).toBe(
      "You survived all 3 waves. The field is yours.",
    );
  });
});
