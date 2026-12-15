import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import {
  createGame,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";

function setup(owner: PlayerId = 0, depositId = owner + 1) {
  const state = createGame();
  const worker = state.entities.find(
    (unit) => unit.owner === owner && unit.kind === "harvester",
  )!;
  state.entities = state.entities.filter(
    (unit) => unit.kind === "headquarters" || unit.id === worker.id,
  );
  const deposit = state.map.deposits.find((d) => d.id === depositId)!;
  worker.x = deposit.x;
  worker.y = deposit.y;
  worker.cargo = 35;
  worker.order = { type: "harvest", depositId: deposit.id };
  return { state, worker, deposit };
}

function order(state: GameState, worker: Entity, playerId = worker.owner) {
  return submitCommand(state, {
    type: "return-cargo",
    playerId,
    tick: state.tick,
    harvesterId: worker.id,
  });
}

function runToDelivery(state: GameState, worker: Entity) {
  for (let i = 0; i < 1200; i++) {
    step(state);
    const delivered = state.events.find(
      (event) => event.type === "delivered" && event.entityId === worker.id,
    );
    if (delivered) return delivered;
  }
  throw new Error("Harvester never delivered");
}

describe("early return of Harvester cargo", () => {
  it.each([0, 1] as const)(
    "delivers and resumes with deterministic continuation for player %i",
    (owner) => {
      const { state, worker, deposit } = setup(owner);
      const credits = state.players[owner].credits;
      expect(order(state, worker).ok).toBe(true);
      expect(order(state, worker).ok).toBe(true);
      step(state);
      expect(worker.order).toMatchObject({
        type: "return-cargo",
        depositId: deposit.id,
      });
      expect(order(state, worker).ok).toBe(false);
      const resumed = restore(serialize(state));
      for (let i = 0; i < 500 && worker.order.type === "return-cargo"; i++) {
        step(state);
        step(resumed);
      }
      expect(worker.cargo).toBe(0);
      expect(state.players[owner].credits).toBe(credits + 35);
      expect(state.players[owner].gathered).toBe(35);
      expect(worker.order).toEqual({ type: "harvest", depositId: deposit.id });
      expect(serialize(resumed)).toBe(serialize(state));
      step(state);
      expect(state.players[owner].credits).toBe(credits + 35);
    },
  );

  it("uses normal deposit selection if the previous route is exhausted", () => {
    const { state, worker, deposit } = setup();
    expect(order(state, worker).ok).toBe(true);
    step(state);
    deposit.amount = 0;
    for (let i = 0; i < 500 && worker.cargo > 0; i++) step(state);
    step(state);
    expect(worker.cargo).toBe(0);
    expect(worker.order.type).toBe("harvest");
    if (worker.order.type === "harvest") {
      const id = worker.order.depositId;
      expect(id).not.toBe(deposit.id);
      expect(state.map.deposits.some((d) => d.id === id && d.amount > 0)).toBe(
        true,
      );
    }
  });

  it("rejects other owners, empty workers, and dead workers", () => {
    const { state, worker } = setup();
    expect(order(state, worker, 1).ok).toBe(false);
    worker.cargo = 0;
    expect(order(state, worker)).toEqual({
      ok: false,
      reason: "Harvester is empty.",
    });
    worker.cargo = 35;
    worker.health = 0;
    expect(order(state, worker).ok).toBe(false);
  });

  it.each(["stop", "destroy"] as const)(
    "does not pay after %s interrupts the trip",
    (action) => {
      const { state, worker } = setup();
      const credits = state.players[0].credits;
      expect(order(state, worker).ok).toBe(true);
      step(state);
      if (action === "destroy") worker.health = 0;
      else {
        expect(
          submitCommand(state, {
            type: "stop",
            playerId: 0,
            tick: state.tick,
            entityIds: [worker.id],
          }).ok,
        ).toBe(true);
      }
      for (let i = 0; i < 500; i++) step(state);
      expect(state.players[0].credits).toBe(credits);
      expect(state.players[0].gathered).toBe(0);
    },
  );
});

describe("manual Return cargo drop-off selection", () => {
  it("delivers to a closer reachable Refinery and resumes the route", () => {
    const { state, worker, deposit } = setup(0, 3);
    const refinery = spawnEntity(state, "refinery", 0, tileCenter(31, 24));
    const credits = state.players[0].credits;
    expect(order(state, worker).ok).toBe(true);

    const delivered = runToDelivery(state, worker);
    expect(delivered).toMatchObject({
      type: "delivered",
      entityId: worker.id,
      amount: 35,
      receiverKind: "refinery",
      to: { x: refinery.x, y: refinery.y },
    });
    expect(worker.cargo).toBe(0);
    expect(state.players[0].credits).toBe(credits + 35);
    expect(state.players[0].gathered).toBe(35);
    expect(worker.order).toEqual({ type: "harvest", depositId: deposit.id });
  });

  it("chooses Headquarters when it is closer than a reachable Refinery", () => {
    const { state, worker } = setup();
    const hq = headquarters(state, 0)!;
    spawnEntity(state, "refinery", 0, tileCenter(14, 40));
    const credits = state.players[0].credits;
    expect(order(state, worker).ok).toBe(true);

    const delivered = runToDelivery(state, worker);
    expect(delivered).toMatchObject({
      type: "delivered",
      entityId: worker.id,
      amount: 35,
      receiverKind: "headquarters",
      to: { x: hq.x, y: hq.y },
    });
    expect(worker.cargo).toBe(0);
    expect(state.players[0].credits).toBe(credits + 35);
    expect(state.players[0].gathered).toBe(35);
  });

  it("falls back to Headquarters when the only Refinery is unreachable", () => {
    const { state, worker } = setup(0, 3);
    const hq = headquarters(state, 0)!;
    spawnEntity(state, "refinery", 0, tileCenter(35, 24));
    for (let y = 22; y <= 26; y++)
      for (let x = 33; x <= 37; x++)
        if (x === 33 || x === 37 || y === 22 || y === 26)
          state.map.terrain[y * state.map.width + x] = 1;
    const credits = state.players[0].credits;
    expect(order(state, worker).ok).toBe(true);

    const delivered = runToDelivery(state, worker);
    expect(delivered).toMatchObject({
      type: "delivered",
      entityId: worker.id,
      amount: 35,
      receiverKind: "headquarters",
      to: { x: hq.x, y: hq.y },
    });
    expect(worker.cargo).toBe(0);
    expect(state.players[0].credits).toBe(credits + 35);
    expect(state.players[0].gathered).toBe(35);
  });
});
