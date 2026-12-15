import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  HARVESTER_PRICE_STEP,
  POPULATION_LIMIT,
} from "@bac/content";
import type { GameState, PlayerCommand, PlayerId } from "@bac/shared";
import {
  createGame,
  hashState,
  headquarters,
  productionRefund,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { advance } from "./index";

function scenario() {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

function issue(
  state: GameState,
  command: PlayerCommand,
  playerId: PlayerId = 0,
  tick = state.tick,
) {
  expect(submitCommand(state, { ...command, playerId, tick })).toEqual({
    ok: true,
  });
}

const sentinel = DEFINITIONS.soldier;
const harvester = DEFINITIONS.harvester;
const repeat = {
  type: "set-repeat",
  headquartersId: 1,
  kind: "soldier",
} as const;
const cancel = { type: "cancel", headquartersId: 1 } as const;
const produceHarvester = {
  type: "produce",
  headquartersId: 1,
  kind: "harvester",
} as const;

function expectContinuation(state: GameState, ticks: number) {
  const restored = restore(serialize(state));
  advance(state, ticks);
  advance(restored, ticks);
  expect(hashState(restored)).toBe(hashState(state));
}

describe("repeat production", () => {
  it("reserves capacity across HQ and Port queues and keeps repeat at the HQ", () => {
    const state = scenario();
    const hq = headquarters(state, 0)!;
    const port = spawnEntity(state, "port", 0, { x: hq.x + 3000, y: hq.y });
    port.construction = 0;
    state.players[0].credits = DEFINITIONS.gunboat.cost + sentinel.cost;
    for (let i = 0; i < POPULATION_LIMIT - 1; i++)
      spawnEntity(state, "soldier", 0, { x: hq.x, y: hq.y });

    for (const invalid of [
      { ...repeat, headquartersId: port.id },
      { ...repeat, kind: "gunboat" },
    ])
      expect(
        submitCommand(state, { ...invalid, playerId: 0, tick: state.tick }).ok,
      ).toBe(false);

    issue(state, repeat);
    issue(
      state,
      { type: "produce", headquartersId: port.id, kind: "gunboat" },
      0,
      1,
    );
    step(state);
    expect(hq.queue).toHaveLength(0);
    step(state);
    expect(port.queue[0]?.kind).toBe("gunboat");
    expect(hq.queue).toHaveLength(0);
    expect(state.players[0].credits).toBe(sentinel.cost);

    issue(state, {
      type: "cancel",
      headquartersId: port.id,
      productionId: port.queue[0]!.id,
    });
    step(state);
    expect(port.queue).toHaveLength(0);
    expect(hq.repeat).toBe("soldier");
    expect(hq.queue[0]?.kind).toBe("soldier");
  });

  it("builds back to back, paying exactly once at the start of each job", () => {
    const state = scenario();
    const hq = headquarters(state, 0)!;
    state.players[0].credits = 2 * sentinel.cost;
    issue(state, repeat);
    step(state);
    expect(state.players[0].credits).toBe(sentinel.cost);
    expect(hq.queue).toHaveLength(1);
    expectContinuation(state, sentinel.buildTicks - 1);
    expect(state.players[0].produced).toBe(1);
    expect(hq.queue).toHaveLength(0);
    expect(state.players[0].credits).toBe(sentinel.cost);
    step(state);
    expect(state.players[0].credits).toBe(0);
    advance(state, sentinel.buildTicks - 1);
    expect(state.players[0].produced).toBe(2);
    expectContinuation(state, 10);
    expect(hq.queue).toHaveLength(0);
    state.players[0].credits = sentinel.cost;
    step(state);
    expect(hq.queue[0]?.kind).toBe("soldier");
  });

  it("runs same-tick manual orders first and respects credits reserved by future orders", () => {
    const state = scenario();
    const hq = headquarters(state, 0)!;
    state.players[0].credits = harvester.cost;
    issue(state, repeat);
    issue(state, produceHarvester);
    step(state);
    expect(hq.queue.map((item) => item.kind)).toEqual(["harvester"]);
    expect(hq.repeat).toBe("soldier");
    expect(state.players[0].credits).toBe(0);

    const future = scenario();
    future.players[0].credits = harvester.cost;
    issue(future, repeat);
    issue(future, produceHarvester, 0, 2);
    advance(future, 2);
    expect(headquarters(future, 0)!.queue).toHaveLength(0);
    step(future);
    expect(headquarters(future, 0)!.queue[0]?.kind).toBe("harvester");
    expect(future.players[0].credits).toBe(0);
  });

  it("charges the current Harvester price and protects the price of pending orders", () => {
    const state = scenario();
    const hq = headquarters(state, 0)!;
    const firstWorker = spawnEntity(state, "harvester", 0, {
      x: hq.x,
      y: hq.y,
    });
    spawnEntity(state, "heavy-harvester", 0, { x: hq.x, y: hq.y });
    const repeatPrice = harvester.cost + HARVESTER_PRICE_STEP;
    const manualPrice = repeatPrice + HARVESTER_PRICE_STEP;
    state.players[0].credits = 2 * repeatPrice;
    issue(state, { ...repeat, kind: "harvester" });
    issue(state, produceHarvester, 0, 2);

    step(state);
    expect(hq.queue).toHaveLength(0);
    expect(state.players[0].credits).toBe(2 * repeatPrice);

    state.players[0].credits += HARVESTER_PRICE_STEP;
    step(state);
    expect(hq.queue).toMatchObject([{ kind: "harvester", price: repeatPrice }]);
    expect(state.players[0].credits).toBe(manualPrice);

    step(state);
    const [repeated, manual] = hq.queue;
    expect(manual?.price).toBe(manualPrice);
    expect(state.players[0].credits).toBe(0);

    const restored = restore(serialize(state));
    const restoredHq = headquarters(restored, 0)!;
    restored.entities = restored.entities.filter(
      (entity) => entity.id !== firstWorker.id,
    );
    const expectedRefund = Math.floor(
      (repeatPrice * repeated!.remaining) / repeated!.total,
    );
    issue(restored, { ...cancel, productionId: repeated!.id });
    step(restored);
    expect(restored.players[0].credits).toBe(expectedRefund);
    expect(restoredHq.queue.map((item) => item.id)).toEqual([manual!.id]);
    expect(restoredHq.repeat).toBeUndefined();
  });

  it("allows only Naval Warfare units to repeat in that mode", () => {
    const state = createGame(2026, undefined, "naval");
    const hq = headquarters(state, 0)!;
    const command = { ...repeat, headquartersId: hq.id };
    expect(
      submitCommand(state, {
        ...command,
        kind: "tank",
        playerId: 0,
        tick: state.tick,
      }),
    ).toMatchObject({ ok: false });
    issue(state, command);
    step(state);
    expect(hq.queue).toMatchObject([{ kind: "soldier" }]);
    expect(headquarters(restore(serialize(state)), 0)?.repeat).toBe("soldier");
    hq.repeat = "tank";
    expect(() => restore(serialize(state))).toThrow(
      "Invalid repeat production state",
    );
  });

  it("waits at the population cap and resumes as soon as a sale frees a slot", () => {
    const state = scenario();
    const hq = headquarters(state, 0)!;
    const units = Array.from({ length: POPULATION_LIMIT }, () =>
      spawnEntity(state, "soldier", 0, { x: hq.x + 3000, y: hq.y }),
    );
    state.players[0].credits = sentinel.cost;
    issue(state, repeat);
    step(state);
    expect(hq.queue).toHaveLength(0);
    expect(state.players[0].credits).toBe(sentinel.cost);

    issue(state, { type: "sell", entityIds: [units[0]!.id] });
    step(state);
    expect(hq.queue[0]?.kind).toBe("soldier");
    expect(state.players[0].credits).toBe(sentinel.cost / 2);
  });

  it("keeps a ready unit at a blocked exit without paying for a second one", () => {
    const state = scenario();
    state.map.terrain.fill(1);
    const hq = headquarters(state, 0)!;
    state.players[0].credits = sentinel.cost * 2;
    issue(state, repeat);
    advance(state, sentinel.buildTicks * 2);
    expect(hq.queue).toMatchObject([{ kind: "soldier", remaining: 0 }]);
    expect(state.players[0].credits).toBe(sentinel.cost);
    expect(state.players[0].produced).toBe(0);
  });

  it("replaces the repeat kind and supports both explicit off and cancellation", () => {
    const state = scenario();
    const hq = headquarters(state, 0)!;
    issue(state, repeat);
    step(state);
    issue(state, { ...repeat, kind: "harvester" });
    step(state);
    expect(hq.repeat).toBe("harvester");
    expect(hq.queue[0]?.kind).toBe("soldier");
    issue(state, { ...repeat, kind: null });
    step(state);
    expect(hq.repeat).toBeUndefined();
    expect(hq.queue[0]?.kind).toBe("soldier");

    issue(state, repeat);
    issue(state, cancel);
    const expected =
      state.players[0].credits +
      Math.floor(
        (sentinel.cost * hq.queue[0]!.remaining) / sentinel.buildTicks,
      );
    step(state);
    expect(state.players[0].credits).toBe(expected);
    expect(hq.queue).toHaveLength(0);
    expect(hq.repeat).toBeUndefined();

    state.players[0].credits = 0;
    issue(state, repeat);
    step(state);
    expect(hq.repeat).toBe("soldier");
    expect(hq.queue).toHaveLength(0);
    issue(state, { ...repeat, kind: null });
    step(state);
    expect(hq.repeat).toBeUndefined();
    expect(state.players[0].credits).toBe(0);
  });

  it("restores and cancels a repeated order by ID without touching other orders", () => {
    const state = scenario();
    issue(state, repeat);
    step(state);
    issue(state, produceHarvester);
    step(state);

    const restored = restore(serialize(state));
    expect(hashState(restored)).toBe(hashState(state));
    const hq = headquarters(restored, 0)!;
    const [repeated, manual] = hq.queue;
    expect(repeated?.kind).toBe("soldier");
    expect(repeated?.id).not.toBe(manual?.id);
    const targetedCancel = { ...cancel, productionId: repeated!.id };
    const expectedCredits =
      restored.players[0].credits + productionRefund(repeated!);
    issue(restored, targetedCancel);
    // This delayed duplicate must not affect the other item or a new loop.
    issue(restored, targetedCancel, 0, restored.tick + 2);
    step(restored);
    expect(hq.repeat).toBeUndefined();
    expect(hq.queue.map((item) => item.id)).toEqual([manual!.id]);
    expect(restored.players[0].credits).toBe(expectedCredits);

    issue(restored, repeat);
    advance(restored, 2);
    expect(hq.repeat).toBe("soldier");
    expect(hq.queue.map((item) => item.id)).toEqual([manual!.id]);
    expect(restored.players[0].credits).toBe(expectedCredits);
    advance(restored, manual!.remaining + 1);
    expect(hq.queue[0]).toMatchObject({ kind: "soldier", id: manual!.id + 1 });
  });

  it("respects the one-Scout limit while repeating Scout and resumes after it is lost", () => {
    const state = scenario();
    const hq = headquarters(state, 0)!;
    state.players[0].credits = DEFINITIONS.scout.cost * 3;
    issue(state, { ...repeat, headquartersId: hq.id, kind: "scout" });
    step(state);
    expect(hq.queue.map((item) => item.kind)).toEqual(["scout"]);
    advance(state, DEFINITIONS.scout.buildTicks);
    const scouts = state.entities.filter(
      (e) => e.owner === 0 && e.kind === "scout",
    );
    expect(scouts).toHaveLength(1);
    expect(hq.queue).toHaveLength(0);
    // Remove the Scout; repeat queues a replacement on the next tick.
    state.entities = state.entities.filter((e) => e.id !== scouts[0]!.id);
    step(state);
    expect(hq.queue.map((item) => item.kind)).toEqual(["scout"]);
  });

  it("uses the same rules for the red headquarters, including Harvesters", () => {
    const state = scenario();
    const red = headquarters(state, 1)!;
    state.players[1].credits = harvester.cost;
    issue(state, { ...repeat, headquartersId: red.id, kind: "harvester" }, 1);
    expectContinuation(state, harvester.buildTicks);
    expect(state.players[1].produced).toBe(1);
    expect(state.players[1].credits).toBe(0);
    expect(headquarters(state, 0)!.repeat).toBeUndefined();
  });

  it("rejects invalid commands without altering state", () => {
    const state = createGame();
    const initialHash = hashState(state);
    const command = { ...repeat, playerId: 0, tick: 0 };
    for (const invalid of [
      { ...command, headquartersId: headquarters(state, 1)!.id },
      { ...command, kind: "turret" },
      { ...command, kind: undefined },
      { ...command, unexpected: true },
    ]) {
      expect(submitCommand(state, invalid).ok).toBe(false);
      expect(hashState(state)).toBe(initialHash);
    }
  });

  it("round-trips snapshots without a repeat field and rejects malformed repeat data", () => {
    const state = createGame();
    expect(hashState(restore(serialize(state)))).toBe(hashState(state));
    const hq = headquarters(state, 0)!;
    for (const repeat of [null, "turret", "unknown", 1, {}]) {
      Object.assign(hq, { repeat });
      expect(() => restore(serialize(state))).toThrow(
        "Invalid repeat production state",
      );
    }
    delete hq.repeat;
    const unit = state.entities.find((e) => e.kind === "soldier")!;
    unit.repeat = "soldier";
    expect(() => restore(serialize(state))).toThrow(
      "Invalid repeat production state",
    );
    delete unit.repeat;
    issue(state, repeat);
    Object.assign(state.commands[0]!, { kind: "unknown" });
    expect(() => restore(serialize(state))).toThrow(
      "Invalid repeat production command",
    );
  });
});
