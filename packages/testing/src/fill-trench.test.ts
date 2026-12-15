import { describe, expect, it } from "vitest";
import { TRENCH_COST, TRENCH_LIMIT, tileCenter } from "@bac/content";
import {
  createGame,
  isEntrenched,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  validateFillTrench,
  trenchReadiness,
} from "@bac/simulation";

const setup = (owner: 0 | 1) => {
  const state = createGame();
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  const sentinel = spawnEntity(state, "soldier", owner, tileCenter(12, 13));
  const infantry = spawnEntity(state, "medic", owner, tileCenter(13, 13));
  state.trenches.push({ owner, tileX: 13, tileY: 13 });
  return { state, sentinel, infantry };
};

describe("fill friendly trenches", () => {
  it.each([0, 1] as const)(
    "refunds once and removes cover for player %i, including after snapshot",
    (owner) => {
      const { state, sentinel, infantry } = setup(owner);
      const command = {
        type: "fill-trench" as const,
        playerId: owner,
        tick: state.tick,
        sentinelId: sentinel.id,
        tileX: 13,
        tileY: 13,
      };
      const before = state.players[owner].credits;
      expect(isEntrenched(state, infantry)).toBe(true);
      expect(submitCommand(state, command)).toEqual({ ok: true });
      expect(submitCommand(state, command).ok).toBe(false);
      const restored = restore(serialize(state));
      step(state);
      step(restored);
      expect(state.trenches).toHaveLength(0);
      expect(state.players[owner].credits).toBe(
        before + Math.floor(TRENCH_COST / 2),
      );
      expect(isEntrenched(state, infantry)).toBe(false);
      expect(restored).toEqual(state);
      expect(submitCommand(state, { ...command, tick: state.tick }).ok).toBe(
        false,
      );
      expect(state.players[owner].credits).toBe(
        before + Math.floor(TRENCH_COST / 2),
      );
    },
  );
  it("frees a slot at the active limit and ignores an order whose unit moved away", () => {
    const { state, sentinel } = setup(0);
    for (let x = 20; state.trenches.length < TRENCH_LIMIT; x++)
      state.trenches.push({ owner: 0, tileX: x, tileY: 13 });
    expect(trenchReadiness(state, 0, sentinel.id).ok).toBe(false);
    const command = {
      type: "fill-trench" as const,
      playerId: 0 as const,
      tick: state.tick,
      sentinelId: sentinel.id,
      tileX: 13,
      tileY: 13,
    };
    expect(submitCommand(state, command).ok).toBe(true);
    const before = state.players[0].credits;
    sentinel.x = tileCenter(8, 13).x;
    step(state);
    expect(state.trenches).toHaveLength(TRENCH_LIMIT);
    expect(state.players[0].credits).toBe(before);
    sentinel.x = tileCenter(12, 13).x;
    expect(submitCommand(state, { ...command, tick: state.tick }).ok).toBe(
      true,
    );
    step(state);
    expect(state.trenches).toHaveLength(TRENCH_LIMIT - 1);
    expect(trenchReadiness(state, 0, sentinel.id).ok).toBe(true);
  });

  it("rejects enemy, missing, distant and invalid targets without a refund", () => {
    const { state, sentinel } = setup(0);
    const before = state.players[0].credits;
    expect(validateFillTrench(state, 1, sentinel.id, 13, 13).ok).toBe(false);
    expect(validateFillTrench(state, 0, sentinel.id, 99, 99).ok).toBe(false);
    expect(validateFillTrench(state, 0, sentinel.id, 13.5, 13).ok).toBe(false);
    sentinel.x = tileCenter(8, 13).x;
    expect(validateFillTrench(state, 0, sentinel.id, 13, 13).ok).toBe(false);
    expect(state.players[0].credits).toBe(before);
    expect(state.trenches).toHaveLength(1);
  });

  it("rejects an adjacent enemy trench and an empty in-bounds tile", () => {
    const { state, sentinel } = setup(0);
    state.trenches = [{ owner: 1, tileX: 13, tileY: 13 }];
    const before = state.players[0].credits;
    const command = {
      type: "fill-trench" as const,
      playerId: 0 as const,
      tick: state.tick,
      sentinelId: sentinel.id,
      tileX: 13,
      tileY: 13,
    };
    expect(validateFillTrench(state, 0, sentinel.id, 13, 13).ok).toBe(false);
    expect(submitCommand(state, command).ok).toBe(false);
    expect(validateFillTrench(state, 0, sentinel.id, 12, 12).ok).toBe(false);
    expect(submitCommand(state, { ...command, tileX: 12, tileY: 12 }).ok).toBe(
      false,
    );
    step(state);
    expect(state.players[0].credits).toBe(before);
    expect(state.trenches).toEqual([{ owner: 1, tileX: 13, tileY: 13 }]);
  });
});
