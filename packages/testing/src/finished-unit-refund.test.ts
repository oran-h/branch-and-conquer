import { describe, expect, it } from "vitest";
import {
  createGame,
  headquarters,
  productionRefund,
  restore,
  serialize,
  step,
  submitCommand,
  tileOf,
} from "@bac/simulation";
import { DEFINITIONS } from "@bac/content";
import type { GameState, PlayerId } from "@bac/shared";

const SENTINEL = DEFINITIONS.soldier.cost;

/**
 * A match where `owner`'s headquarters is ringed by rock, so a finished unit
 * has no exit and waits in the queue (#89). Returns a way to clear the ring.
 */
function walledIn(owner: PlayerId) {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const hq = headquarters(state, owner)!;
  const { tileX, tileY } = tileOf(hq);
  const ring: number[] = [];
  for (let dx = -4; dx <= 4; dx++)
    for (let dy = -4; dy <= 4; dy++)
      if (Math.max(Math.abs(dx), Math.abs(dy)) >= 2)
        ring.push((tileY + dy) * state.map.width + tileX + dx);
  const saved = ring.map((tile) => state.map.terrain[tile]!);
  for (const tile of ring) state.map.terrain[tile] = 1;
  const open = () =>
    ring.forEach((tile, i) => (state.map.terrain[tile] = saved[i]!));
  return { state, hq, open };
}

function order(state: GameState, owner: PlayerId, type: "produce" | "cancel") {
  const hq = headquarters(state, owner)!;
  const base = { playerId: owner, tick: state.tick, headquartersId: hq.id };
  return submitCommand(
    state,
    type === "produce"
      ? { ...base, type, kind: "soldier" }
      : { ...base, type, productionId: hq.queue[0]!.id },
  );
}

/** Buys one Sentinel and runs until it is finished but stuck at the exit. */
function finishedAndBlocked(owner: PlayerId) {
  const setup = walledIn(owner);
  const { state, hq } = setup;
  state.players[owner].credits = 500;
  expect(order(state, owner, "produce").ok).toBe(true);
  step(state);
  for (let i = 0; i < 400 && hq.queue[0]!.remaining > 0; i++) step(state);
  // Finished, paid for, and still waiting: nothing has spawned.
  expect(hq.queue[0]!.remaining).toBe(0);
  for (let i = 0; i < 20; i++) step(state);
  expect(hq.queue).toHaveLength(1);
  expect(state.entities.filter((e) => e.kind === "soldier")).toEqual([]);
  return setup;
}

describe("refund for cancelling a queued unit (#89)", () => {
  it("returns the full price for a finished unit and the unbuilt share otherwise", () => {
    const item = {
      id: 1,
      kind: "soldier" as const,
      total: 100,
      price: SENTINEL,
    };
    expect(productionRefund({ ...item, remaining: 0 })).toBe(SENTINEL);
    expect(productionRefund({ ...item, remaining: 100 })).toBe(SENTINEL);
    expect(productionRefund({ ...item, remaining: 50 })).toBe(
      Math.floor(SENTINEL / 2),
    );
    // A unit one tick from done still refunds only what is left to build.
    expect(productionRefund({ ...item, remaining: 1 })).toBe(
      Math.floor(SENTINEL / 100),
    );
    // The full refund is what the order was charged, not the list price:
    // later harvest units cost more (#278).
    expect(
      productionRefund({
        id: 2,
        kind: "harvester",
        total: 100,
        price: 330,
        remaining: 0,
      }),
    ).toBe(330);
  });

  it.each([0, 1] as const)(
    "refunds a finished unit waiting at a blocked exit in full, never more (player %i)",
    (owner) => {
      const { state } = finishedAndBlocked(owner);
      // Paid exactly once: 500 − 90.
      expect(state.players[owner].credits).toBe(500 - SENTINEL);
      expect(order(state, owner, "cancel").ok).toBe(true);
      step(state);
      // The full price comes back, so the round trip neither gains nor loses.
      expect(state.players[owner].credits).toBe(500);
      expect(headquarters(state, owner)!.queue).toEqual([]);
    },
  );

  it("still delivers the finished unit normally once the exit opens", () => {
    const { state, hq, open } = finishedAndBlocked(0);
    open();
    step(state);
    expect(hq.queue).toEqual([]);
    expect(state.entities.filter((e) => e.kind === "soldier")).toHaveLength(1);
    expect(state.players[0].credits).toBe(500 - SENTINEL);
  });

  it("gives the same refund after a snapshot is restored", () => {
    const { state } = finishedAndBlocked(0);
    const copy = restore(serialize(state));
    for (const s of [state, copy]) {
      expect(order(s, 0, "cancel").ok).toBe(true);
      step(s);
    }
    expect(copy.players[0].credits).toBe(state.players[0].credits);
    expect(copy.players[0].credits).toBe(500);
  });
});
