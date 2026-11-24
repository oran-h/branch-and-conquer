import { describe, expect, it } from "vitest";
import {
  createGame,
  hashState,
  headquarters,
  restore,
  serialize,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE } from "@bac/shared";
import { DEFINITIONS, tileCenter } from "@bac/content";
import { advance } from "./index";

const rally = (destination: unknown, extra: Record<string, unknown> = {}) => ({
  type: "set-rally",
  playerId: 0,
  tick: 0,
  headquartersId: 1,
  destination,
  ...extra,
});

describe("headquarters rally point", () => {
  it("moves the rally point and sends newly produced Sentinels there", () => {
    const state = createGame();
    const target = tileCenter(14, 22);
    expect(submitCommand(state, rally(target))).toEqual({ ok: true });
    step(state);
    expect(headquarters(state, 0)!.rally).toEqual(target);

    expect(
      submitCommand(state, {
        type: "produce",
        playerId: 0,
        tick: state.tick,
        headquartersId: 1,
        kind: "soldier",
      }).ok,
    ).toBe(true);
    const before = new Set(state.entities.map((e) => e.id));
    for (let i = 0; i <= DEFINITIONS.soldier.buildTicks + 1; i++) step(state);
    const produced = state.entities.find((e) => !before.has(e.id));
    expect(produced?.kind).toBe("soldier");
    expect(produced?.order).toMatchObject({
      type: "attack-move",
      destination: target,
    });
  });

  it("applies the latest of several same-tick rally commands", () => {
    const state = createGame();
    submitCommand(state, rally(tileCenter(12, 8)));
    submitCommand(state, rally(tileCenter(10, 20)));
    step(state);
    expect(headquarters(state, 0)!.rally).toEqual(tileCenter(10, 20));
  });

  it("rejects invalid rally commands without changing state", () => {
    const state = createGame(),
      before = serialize(state);
    const invalid = [
      // Enemy headquarters, a unit, and a missing entity.
      rally(tileCenter(12, 8), { headquartersId: 6 }),
      rally(tileCenter(12, 8), { headquartersId: 3 }),
      rally(tileCenter(12, 8), { headquartersId: 999 }),
      // Another player's command for our headquarters.
      rally(tileCenter(12, 8), { playerId: 1 }),
      // Outside the battlefield, fractional, missing, or malformed.
      rally({ x: -1, y: 100 }),
      rally({ x: state.map.width * TILE, y: 100 }),
      rally({ x: 100.5, y: 100 }),
      rally({ x: NaN, y: 100 }),
      rally(undefined),
      rally("14,22"),
      // Rock and the headquarters footprint are not walkable.
      rally(tileCenter(8, 3)),
      rally(tileCenter(8, 37)),
      // Unexpected fields.
      rally(tileCenter(12, 8), { entityIds: [3] }),
    ];
    for (const command of invalid)
      expect(submitCommand(state, command).ok).toBe(false);
    expect(serialize(state)).toBe(before);
  });

  it("does not let a player move the opponent's rally point", () => {
    const state = createGame();
    const enemyRally = { ...headquarters(state, 1)!.rally };
    expect(
      submitCommand(state, rally(tileCenter(30, 10), { headquartersId: 6 })).ok,
    ).toBe(false);
    step(state);
    expect(headquarters(state, 1)!.rally).toEqual(enemyRally);
  });

  it("replays rally commands deterministically and survives snapshots", () => {
    const first = createGame(77),
      second = createGame(77);
    for (const state of [first, second]) {
      state.players[0].credits = 2000;
      submitCommand(state, rally(tileCenter(15, 20)));
      submitCommand(state, {
        type: "produce",
        playerId: 0,
        tick: 0,
        headquartersId: 1,
        kind: "soldier",
      });
    }
    advance(first, 600, [1]);
    advance(second, 600, [1]);
    expect(hashState(first)).toBe(hashState(second));
    const restored = restore(serialize(first));
    expect(headquarters(restored, 0)!.rally).toEqual(tileCenter(15, 20));
    advance(first, 400, [1]);
    advance(restored, 400, [1]);
    expect(hashState(first)).toBe(hashState(restored));
  });
});
