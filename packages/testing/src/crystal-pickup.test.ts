import { describe, expect, it } from "vitest";
import { HARVEST_CAPACITY, HARVEST_TICKS, tileCenter } from "@bac/content";
import {
  createGame,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";

function setup(amount = 300) {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const deposit = { id: 1, ...tileCenter(11, 7), amount, capacity: amount };
  state.map.deposits = [deposit];
  const vehicle = spawnEntity(state, "harvester", 0, {
    x: deposit.x - 600,
    y: deposit.y,
  });
  vehicle.order = { type: "harvest", depositId: deposit.id };
  return { state, vehicle, deposit };
}

describe("Harvester crystal pickup", () => {
  it("emits only on a completed gather and preserves the source and destination coordinates", () => {
    const { state, vehicle, deposit } = setup();
    for (let tick = 1; tick < HARVEST_TICKS; tick++) step(state);
    expect(vehicle.cargo).toBe(0);
    expect(state.events).toEqual([]);
    step(state);
    expect(vehicle.cargo).toBe(10);
    expect(state.events).toEqual([
      {
        type: "crystal-pickup",
        entityId: vehicle.id,
        owner: 0,
        tick: HARVEST_TICKS - 1,
        from: { x: vehicle.x, y: vehicle.y },
        to: { x: deposit.x, y: deposit.y },
      },
    ]);
    const restored = restore(serialize(state));
    step(restored);
    step(state);
    expect(restored).toEqual(state);
    expect(state.events).toHaveLength(1);
  });

  it("does not announce cargo lost to an interrupted gathering cycle", () => {
    const { state, vehicle } = setup();
    vehicle.harvestProgress = HARVEST_TICKS - 1;
    expect(
      submitCommand(state, {
        type: "stop",
        playerId: 0,
        tick: state.tick,
        entityIds: [vehicle.id],
      }).ok,
    ).toBe(true);
    step(state);
    expect(vehicle.cargo).toBe(0);
    expect(state.events).toEqual([]);
  });

  it("records the last small batch only for the vehicle that actually received it", () => {
    const { state, vehicle, deposit } = setup(3);
    const other = spawnEntity(state, "harvester", 1, {
      x: deposit.x + 600,
      y: deposit.y,
    });
    other.order = { type: "harvest", depositId: deposit.id };
    vehicle.harvestProgress = other.harvestProgress = HARVEST_TICKS - 1;
    const initialCredits = state.players.map((p) => p.credits);
    step(state);
    expect([vehicle.cargo, other.cargo, deposit.amount]).toEqual([3, 0, 0]);
    expect(state.events.map((event) => [event.type, event.entityId])).toEqual([
      ["crystal-pickup", vehicle.id],
    ]);
    expect(state.players.map((p) => p.credits)).toEqual(initialCredits);
  });

  it("gives both owners one pickup when they share a deposit and respects remaining space", () => {
    const { state, vehicle, deposit } = setup(40);
    const other = spawnEntity(state, "harvester", 1, {
      x: deposit.x + 600,
      y: deposit.y,
    });
    other.order = { type: "harvest", depositId: deposit.id };
    vehicle.cargo = HARVEST_CAPACITY - 2;
    vehicle.harvestProgress = other.harvestProgress = HARVEST_TICKS - 1;
    step(state);
    expect([vehicle.cargo, other.cargo, deposit.amount]).toEqual([
      HARVEST_CAPACITY,
      10,
      28,
    ]);
    expect(state.events.map((e) => [e.type, e.owner, e.entityId])).toEqual([
      ["crystal-pickup", 0, vehicle.id],
      ["crystal-pickup", 1, other.id],
    ]);
  });
});
