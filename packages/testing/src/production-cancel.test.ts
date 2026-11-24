import { describe, expect, it } from "vitest";
import {
  BASE_PRICE_HARVESTERS,
  DEFINITIONS,
  HARVESTER_PRICE_STEP,
  POPULATION_LIMIT,
} from "@bac/content";
import {
  createGame,
  headquarters,
  productionRefund,
  restore,
  serialize,
  step,
  submitCommand,
} from "@bac/simulation";
import type { GameState, UnitKind } from "@bac/shared";
import { advance } from "./index";

function queue(kinds: UnitKind[]) {
  const state = createGame();
  const hq = headquarters(state, 0)!;
  state.players[0].credits = 1000;
  for (const kind of kinds)
    expect(
      submitCommand(state, {
        type: "produce",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq.id,
        kind,
      }).ok,
    ).toBe(true);
  step(state);
  return { state, hq };
}

function cancel(state: GameState, productionId: number, tick = state.tick) {
  return submitCommand(state, {
    type: "cancel",
    playerId: 0,
    tick,
    headquartersId: headquarters(state, 0)!.id,
    productionId,
  });
}

describe("cancel a specific production item", () => {
  it("cancels the active unit, refunds its unbuilt portion, and starts the next", () => {
    const { state, hq } = queue(["soldier", "harvester"]);
    advance(state, 49);
    const [active, next] = hq.queue;
    const credits = state.players[0].credits;
    expect(cancel(state, active!.id).ok).toBe(true);
    step(state);
    expect(hq.queue.map((item) => item.id)).toEqual([next!.id]);
    expect(hq.queue[0]!.remaining).toBe(next!.total - 1);
    expect(state.players[0].credits - credits).toBe(45);
  });

  it("refunds a waiting item in full and leaves the other rows in order", () => {
    const { state, hq } = queue(["soldier", "harvester", "soldier"]);
    const [first, middle, last] = hq.queue;
    const credits = state.players[0].credits;
    expect(cancel(state, middle!.id).ok).toBe(true);
    step(state);
    expect(hq.queue.map((item) => item.id)).toEqual([first!.id, last!.id]);
    expect(state.players[0].credits - credits).toBe(220);
  });

  it("does not cancel a different item if the selected unit has finished by execution", () => {
    const { state, hq } = queue(["soldier", "soldier"]);
    const [first, next] = hq.queue;
    expect(cancel(state, first!.id, state.tick + first!.remaining).ok).toBe(
      true,
    );
    advance(state, first!.remaining + 1);
    expect(hq.queue.map((item) => item.id)).toEqual([next!.id]);
    expect(state.players[0].produced).toBe(1);
    expect(cancel(state, first!.id).ok).toBe(false);
  });

  it("refunds a specific item only once and restores queued identities", () => {
    const { state, hq } = queue(["soldier", "soldier"]);
    const [first, next] = hq.queue;
    const refund = productionRefund(first!);
    const credits = state.players[0].credits;
    expect(cancel(state, first!.id).ok).toBe(true);
    expect(cancel(state, first!.id).ok).toBe(true);
    const saved = restore(serialize(state));
    step(saved);
    step(state);
    expect(serialize(saved)).toBe(serialize(state));
    expect(state.players[0].credits - credits).toBe(refund);
    expect(hq.queue.map((item) => item.id)).toEqual([next!.id]);
  });

  it("assigns unique IDs when restoring a legacy queue", () => {
    const { state } = queue(["soldier", "soldier"]);
    const old = serialize(state);
    const legacy = JSON.parse(old);
    delete legacy.nextProductionId;
    for (const item of legacy.entities[0].queue) delete item.id;
    const restored = restore(JSON.stringify(legacy));
    const hq = headquarters(restored, 0)!;
    expect(hq.queue.map((item) => item.id)).toEqual([1, 2]);
    expect(restored.nextProductionId).toBe(3);
    expect(cancel(restored, 1).ok).toBe(true);
    step(restored);
    expect(hq.queue.map((item) => item.id)).toEqual([2]);
  });
});

describe("production identity in snapshots", () => {
  it.each([null, 1.5, 0, -1, 1, Number.MAX_SAFE_INTEGER + 1])(
    "rejects present invalid or colliding nextProductionId %s",
    (counter) => {
      const { state } = queue(["soldier", "soldier"]);
      const snapshot = JSON.parse(serialize(state));
      snapshot.nextProductionId = counter;
      expect(() => restore(JSON.stringify(snapshot))).toThrow(
        "Invalid production identity",
      );
    },
  );

  it("rejects a queue ID duplicated across headquarters", () => {
    const { state, hq } = queue(["soldier", "soldier"]);
    const red = headquarters(state, 1)!;
    red.queue.push({ ...hq.queue[0]! });
    expect(() => restore(serialize(state))).toThrow(
      "Invalid production identity",
    );
  });

  it.each([
    "missing item ID",
    "missing counter",
    "null item ID",
    "fractional item ID",
  ])("rejects mixed or invalid queue fields: %s", (field) => {
    const { state } = queue(["soldier", "soldier"]);
    const snapshot = JSON.parse(serialize(state));
    const item = snapshot.entities[0].queue[0];
    if (field === "missing item ID") delete item.id;
    if (field === "missing counter") delete snapshot.nextProductionId;
    if (field === "null item ID") item.id = null;
    if (field === "fractional item ID") item.id = 1.5;
    expect(() => restore(JSON.stringify(snapshot))).toThrow(
      "Invalid production identity",
    );
  });

  it("rejects a pending cancellation that could target an ID assigned in the future", () => {
    const { state, hq } = queue(["soldier", "soldier"]);
    expect(cancel(state, hq.queue[0]!.id).ok).toBe(true);
    const snapshot = JSON.parse(serialize(state));
    snapshot.commands[0].productionId = state.nextProductionId;
    expect(() => restore(JSON.stringify(snapshot))).toThrow(
      "Invalid production identity",
    );
  });

  it("preserves a stale pending cancellation without retargeting the next unit", () => {
    const { state, hq } = queue(["soldier", "soldier"]);
    const [first, second] = hq.queue;
    const ticks = first!.remaining;
    expect(cancel(state, first!.id, state.tick + ticks).ok).toBe(true);
    advance(state, ticks);
    expect(state.commands).toHaveLength(1);
    const saved = restore(serialize(state));
    step(saved);
    step(state);
    expect(serialize(saved)).toEqual(serialize(state));
    expect(headquarters(saved, 0)!.queue.map((item) => item.id)).toEqual([
      second!.id,
    ]);
  });
});

