import { describe, expect, it } from "vitest";
import {
  BATTLEFIELDS,
  tileCenter,
  TERRAIN_ROCK,
  TERRAIN_WATER,
} from "@bac/content";
import { TILE } from "@bac/shared";
import type { PlayerId } from "@bac/shared";
import {
  createGame,
  distance,
  findPath,
  hashState,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  walkable,
} from "@bac/simulation";
import { advance } from "./index";

describe("Copper Spring", () => {
  it("mirrors access, preserves the map in snapshots, and keeps Verdant Divide as the default", () => {
    expect(createGame()).toEqual(createGame(2026, "verdant-divide"));
    const state = createGame(2026, "copper-spring");
    const { map } = state;
    expect(map.id).toBe("copper-spring");
    expect(map.terrain).toEqual([...map.terrain].reverse());
    const [blue, red] = BATTLEFIELDS["copper-spring"].headquarters;
    for (const [owner, [x, y]] of [
      [0, blue],
      [1, red],
    ] as const) {
      const hq = headquarters(state, owner);
      expect(hq).toMatchObject(tileCenter(x, y));
      const harvester = state.entities.find(
        (e) => e.kind === "harvester" && e.owner === owner,
      )!;
      const field = map.deposits[owner]!;
      expect(distance(harvester, field)).toBe(2000);
      // The field's own tile is solid (#288): the path ends on an open tile
      // right beside it, which is within mining reach.
      const end = findPath(state, harvester, field).at(-1)!;
      expect(walkable(state, end.x / TILE - 0.5, end.y / TILE - 0.5)).toBe(
        true,
      );
      expect(Math.abs(end.x - field.x)).toBeLessThanOrEqual(TILE);
      expect(Math.abs(end.y - field.y)).toBeLessThanOrEqual(TILE);
    }
    const restored = restore(serialize(state));
    expect(restored.map.id).toBe("copper-spring");
    advance(state, 120, [1]);
    advance(restored, 120, [1]);
    expect(hashState(restored)).toBe(hashState(state));
  });

  it("routes around deep water on either side and rejects cliff tiles", () => {
    const state = createGame(2026, "copper-spring");
    const { map } = state;
    expect(map.terrain[13 * map.width + 19]).toBe(TERRAIN_WATER);
    expect(map.terrain[9 * map.width + 15]).toBe(TERRAIN_ROCK);
    expect(walkable(state, 19, 13)).toBe(false);
    expect(walkable(state, 15, 9)).toBe(false);
    expect(findPath(state, tileCenter(9, 10), tileCenter(30, 10))).toHaveLength(
      21,
    );
    expect(findPath(state, tileCenter(30, 17), tileCenter(9, 17))).toHaveLength(
      21,
    );
  });

  it.each([0, 1] as const)(
    "moves a mixed squad up and back down the ramp for player %i",
    (owner: PlayerId) => {
      const state = createGame(2026, "copper-spring");
      state.entities = state.entities.filter(
        (entity) => entity.kind === "headquarters",
      );
      const { width, height } = state.map;
      const point = (x: number, y: number) =>
        owner === 0
          ? tileCenter(x, y)
          : tileCenter(width - 1 - x, height - 1 - y);
      const units = [
        spawnEntity(state, "soldier", owner, point(7, 4)),
        spawnEntity(state, "tank", owner, point(7, 6)),
      ];
      for (const destination of [point(14, 5), point(7, 5)]) {
        expect(
          submitCommand(state, {
            type: "move",
            playerId: owner,
            tick: state.tick,
            entityIds: units.map(({ id }) => id),
            destination,
          }).ok,
        ).toBe(true);
        const crossing = new Set<number>();
        for (let i = 0; i < 220; i++) {
          step(state);
          for (const unit of units) {
            const x = Math.floor(unit.x / TILE);
            const y = Math.floor(unit.y / TILE);
            expect(walkable(state, x, y)).toBe(true);
            if (x === (owner === 0 ? 9 : width - 10)) {
              expect(owner === 0 ? y : height - 1 - y).toBeGreaterThanOrEqual(
                4,
              );
              expect(owner === 0 ? y : height - 1 - y).toBeLessThanOrEqual(6);
              crossing.add(unit.id);
            }
          }
        }
        expect(crossing.size).toBe(units.length);
        for (const unit of units) {
          expect(distance(unit, destination)).toBeLessThan(TILE);
          expect(unit.order.type).toBe("idle");
        }
      }
    },
  );

  it("uses ordinary combat rules on the plateau", () => {
    const state = createGame(2026, "copper-spring");
    const sentinel = spawnEntity(state, "soldier", 0, tileCenter(13, 5));
    const tank = spawnEntity(state, "tank", 1, tileCenter(15, 5));
    const before = [sentinel.health, tank.health];
    advance(state, 60);
    expect(sentinel.health).toBeLessThan(before[0]!);
    expect(tank.health).toBeLessThan(before[1]!);
  });
});
