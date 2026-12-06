import { expect, it } from "vitest";
import { tileCenter } from "../../packages/content/src/index";
import { spawnEntity } from "../../packages/simulation/src/index";
import { describeOrder } from "../../apps/web/src/ui/labels";
import { smokeGame } from "../../packages/testing/src/smoke-screen-helpers";

// The selection panel's line for a unit in a Smoke Screen (#630).

it("says when a selected ground unit is in smoke, and not a flyer", () => {
  const state = smokeGame();
  const at = tileCenter(30, 20);
  const sentinel = spawnEntity(state, "soldier", 0, at);
  const flyer = spawnEntity(state, "aircraft", 0, at);
  const ordinary = describeOrder(sentinel, state);
  state.smokeScreens.push({ owner: 1, tileX: 30, tileY: 20, startTick: 0 });
  expect(describeOrder(sentinel, state)).toBe(
    "In smoke · cannot fire across its edge",
  );
  expect(describeOrder(flyer, state)).not.toContain("In smoke");
  state.tick = 10_000;
  expect(describeOrder(sentinel, state)).toBe(ordinary);
});

it.each([
  {
    kind: "harvester",
    order: { type: "harvest", depositId: null },
    expected: "Harvesting · 0/100 carried",
  },
  {
    kind: "harvester",
    order: { type: "return-cargo", depositId: null },
    expected: "Returning cargo · 0/100 carried",
  },
  {
    kind: "heavy-harvester",
    order: { type: "harvest", depositId: null },
    expected: "Harvesting · 0/300 carried",
  },
  {
    kind: "heavy-harvester",
    order: { type: "return-cargo", depositId: null },
    expected: "Returning cargo · 0/300 carried",
  },
] as const)(
  "shows $kind's $order.type activity in smoke",
  ({ kind, order, expected }) => {
    const state = smokeGame();
    const at = tileCenter(30, 20);
    const harvester = spawnEntity(state, kind, 0, at);
    harvester.order = order;
    state.smokeScreens.push({ owner: 1, tileX: 30, tileY: 20, startTick: 0 });

    expect(describeOrder(harvester, state)).toBe(expected);
  },
);

it("keeps a Harvester's activity label outside smoke", () => {
  const state = smokeGame();
  const at = tileCenter(30, 20);
  const harvester = spawnEntity(state, "harvester", 0, at);
  harvester.order = { type: "harvest", depositId: null };
  state.smokeScreens.push({ owner: 1, tileX: 30, tileY: 20, startTick: 0 });

  state.tick = 10_000;
  expect(describeOrder(harvester, state)).toBe("Harvesting · 0/100 carried");
});
