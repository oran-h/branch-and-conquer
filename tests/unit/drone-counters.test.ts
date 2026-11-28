import { expect, it } from "vitest";
import { droneCounterNames } from "../../apps/web/src/ui/drone-counters";
import { DEFINITIONS, tileCenter } from "../../packages/content/src";
import type { EntityKind } from "../../packages/shared/src";
import { createGame, spawnEntity } from "../../packages/simulation/src";
import { interceptor } from "../../packages/simulation/src/systems/drones";

it("the manual's drone counters match the simulation for every ready kind", () => {
  const state = createGame();
  state.tick = 1000;
  const expected: string[] = [];
  for (const kind of Object.keys(DEFINITIONS) as EntityKind[]) {
    const entity = spawnEntity(state, kind, 0, tileCenter(12, 12));
    entity.construction = 0;
    entity.movedAt = 0;
    if (interceptor(state, entity)) expected.push(DEFINITIONS[kind].name);
  }
  expect(droneCounterNames()).toEqual(expected);
  expect(expected).toEqual(
    expect.arrayContaining([
      "Shielded Sentinel",
      "Flak Truck",
      "Machine Gunner",
      "Iron Dome",
    ]),
  );
  expect(expected).not.toContain(DEFINITIONS.aircraft.name);
  expect(expected).not.toContain(DEFINITIONS.tank.name);
});
