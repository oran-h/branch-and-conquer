import { expect, test } from "vitest";
import { REPAIR_TICKS } from "../../packages/content/src/index";
import { TICKS_PER_SECOND } from "../../packages/shared/src/index";
import { createGame, spawnEntity } from "../../packages/simulation/src/index";
import { resolveRepairs } from "../../packages/simulation/src/buildings/repair";
import { describeOrder } from "../../apps/web/src/ui/labels";

test("shows remaining repair time through damage and returns to the normal status on completion", () => {
  const state = createGame();
  const turret = spawnEntity(state, "turret", 0, {
    x: 15500,
    y: 30500,
  });
  const normalStatus = "Guarding · fires at enemies in range";

  expect(describeOrder(turret, state)).toBe(normalStatus);
  turret.health = turret.maxHealth - 100;
  turret.repair = { remaining: REPAIR_TICKS, amount: 100 };
  expect(describeOrder(turret, state)).toBe("Repairing · 10s remaining");

  for (let tick = 0; tick < TICKS_PER_SECOND; tick++) resolveRepairs(state);
  expect(describeOrder(turret, state)).toBe("Repairing · 9s remaining");

  turret.health -= 100;
  expect(describeOrder(turret, state)).toBe("Repairing · 9s remaining");

  turret.repair.remaining = 1;
  expect(describeOrder(turret, state)).toBe("Repairing · 1s remaining");
  resolveRepairs(state);

  expect(turret.repair).toBeNull();
  expect(turret.health).toBeLessThan(turret.maxHealth);
  expect(describeOrder(turret, state)).toBe(normalStatus);
});
