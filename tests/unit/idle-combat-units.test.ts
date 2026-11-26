import { expect, test } from "vitest";
import type { Entity } from "../../packages/shared/src/index";
import { createGame } from "../../packages/simulation/src/index";
import { idleCombatUnits } from "../../apps/web/src/input/idle-combat-units";

test("selects only living, available, idle friendly combat units", () => {
  const soldier = createGame().entities.find(
    (entity) => entity.owner === 0 && entity.kind === "soldier",
  )!;

  const entities: Entity[] = [
    { ...soldier, id: 20, order: { type: "idle" } },
    { ...soldier, id: 10, order: { type: "idle" } },
    {
      ...soldier,
      id: 30,
      order: {
        type: "move",
        destination: { x: soldier.x + 5000, y: soldier.y },
      } as Entity["order"],
    },
    { ...soldier, id: 40, health: 0 },
    { ...soldier, id: 50, owner: 1 },
    {
      ...soldier,
      id: 60,
      tunnel: true as unknown as Entity["tunnel"],
    },
    { ...soldier, id: 70, kind: "harvester" },
    { ...soldier, id: 80, kind: "headquarters" },
  ];

  const before = entities.map((entity) => entity.id);

  expect(idleCombatUnits(entities).map((entity) => entity.id)).toEqual([
    10, 20,
  ]);
  expect(entities.map((entity) => entity.id)).toEqual(before);
  expect(idleCombatUnits([])).toEqual([]);
});

test("counts a circling UAV but not one returning or rearming (#589)", () => {
  const uav = createGame().entities.find(
    (entity) => entity.owner === 0 && entity.kind === "soldier",
  )!;
  const state = { loiter: null, loiterStep: 0, munitions: 9 };
  const make = (id: number, over: object): Entity =>
    ({
      ...uav,
      id,
      kind: "uav",
      order: { type: "idle" },
      uav: { ...state, returning: false, rearmUntil: null, ...over },
    }) as unknown as Entity;
  const entities = [
    make(1, {}),
    make(2, { returning: true }),
    make(3, { returning: true, rearmUntil: 500 }),
  ];
  expect(idleCombatUnits(entities).map((entity) => entity.id)).toEqual([1]);
});
