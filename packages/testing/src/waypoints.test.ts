import { describe, expect, it } from "vitest";
import {
  MAX_WAYPOINTS,
  createGame,
  distance,
  hashState,
  restore,
  serialize,
  step,
  submitCommand,
} from "@bac/simulation";
import { tileCenter } from "@bac/content";
import { advance } from "./index";

describe("queued movement waypoints", () => {
  it("queues additional move and attack-move waypoints and advances cleanly through each leg", () => {
    const state = createGame();
    const leg1 = tileCenter(12, 12);
    const leg2 = tileCenter(12, 15);
    const leg3 = tileCenter(13, 14);

    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: 0,
        entityIds: [3],
        destination: leg1,
      }).ok,
    ).toBe(true);
    expect(
      submitCommand(state, {
        type: "attack-move",
        playerId: 0,
        tick: 0,
        entityIds: [3],
        destination: leg2,
        queued: true,
      }).ok,
    ).toBe(true);
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: 0,
        entityIds: [3],
        destination: leg3,
        queued: true,
      }).ok,
    ).toBe(true);

    step(state);
    const sentinel = state.entities.find((e) => e.id === 3)!;
    expect(sentinel.order).toEqual({ type: "move", destination: leg1 });
    expect(sentinel.waypoints).toEqual([
      { type: "attack-move", destination: leg2 },
      { type: "move", destination: leg3 },
    ]);

    advance(state, 900);
    expect(sentinel.order).toEqual({ type: "idle" });
    expect(sentinel.waypoints).toEqual([]);
    expect(distance(sentinel, leg3)).toBeLessThan(250);
  });

  it("clears queued waypoints on a non-queued order or stop", () => {
    const state = createGame();
    submitCommand(state, {
      type: "move",
      playerId: 0,
      tick: 0,
      entityIds: [3],
      destination: tileCenter(14, 12),
    });
    submitCommand(state, {
      type: "move",
      playerId: 0,
      tick: 0,
      entityIds: [3],
      destination: tileCenter(14, 16),
      queued: true,
    });
    step(state);
    const sentinel = state.entities.find((e) => e.id === 3)!;
    expect(sentinel.waypoints).toHaveLength(1);

    submitCommand(state, {
      type: "stop",
      playerId: 0,
      tick: state.tick,
      entityIds: [3],
    });
    step(state);
    expect(sentinel.order).toEqual({ type: "idle" });
    expect(sentinel.waypoints).toEqual([]);
  });

  it("enforces the waypoint cap and rejects malformed queued values", () => {
    const state = createGame();
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: 0,
        entityIds: [3],
        destination: tileCenter(11, 12),
        queued: "yes",
      }).ok,
    ).toBe(false);

    for (let i = 0; i < MAX_WAYPOINTS + 4; i++) {
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: 0,
        entityIds: [3],
        destination: tileCenter(11 + (i % 4), 12 + Math.floor(i / 4)),
        queued: true,
      });
    }
    step(state);
    const sentinel = state.entities.find((e) => e.id === 3)!;
    expect(sentinel.order.type).toBe("move");
    expect(sentinel.waypoints).toHaveLength(MAX_WAYPOINTS);
  });

  it("replays deterministically and restores snapshots with or without waypoints", () => {
    const run = (split = false) => {
      const s = createGame();
      submitCommand(s, {
        type: "move",
        playerId: 0,
        tick: 0,
        entityIds: [3, 4],
        destination: tileCenter(12, 12),
      });
      submitCommand(s, {
        type: "attack-move",
        playerId: 0,
        tick: 1,
        entityIds: [3, 4],
        destination: tileCenter(12, 16),
        queued: true,
      });
      submitCommand(s, {
        type: "move",
        playerId: 0,
        tick: 1,
        entityIds: [3, 4],
        destination: tileCenter(15, 16),
        queued: true,
      });
      advance(s, 2);
      expect(s.entities.find((e) => e.id === 3)!.waypoints).toHaveLength(2);
      const mid = split ? restore(serialize(s)) : s;
      advance(mid, 500);
      return hashState(mid);
    };
    expect(run(true)).toBe(run(false));

    // Legacy snapshot without entity.waypoints restores cleanly
    const legacy = JSON.parse(serialize(createGame())) as {
      entities: Record<string, unknown>[];
    };
    for (const e of legacy.entities) delete e.waypoints;
    const hydrated = restore(JSON.stringify(legacy));
    expect(hydrated.entities.every((e) => Array.isArray(e.waypoints))).toBe(
      true,
    );
  });

  it("rejects invalid persisted waypoints before stepping and accepts a replacement move", () => {
    const state = createGame();
    const unit = state.entities.find((e) => e.id === 3)!;
    const leg = { type: "move" as const, destination: tileCenter(12, 12) };
    for (const queue of [
      [null],
      [{ type: "move" }],
      [{ ...leg, type: "attack" }],
      [{ ...leg, destination: { x: -1, y: 12 } }],
      [{ ...leg, destination: { x: 3.5, y: 12 } }],
      Array(MAX_WAYPOINTS + 1).fill(leg),
    ]) {
      const snapshot = JSON.parse(serialize(state));
      snapshot.entities.find(
        (e: { id: number }) => e.id === unit.id,
      ).waypoints = queue;
      expect(() => restore(JSON.stringify(snapshot))).toThrow(
        "Invalid unit waypoints",
      );
    }
    unit.order = leg;
    unit.waypoints = [leg];
    const destination = tileCenter(13, 14);
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: 0,
        entityIds: [unit.id],
        destination,
      }).ok,
    ).toBe(true);
    step(state);
    expect(unit.order).toEqual({ type: "move", destination });
    expect(unit.waypoints).toEqual([]);
  });

  it("handles queued orders aimed at a building without dropping active waypoints", () => {
    const state = createGame();
    const hq = state.entities.find(
      (e) => e.owner === 0 && e.kind === "headquarters",
    )!;
    const firstLeg = tileCenter(12, 12);

    // Idle unit queued onto a building redirects its immediate order to a free edge tile.
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: 0,
        entityIds: [4],
        destination: { x: hq.x, y: hq.y },
        queued: true,
      }).ok,
    ).toBe(true);
    // Moving unit queued onto a building keeps its current order and appends a walkable waypoint.
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: 0,
        entityIds: [3],
        destination: firstLeg,
      }).ok,
    ).toBe(true);
    expect(
      submitCommand(state, {
        type: "attack-move",
        playerId: 0,
        tick: 0,
        entityIds: [3],
        destination: { x: hq.x, y: hq.y },
        queued: true,
      }).ok,
    ).toBe(true);

    step(state);
    const s3 = state.entities.find((e) => e.id === 3)!;
    const s4 = state.entities.find((e) => e.id === 4)!;
    expect(s4.order.type).toBe("move");
    expect(
      distance(s4.order.type === "move" ? s4.order.destination : s4, hq),
    ).toBeGreaterThan(900);
    expect(s3.order).toEqual({ type: "move", destination: firstLeg });
    expect(s3.waypoints).toHaveLength(1);
    expect(s3.waypoints![0]!.type).toBe("attack-move");
  });
});
