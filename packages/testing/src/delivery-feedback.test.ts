import { expect, it } from "vitest";
import { HARVEST_CAPACITY } from "@bac/content";
import {
  createGame,
  headquarters,
  restore,
  serialize,
  step,
} from "@bac/simulation";
import { TILE } from "@bac/shared";

function dockedPair() {
  const state = createGame();
  for (const deposit of state.map.deposits) deposit.amount = 0;
  const base = headquarters(state, 0)!;
  const first = state.entities.find(
    (e) => e.kind === "harvester" && e.owner === 0,
  )!;
  Object.assign(first, { x: base.x + 2 * TILE, y: base.y });
  const second = structuredClone(first);
  second.id = state.nextId++;
  second.y += 300;
  state.entities.push(second);
  return { state, base, first, second };
}

it("records the exact amount, vehicle and receiving position for two concurrent deliveries", () => {
  const { state, base, first, second } = dockedPair();
  const credits = state.players[0].credits;
  first.cargo = 37;
  second.cargo = HARVEST_CAPACITY;
  step(state);
  const arrivals = state.events.filter((e) => e.type === "delivered");
  expect(arrivals).toHaveLength(2);
  for (const [index, unit] of [first, second].entries()) {
    expect(arrivals[index]).toMatchObject({
      type: "delivered",
      tick: 0,
      entityId: unit.id,
      amount: index === 0 ? 37 : HARVEST_CAPACITY,
      receiverKind: base.kind,
      from: { x: unit.x, y: unit.y },
      to: { x: base.x, y: base.y },
    });
    expect(unit.cargo).toBe(0);
  }
  expect(state.players[0].credits - credits).toBe(37 + HARVEST_CAPACITY);
  const continued = restore(serialize(state));
  step(continued);
  expect(continued.events.filter((e) => e.type === "delivered")).toEqual(
    arrivals,
  );
  expect(continued.players[0].credits).toBe(state.players[0].credits);
});

it("shows no delivery when an explicitly moving vehicle passes a building with cargo", () => {
  const { state, base, first } = dockedPair();
  const before = state.players[0].credits;
  first.cargo = 37;
  first.order = {
    type: "move",
    destination: { x: base.x + 5 * TILE, y: base.y },
  };
  step(state);
  expect(first.cargo).toBe(37);
  expect(state.players[0].credits).toBe(before);
  expect(state.events.some((e) => e.type === "delivered")).toBe(false);
});
