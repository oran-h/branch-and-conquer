import { describe, expect, it } from "vitest";
import type { Entity, GameState } from "@bac/shared";
import {
  hashState,
  restore,
  serialize,
  step,
  submitCommand,
} from "@bac/simulation";
import { OWNERS, capture, field, other } from "./engineer-helpers";

// An Engineer capturing a building on arrival (#142).

const alive = (state: GameState, unit: Entity) =>
  state.entities.some((e) => e.id === unit.id);

/** Steps until `done` holds or `limit` ticks pass; returns the ticks used. */
function until(state: GameState, done: () => boolean, limit = 400): number {
  let ticks = 0;
  while (!done() && ticks < limit) {
    step(state);
    ticks++;
  }
  return ticks;
}

/** Below half its health, the threshold for a capture. */
const weaken = (building: Entity) => {
  building.health = Math.floor(building.maxHealth / 2) - 1;
};

describe("an Engineer capturing a building (#142)", () => {
  it.each(OWNERS)(
    "walks to a building below half health, is used up and takes it whole (owner %i)",
    (owner) => {
      const { state, turret, engineers } = field(owner);
      weaken(turret);
      const health = turret.health;
      expect(capture(state, owner, engineers, turret)).toEqual({ ok: true });
      until(state, () => turret.owner === owner);
      expect(turret.owner).toBe(owner);
      expect(alive(state, engineers[0]!)).toBe(false);
      expect(turret.health).toBe(health);
      expect(state.entities.some((e) => e.id === turret.id)).toBe(true);
    },
  );

  it.each(OWNERS)(
    "waits beside a building at half health or more, and takes it once it drops below (owner %i)",
    (owner) => {
      const { state, turret, engineers } = field(owner);
      turret.health = Math.ceil(turret.maxHealth / 2);
      capture(state, owner, engineers, turret);
      until(state, () => false, 200);
      expect(turret.owner).toBe(other(owner));
      expect(alive(state, engineers[0]!)).toBe(true);
      expect(engineers[0]!.order).toEqual({
        type: "capture",
        buildingId: turret.id,
      });
      weaken(turret);
      step(state);
      expect(turret.owner).toBe(owner);
      expect(alive(state, engineers[0]!)).toBe(false);
    },
  );

  it.each(OWNERS)(
    "gives up when the building is gone before it arrives (owner %i)",
    (owner) => {
      const { state, turret, engineers } = field(owner);
      weaken(turret);
      capture(state, owner, engineers, turret);
      step(state);
      state.entities = state.entities.filter((e) => e !== turret);
      step(state);
      expect(engineers[0]!.order.type).toBe("idle");
      expect(alive(state, engineers[0]!)).toBe(true);
    },
  );

  it.each(OWNERS)(
    "uses up only one of two Engineers arriving together; the other finds it already theirs (owner %i)",
    (owner) => {
      const { state, turret, engineers } = field(owner, 2);
      weaken(turret);
      capture(state, owner, engineers, turret);
      until(state, () => turret.owner === owner);
      step(state);
      const left = engineers.filter((e) => alive(state, e));
      expect(left).toHaveLength(1);
      expect(left[0]!.order.type).toBe("idle");
    },
  );

  it.each(OWNERS)(
    "cannot take a building its owner sold earlier in the same tick (owner %i)",
    (owner) => {
      const { state, turret, engineers } = field(owner);
      turret.health = Math.ceil(turret.maxHealth / 2);
      capture(state, owner, engineers, turret);
      // It waits beside the healthy building.
      until(state, () => false, 200);
      expect(alive(state, engineers[0]!)).toBe(true);
      weaken(turret);
      expect(
        submitCommand(state, {
          type: "sell",
          playerId: other(owner),
          tick: state.tick,
          entityIds: [turret.id],
        }),
      ).toEqual({ ok: true });
      step(state);
      expect(state.entities.some((e) => e.id === turret.id)).toBe(false);
      expect(alive(state, engineers[0]!)).toBe(true);
      expect(engineers[0]!.order.type).toBe("idle");
    },
  );

  it.each(OWNERS)(
    "continues identically from a snapshot taken on the way or right after the capture (owner %i)",
    (owner) => {
      for (const at of [10, 0]) {
        const { state, turret, engineers } = field(owner);
        weaken(turret);
        capture(state, owner, engineers, turret);
        if (at) for (let i = 0; i < at; i++) step(state);
        else until(state, () => turret.owner === owner);
        const resumed = restore(serialize(state));
        for (let i = 0; i < 60; i++) {
          step(state);
          step(resumed);
        }
        expect(hashState(resumed)).toBe(hashState(state));
      }
    },
  );
});
