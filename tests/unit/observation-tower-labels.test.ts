import { expect, test } from "vitest";
import { createGame, spawnEntity } from "../../packages/simulation/src/index";
import { describeOrder } from "../../apps/web/src/ui/labels";

test("an Observation Tower says how far it reveals once built (#351)", () => {
  const state = createGame();
  const tower = spawnEntity(state, "observation-tower", 0, {
    x: 15500,
    y: 30500,
  });
  expect(describeOrder(tower, state)).toBe(
    "Watching · reveals 14 tiles around it",
  );
  tower.construction = 100;
  expect(describeOrder(tower, state)).toMatch(/^Under construction · /);
});
