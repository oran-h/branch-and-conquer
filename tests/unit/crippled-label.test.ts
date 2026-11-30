import { expect, test } from "vitest";
import { tileCenter } from "../../packages/content/src/index";
import { createGame, spawnEntity } from "../../packages/simulation/src/index";
import { crippledNote } from "../../apps/web/src/ui/labels";

test("the selection panel explains a crippled vehicle's slowdown (#829)", () => {
  const state = createGame();
  const tank = spawnEntity(state, "tank", 0, tileCenter(20, 20));
  tank.health = Math.floor(tank.maxHealth * 0.2);
  expect(crippledNote(tank)).toBe(" · Crippled (90% speed until repaired)");
  tank.health = tank.maxHealth;
  expect(crippledNote(tank)).toBe("");
  const harvester = spawnEntity(state, "harvester", 0, tileCenter(22, 20));
  harvester.health = 1;
  expect(crippledNote(harvester)).toBe("");
});