describe("stored production prices in snapshots (#278)", () => {
  // One owned Harvester, then a Sentinel and two Harvesters: the second
  // Harvester is the third harvest unit and costs 320.
  const priced = () => queue(["soldier", "harvester", "harvester"]);
  const items = (snapshot: { entities: { queue: unknown[] }[] }) =>
    snapshot.entities[0]!.queue as Record<string, unknown>[];

  it("restores the price each queued item was charged", () => {
    const { state } = priced();
    const restored = restore(serialize(state));
    expect(headquarters(restored, 0)!.queue.map((item) => item.price)).toEqual([
      90, 220, 320,
    ]);
    step(restored);
    step(state);
    expect(serialize(restored)).toBe(serialize(state));
  });

  it("gives every item of a legacy snapshot its base price, as charged then", () => {
    const { state } = priced();
    const legacy = JSON.parse(serialize(state));
    for (const entity of legacy.entities)
      for (const item of entity.queue) delete item.price;
    const restored = restore(JSON.stringify(legacy));
    const hq = headquarters(restored, 0)!;
    expect(hq.queue.map((item) => item.price)).toEqual([
      DEFINITIONS.soldier.cost,
      DEFINITIONS.harvester.cost,
      DEFINITIONS.harvester.cost,
    ]);
    // Cancelling the waiting legacy Harvester returns the 220 it cost.
    const credits = restored.players[0].credits;
    expect(cancel(restored, hq.queue[2]!.id).ok).toBe(true);
    step(restored);
    expect(restored.players[0].credits - credits).toBe(220);
  });

  // Validation keeps units + queued + pending below POPULATION_LIMIT, so at
  // most POPULATION_LIMIT - 1 harvest units exist before an order and its
  // surcharge is at most POPULATION_LIMIT - BASE_PRICE_HARVESTERS steps.
  const maxSteps = POPULATION_LIMIT - BASE_PRICE_HARVESTERS;
  it.each<UnitKind>(["harvester", "heavy-harvester"])(
    "accepts exactly the largest escalation the population limit allows for %s",
    (kind) => {
      const { state } = priced();
      const snapshot = JSON.parse(serialize(state));
      const price = DEFINITIONS[kind].cost + HARVESTER_PRICE_STEP * maxSteps;
      items(snapshot)[2]!.kind = kind;
      items(snapshot)[2]!.price = price;
      expect(
        headquarters(restore(JSON.stringify(snapshot)), 0)!.queue[2]!.price,
      ).toBe(price);
    },
  );

  it.each<UnitKind>(["harvester", "heavy-harvester"])(
    "rejects one step beyond the population bound for %s",
    (kind) => {
      const { state } = priced();
      const snapshot = JSON.parse(serialize(state));
      items(snapshot)[2]!.kind = kind;
      items(snapshot)[2]!.price =
        DEFINITIONS[kind].cost + HARVESTER_PRICE_STEP * (maxSteps + 1);
      expect(() => restore(JSON.stringify(snapshot))).toThrow(
        "Invalid production price in snapshot",
      );
    },
  );

  it.each<[string, (queue: Record<string, unknown>[]) => void]>([
    [
      "a partial snapshot (one item without a price)",
      (q) => delete q[1]!.price,
    ],
    ["a null price", (q) => (q[1]!.price = null)],
    ["a string price", (q) => (q[1]!.price = "220")],
    ["a non-integer price", (q) => (q[1]!.price = 220.5)],
    ["a price below the base", (q) => (q[1]!.price = 120)],
    ["a negative price", (q) => (q[1]!.price = -220)],
    ["a price off the step", (q) => (q[2]!.price = 370)],
    ["a Sentinel priced above its cost", (q) => (q[0]!.price = 190)],
    ["a Sentinel priced below its cost", (q) => (q[0]!.price = 0)],
    [
      "a price far beyond the population bound",
      (q) => (q[2]!.price = 220 + 100 * (POPULATION_LIMIT + 1)),
    ],
    [
      "an unsafe integer price",
      (q) => (q[2]!.price = Number.MAX_SAFE_INTEGER + 1),
    ],
  ])("rejects %s", (_, corrupt) => {
    const { state } = priced();
    const snapshot = JSON.parse(serialize(state));
    corrupt(items(snapshot));
    expect(() => restore(JSON.stringify(snapshot))).toThrow(
      "Invalid production price",
    );
  });

  it("rejects a queued item of an unknown kind", () => {
    const { state } = priced();
    const snapshot = JSON.parse(serialize(state));
    items(snapshot)[1]!.kind = "dragon";
    expect(() => restore(JSON.stringify(snapshot))).toThrow();
  });
});
