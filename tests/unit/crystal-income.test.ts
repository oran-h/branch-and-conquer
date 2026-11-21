import { TICKS_PER_SECOND } from "../../packages/shared/src/index";
import { expect, test } from "vitest";
import { CrystalIncome } from "../../apps/web/src/game/crystal-income";

test("counts deliveries on game-second boundaries in a fixed 60-second window", () => {
  const income = new CrystalIncome();
  income.sample(TICKS_PER_SECOND - 1, 25);
  expect(income.rate).toBe(0);
  for (let second = 1; second <= 61; second++) {
    income.sample(second * TICKS_PER_SECOND, second < 10 ? 25 : 60);
    if (second === 1) expect(income.rate).toBe(25);
    if (second === 60) expect(income.rate).toBe(60);
  }
  expect(income.rate).toBe(35);
  expect(income.falling).toBe(false);
});

test("warns for four game seconds after a drop of more than half and resets for a new match", () => {
  const income = new CrystalIncome();
  for (let second = 1; second <= 61; second++) {
    income.sample(second * TICKS_PER_SECOND, 100);
  }
  expect(income.rate).toBe(0);
  expect(income.falling).toBe(true);
  for (let second = 62; second < 65; second++) {
    income.sample(second * TICKS_PER_SECOND, 100);
    expect(income.falling).toBe(true);
  }
  income.sample(65 * TICKS_PER_SECOND, 100);
  expect(income.falling).toBe(false);
  income.reset();
  income.sample(TICKS_PER_SECOND, 15);
  expect(income.rate).toBe(15);
  expect(income.falling).toBe(false);
});
