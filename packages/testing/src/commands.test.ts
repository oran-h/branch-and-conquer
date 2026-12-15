import { describe, expect, it } from "vitest";
import { createGame, serialize, submitCommand } from "@bac/simulation";
import { step } from "@bac/simulation";
import { DEFINITIONS, tileCenter, validateDefinitions } from "@bac/content";
describe("commands scenarios", () => {
  it("applies overlapping same-tick orders in submission order", () => {
    const state = createGame();
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: 0,
        entityIds: [3],
        destination: tileCenter(14, 13),
      }).ok,
    ).toBe(true);
    expect(
      submitCommand(state, {
        type: "stop",
        playerId: 0,
        tick: 0,
        entityIds: [3],
      }).ok,
    ).toBe(true);
    const before = { x: state.entities[2]!.x, y: state.entities[2]!.y };
    step(state);
    expect(state.entities[2]!.order.type).toBe("idle");
    expect({ x: state.entities[2]!.x, y: state.entities[2]!.y }).toEqual(
      before,
    );
    expect(state.commands).toHaveLength(0);
  });
  it("rejects extra command fields and circular payloads without corrupting replay state", () => {
    const state = createGame(),
      before = serialize(state);
    const command: Record<string, unknown> = {
      type: "stop",
      playerId: 0,
      tick: 0,
      entityIds: [3],
    };
    command.extra = command;
    expect(submitCommand(state, command).ok).toBe(false);
    expect(serialize(state)).toBe(before);
  });

  it("rejects malformed, enemy, out-of-bounds, and unaffordable commands without mutation", () => {
    const state = createGame(),
      before = serialize(state);
    const invalid = [
      null,
      {},
      {
        type: "move",
        playerId: 0,
        tick: 0,
        entityIds: [8],
        destination: tileCenter(10, 10),
      },
      {
        type: "move",
        playerId: 0,
        tick: 0,
        entityIds: [3],
        destination: { x: NaN, y: 0 },
      },
      {
        type: "move",
        playerId: 0,
        tick: 0,
        entityIds: [3],
        destination: { x: -1, y: 0 },
      },
      { type: "attack", playerId: 0, tick: 0, entityIds: [2], targetId: 6 },
      {
        type: "produce",
        playerId: 0,
        tick: 0,
        headquartersId: 1,
        kind: "dragon",
      },
      { type: "stop", playerId: 2, tick: 0, entityIds: [3] },
      { type: "stop", playerId: 0, tick: -1, entityIds: [3] },
    ];
    for (const command of invalid)
      expect(submitCommand(state, command).ok).toBe(false);
    expect(serialize(state)).toBe(before);
    state.players[0].credits = 0;
    expect(
      submitCommand(state, {
        type: "produce",
        playerId: 0,
        tick: 0,
        headquartersId: 1,
        kind: "harvester",
      }).ok,
    ).toBe(false);
  });

  it("validates content weapon and movement invariants", () => {
    expect(() =>
      validateDefinitions({
        ...DEFINITIONS,
        soldier: {
          ...DEFINITIONS.soldier,
          weapon: { ...DEFINITIONS.soldier.weapon!, cooldown: 0 },
        },
      }),
    ).toThrow();
    expect(() =>
      validateDefinitions({
        ...DEFINITIONS,
        harvester: { ...DEFINITIONS.harvester, movement: { speed: -2 } },
      }),
    ).toThrow();
  });
});
