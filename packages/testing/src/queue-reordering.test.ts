import { describe, expect, test } from "vitest";
import { DEFINITIONS, HARVESTER_PRICE_STEP } from "@bac/content";
import {
  createGame,
  headquarters,
  hashState,
  restore,
  serialize,
  step,
  submitCommand,
} from "@bac/simulation";

function fixture() {
  const state = createGame();
  const hq = headquarters(state, 0)!;
  // All staged IDs must be below the next allocation ID for snapshot restore.
  state.nextProductionId = 105;
  hq.queue = [
    {
      id: 101,
      kind: "tank",
      price: DEFINITIONS.tank.cost,
      total: 300,
      remaining: 90,
    },
    {
      id: 102,
      kind: "soldier",
      price: DEFINITIONS.soldier.cost,
      total: 100,
      remaining: 100,
    },
    {
      id: 103,
      kind: "harvester",
      price: DEFINITIONS.harvester.cost + HARVESTER_PRICE_STEP,
      total: 180,
      remaining: 180,
    },
    {
      id: 104,
      kind: "soldier",
      price: DEFINITIONS.soldier.cost,
      total: 100,
      remaining: 100,
    },
  ];
  return { state, hq };
}

const ids = (queue: { id: number }[]) => queue.map((x) => x.id);
const move = (
  state: ReturnType<typeof createGame>,
  headquartersId: number,
  productionId: number,
  adjacentId: number,
  direction: "up" | "down",
  playerId: 0 | 1 = 0,
) =>
  submitCommand(state, {
    type: "reorder-production",
    playerId,
    tick: state.tick,
    headquartersId,
    productionId,
    adjacentId,
    direction,
  });

describe("queue reordering", () => {
  test("swaps pending items without moving or resetting the active unit", () => {
    const { state, hq } = fixture();
    const oldCredits = state.players[0].credits;
    const originalActive = { ...hq.queue[0]! };
    expect(move(state, hq.id, 103, 102, "up")).toEqual({ ok: true });
    step(state);
    expect(ids(hq.queue)).toEqual([101, 103, 102, 104]);
    expect(hq.queue[0]).toMatchObject({
      ...originalActive,
      remaining: originalActive.remaining - 1,
    });
    expect(hq.queue[1]).toMatchObject({
      id: 103,
      price: DEFINITIONS.harvester.cost + HARVESTER_PRICE_STEP,
      remaining: 180,
    });
    expect(hq.queue[2]).toMatchObject({ id: 102, remaining: 100 });
    expect(state.players[0].credits).toBe(oldCredits);
  });

  test("rejects active, foreign, missing, distant and reversed requests", () => {
    const { state, hq } = fixture();
    const snapshot = serialize(state);
    const invalid = [
      [102, 101, "up", 0],
      [101, 102, "down", 0],
      [103, 104, "up", 0],
      [104, 102, "up", 0],
      [999, 102, "up", 0],
      [103, 102, "up", 1],
    ] as const;
    for (const [id, neighbor, direction, playerId] of invalid)
      expect(move(state, hq.id, id, neighbor, direction, playerId).ok).toBe(
        false,
      );
    expect(serialize(state)).toBe(snapshot);
  });

  test("stale duplicate command never silently swaps back", () => {
    const { state, hq } = fixture();
    const first = move(state, hq.id, 103, 102, "up");
    const second = move(state, hq.id, 103, 102, "up");
    expect(first).toEqual({ ok: true });
    expect(second).toEqual({ ok: true });
    step(state);
    expect(ids(hq.queue)).toEqual([101, 103, 102, 104]);
    expect(move(state, hq.id, 103, 102, "up").ok).toBe(false);
  });

  test("reordering queued items survives snapshot and exact replay", () => {
    const { state, hq } = fixture();
    expect(move(state, hq.id, 104, 103, "up").ok).toBe(true);
    const copy = restore(serialize(state));
    step(state);
    step(copy);
    expect(ids(hq.queue)).toEqual([101, 102, 104, 103]);
    expect(hashState(copy)).toBe(hashState(state));
  });
});
