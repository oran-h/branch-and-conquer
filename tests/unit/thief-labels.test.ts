import { expect, test } from "vitest";
import {
  THIEF_STEAL_CAP,
  THIEF_STEAL_PERCENT,
  tileCenter,
} from "../../packages/content/src/index";
import { createGame, spawnEntity } from "../../packages/simulation/src/index";
import { describeOrder } from "../../apps/web/src/ui/labels";

test("a Thief under an infiltrate order says what it will take (#830)", () => {
  const state = createGame();
  const thief = spawnEntity(state, "thief", 0, tileCenter(20, 20));
  thief.order = { type: "infiltrate", refineryId: 1 };
  expect(describeOrder(thief, state)).toBe(
    `Slipping into the enemy Refinery · steals ${THIEF_STEAL_PERCENT}% of their credits, up to ${THIEF_STEAL_CAP} · waits if they have none`,
  );
  expect(describeOrder(thief, state)).toContain("40%");
  expect(describeOrder(thief, state)).toContain("up to 400");
});
