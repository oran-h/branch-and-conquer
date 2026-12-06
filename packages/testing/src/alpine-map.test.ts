import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import {
  createGame,
  findPath,
  headquarters,
  restore,
  serialize,
  supplyDropSite,
  walkable,
} from "@bac/simulation";
import { TILE, type PlayerId, type Point } from "@bac/shared";
import { advance } from "./index";

function tileOf(p: Point): [number, number] {
  return [Math.floor(p.x / TILE), Math.floor(p.y / TILE)];
}

describe("Alpine Spring", () => {
  it("keeps expanded Verdant Divide as the default with its original opening", () => {
    const state = createGame();
    expect(serialize(state)).toBe(
      serialize(createGame(2026, "verdant-divide")),
    );
    expect([state.map.width, state.map.height]).toEqual([72, 48]);
    expect(state.map.terrain).toContain(2);
    expect(state.map.terrain).toContain(3);
    expect(state.map.cableCar).toBeUndefined();
    expect(headquarters(state, 0)).toMatchObject({
      ...tileCenter(8, 37),
      rally: tileCenter(12, 36),
    });
    expect(headquarters(state, 1)).toMatchObject({
      ...tileCenter(63, 10),
      rally: tileCenter(59, 11),
    });
  });

  it("gives both sides mirrored openings, reachable resources and a station", () => {
    const state = createGame(2026, "alpine-spring");
    const { height, width, terrain, cableCar, deposits } = state.map;
    expect([width, height]).toEqual([40, 28]);
    expect(terrain).toEqual([...terrain].reverse());
    expect(state.map.id).toBe("alpine-spring");
    expect(headquarters(state, 0)).toMatchObject(tileCenter(6, 20));
    expect(headquarters(state, 1)).toMatchObject(tileCenter(33, 7));
    expect(deposits[0]!.amount).toBe(deposits[1]!.amount);
    expect(deposits[2]!.amount).toBe(deposits[3]!.amount);
    expect(deposits[0]!.x + deposits[1]!.x).toBe(width * TILE);
    expect(deposits[0]!.y + deposits[1]!.y).toBe(height * TILE);
    expect(deposits[2]!.x + deposits[3]!.x).toBe(width * TILE);
    expect(deposits[2]!.y + deposits[3]!.y).toBe(height * TILE);
    for (const owner of [0, 1] as PlayerId[]) {
      const hq = headquarters(state, owner)!;
      const units = state.entities.filter(
        (unit) => unit.owner === owner && unit.kind !== "headquarters",
      );
      const collector = units.find((unit) => unit.kind === "harvester")!;
      const station = cableCar!.stations[owner];
      expect(units).toHaveLength(4);
      expect(units.every((unit) => walkable(state, ...tileOf(unit)))).toBe(
        true,
      );
      expect(walkable(state, ...tileOf(hq.rally))).toBe(true);
      const [x, y] = tileOf(station);
      expect(walkable(state, x, y)).toBe(true);
      expect(state.explored[owner][y * width + x]).toBe(1);
      const platform: Point[] = [];
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if (walkable(state, x + dx, y + dy))
            platform.push(tileCenter(x + dx, y + dy));
      expect(
        platform.filter((p) => findPath(state, station, p).length > 0).length,
      ).toBeGreaterThanOrEqual(4);
      expect(findPath(state, hq.rally, station).at(-1)).toEqual(station);
      const supply = deposits[owner]!;
      // The field's own tile is solid (#288): the path ends on an open tile
      // right beside it, which is within mining reach.
      const end = findPath(state, collector, supply).at(-1)!;
      expect(walkable(state, ...tileOf(end))).toBe(true);
      expect(Math.abs(end.x - supply.x)).toBeLessThanOrEqual(TILE);
      expect(Math.abs(end.y - supply.y)).toBeLessThanOrEqual(TILE);
    }
    advance(state, 800);
    expect(state.players[0].gathered).toBeGreaterThan(0);
    expect(state.players[0].gathered).toBe(state.players[1].gathered);
  });

  it.each(["north", "south"] as const)(
    "preserves an independent %s ground route around the impassable lake",
    (bank) => {
      const state = createGame(2026, "alpine-spring");
      expect(state.map.terrain[13 * state.map.width + 19]).toBe(2);
      expect(walkable(state, 19, 13)).toBe(false);
      for (let y = 0; y < state.map.height; y++)
        if (
          bank === "north"
            ? y >= state.map.height / 2
            : y < state.map.height / 2
        )
          state.map.terrain[y * state.map.width + 19] = 1;
      const start = headquarters(state, 0)!.rally;
      const end = headquarters(state, 1)!.rally;
      const path = findPath(state, start, end);
      expect(path.at(-1)).toEqual(end);
      expect(path.every((point) => walkable(state, ...tileOf(point)))).toBe(
        true,
      );
      const midpoint = path.find((point) => tileOf(point)[0] === 19)!;
      expect(
        bank === "north" ? tileOf(midpoint)[1] < 14 : tileOf(midpoint)[1] >= 14,
      ).toBe(true);
    },
  );

  it("places mirrored supply drops on walkable ground on Alpine Spring", () => {
    const state = createGame(2026, "alpine-spring");
    const { width, height } = state.map;
    const first = supplyDropSite(state.seed, 0, state.map);
    const mirror = supplyDropSite(state.seed + 1, 0, state.map);
    expect(first.tileX + mirror.tileX).toBe(width - 1);
    expect(first.tileY + mirror.tileY).toBe(height - 1);
    for (const site of [
      first,
      mirror,
      supplyDropSite(state.seed, 1, state.map),
    ])
      expect(walkable(state, site.tileX, site.tileY)).toBe(true);
  });

  it("retains the selected map and stations after saving and restoring", () => {
    const state = createGame(2026, "alpine-spring");
    const restored = restore(serialize(state));
    expect(restored.map).toEqual(state.map);
    advance(state, 120);
    advance(restored, 120);
    expect(serialize(restored)).toBe(serialize(state));
  });
});
