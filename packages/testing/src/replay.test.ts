import { describe, expect, it } from "vitest";
import {
  createGame,
  hashState,
  restore,
  serialize,
  submitCommand,
} from "@bac/simulation";
import { TILE } from "@bac/shared";
import { tileCenter } from "@bac/content";
import { advance } from "./index";
describe("replay scenarios", () => {
  it("replays identically and continues deterministically after snapshot restoration", () => {
    const first = createGame(55),
      second = createGame(55);
    const command = {
      type: "attack-move",
      playerId: 0,
      tick: 0,
      entityIds: [3, 4, 5],
      destination: tileCenter(19, 14),
    };
    submitCommand(first, command);
    submitCommand(second, command);
    advance(first, 1000, [1]);
    advance(second, 1000, [1]);
    expect(hashState(first)).toBe(hashState(second));
    const restored = restore(serialize(first));
    advance(first, 1200, [1]);
    advance(restored, 1200, [1]);
    expect(hashState(first)).toBe(hashState(restored));
  }, 30_000);

  it("continues an old snapshot with a live route and a weapon cooling down", () => {
    const current = createGame();
    const soldier = current.entities.find((e) => e.kind === "soldier")!;
    const headquarters = current.entities.find(
      (e) => e.kind === "headquarters",
    )!;
    const harvester = current.entities.find((e) => e.kind === "harvester")!;
    const destination = tileCenter(19, 14);
    expect(
      submitCommand(current, {
        type: "move",
        playerId: soldier.owner,
        tick: 0,
        entityIds: [soldier.id],
        destination,
      }).ok,
    ).toBe(true);
    advance(current, 1);
    expect(soldier.movement!.path.length).toBeGreaterThan(0);
    soldier.weapon!.nextAttack = current.tick + 6;
    expect(headquarters.movement).toBeUndefined();
    expect(headquarters.weapon).toBeUndefined();
    expect(harvester.movement).toBeDefined();
    expect(harvester.weapon).toBeUndefined();

    const legacy = {
      ...current,
      entities: current.entities.map(({ movement, weapon, ...entity }) => ({
        ...entity,
        path: movement?.path ?? [],
        pathGoal: movement?.pathGoal ?? "",
        blockedTicks: movement?.blockedTicks ?? 0,
        nextAttack: weapon?.nextAttack ?? 0,
      })),
    };
    const restored = restore(JSON.stringify(legacy));
    expect(restored).toEqual(current);
    advance(current, 80);
    advance(restored, 80);
    expect(restored).toEqual(current);
  });

  describe.each(["current", "legacy"] as const)(
    "%s movement routes",
    (format) => {
      it.each([
        ["null member", () => null],
        ["array member", () => []],
        ["missing x", () => ({ y: 500 })],
        ["non-number y", () => ({ x: 500, y: "500" })],
        ["fractional x", () => ({ x: 500.5, y: 500 })],
        ["negative y", () => ({ x: 500, y: -1 })],
        ["x beyond the map", (width: number) => ({ x: width * TILE, y: 500 })],
        [
          "y beyond the map",
          (_: number, height: number) => ({ x: 500, y: height * TILE }),
        ],
      ] as const)("rejects a %s", (_, badPoint) => {
        const state = createGame();
        const soldier = state.entities.find(
          (entity) => entity.kind === "soldier",
        )!;
        const { movement, ...piece } = soldier;
        const path = [
          tileCenter(11, 36),
          badPoint(state.map.width, state.map.height),
        ];
        const route = { ...movement!, path };
        const corrupted =
          format === "legacy"
            ? { ...piece, ...route }
            : { ...piece, movement: route };

        expect(() =>
          restore(
            JSON.stringify({
              ...state,
              entities: state.entities.map((entity) =>
                entity === soldier ? corrupted : entity,
              ),
            }),
          ),
        ).toThrow(
          `Invalid movement state for entity ${soldier.id} (soldier): path[1]`,
        );
      });
    },
  );
});
