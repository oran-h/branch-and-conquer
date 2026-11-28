import { expect, test } from "vitest";
import { tileCenter } from "../../packages/content/src/index";
import { createGame, spawnEntity } from "../../packages/simulation/src/index";
import { describeOrder } from "../../apps/web/src/ui/labels";

test("an Engineer under a capture order says what it is waiting for (#142)", () => {
  const state = createGame();
  const engineer = spawnEntity(state, "engineer", 0, tileCenter(20, 20));
  engineer.order = { type: "capture", buildingId: 1 };
  expect(describeOrder(engineer, state)).toBe(
    "Capturing · takes the building once it is below half health",
  );
});
