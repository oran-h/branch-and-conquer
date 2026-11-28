import { expect, test } from "vitest";
import { createGame } from "../../packages/simulation/src/index";
import { describeOrder } from "../../apps/web/src/ui/labels";
import { pinLabel } from "../../apps/web/src/rendering/pins";

test("a pinned unit says so with whole seconds left, then returns to its order (#423)", () => {
  const state = createGame();
  const soldier = state.entities.find(
    (e) => e.owner === 0 && e.kind === "soldier",
  )!;
  const ordinary = describeOrder(soldier, state);
  soldier.pinnedUntil = state.tick + 41;
  expect(describeOrder(soldier, state)).toBe(
    "Pinned by an Attack Dog · 3s · cannot move, still fires",
  );
  soldier.pinnedUntil = state.tick;
  expect(describeOrder(soldier, state)).toBe(ordinary);
  expect([60, 41, 20, 1].map(pinLabel)).toEqual([
    "PINNED 3s",
    "PINNED 3s",
    "PINNED 1s",
    "PINNED 1s",
  ]);
});
