import { describe, expect, it } from "vitest";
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
