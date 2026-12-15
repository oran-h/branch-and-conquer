import { beforeEach, describe, expect, it } from "vitest";
import {
  MAX_TACTICAL_MARKERS,
  TacticalMarkers,
} from "../../apps/web/src/game/tactical-markers";
import { TILE } from "../../packages/shared/src/index";

describe("personal tactical markers", () => {
  let markers: TacticalMarkers;
  const map = { width: 40, height: 28 };

  beforeEach(() => {
    markers = new TacticalMarkers();
  });

  it("places a marker only after placement is activated", () => {
    expect(markers.place({ x: 500, y: 600 }, map)).toBeNull();

    expect(markers.togglePlacement()).toBe(true);
    expect(markers.isPlacing).toBe(true);

    expect(markers.place({ x: 500, y: 600 }, map)).toEqual({
      id: 1,
      slot: 1,
      x: 500,
      y: 600,
    });

    expect(markers.isPlacing).toBe(false);
    expect(markers.place({ x: 700, y: 800 }, map)).toBeNull();
    expect(markers.markers).toHaveLength(1);
  });

  it("limits the player to five markers", () => {
    for (let i = 0; i < MAX_TACTICAL_MARKERS; i++) {
      expect(markers.togglePlacement()).toBe(true);
      expect(markers.place({ x: 100 + i, y: 200 }, map)).not.toBeNull();
    }

    expect(markers.isFull).toBe(true);
    expect(markers.togglePlacement()).toBe(false);
    expect(markers.markers).toHaveLength(MAX_TACTICAL_MARKERS);
  });

  it("rejects points outside the map without losing placement mode", () => {
    markers.togglePlacement();

    for (const point of [
      { x: -1, y: 100 },
      { x: 100, y: -1 },
      { x: map.width * TILE, y: 100 },
      { x: 100, y: map.height * TILE },
      { x: Number.NaN, y: 100 },
    ]) {
      expect(markers.place(point, map)).toBeNull();
      expect(markers.isPlacing).toBe(true);
    }

    expect(markers.place({ x: 100, y: 100 }, map)).not.toBeNull();
  });

  it("removes individual markers without changing other IDs", () => {
    markers.togglePlacement();
    markers.place({ x: 100, y: 100 }, map);

    markers.togglePlacement();
    markers.place({ x: 200, y: 200 }, map);

    expect(markers.remove(1)).toBe(true);
    expect(markers.markers).toEqual([{ id: 2, slot: 2, x: 200, y: 200 }]);
    expect(markers.remove(999)).toBe(false);

    markers.togglePlacement();
    markers.place({ x: 300, y: 300 }, map);
    expect(markers.markers.map((marker) => marker.id)).toEqual([2, 3]);
    expect(markers.markers.map((marker) => marker.slot)).toEqual([2, 1]);
  });

  it("keeps surviving flag numbers stable and reuses the lowest free slot", () => {
    const placeAt = (x: number, y: number) => {
      expect(markers.togglePlacement()).toBe(true);
      return markers.place({ x, y }, map)!;
    };

    const first = placeAt(100, 100);
    const second = placeAt(200, 200);
    const third = placeAt(300, 300);
    expect([first.slot, second.slot, third.slot]).toEqual([1, 2, 3]);

    expect(markers.remove(first.id)).toBe(true);
    expect(markers.markers.map((m) => [m.id, m.slot])).toEqual([
      [second.id, 2],
      [third.id, 3],
    ]);

    const reused = placeAt(400, 400);
    expect(reused.slot).toBe(1);
    expect(markers.markers.map((m) => [m.id, m.slot])).toEqual([
      [second.id, 2],
      [third.id, 3],
      [reused.id, 1],
    ]);

    const fourth = placeAt(500, 500);
    const fifth = placeAt(600, 600);
    expect([fourth.slot, fifth.slot]).toEqual([4, 5]);
    expect(markers.isFull).toBe(true);

    expect(markers.remove(fourth.id)).toBe(true);
    expect(markers.remove(second.id)).toBe(true);
    expect(placeAt(700, 700).slot).toBe(2);
    expect(placeAt(800, 800).slot).toBe(4);
    expect(markers.isFull).toBe(true);
  });

  it("cancels placement without creating a marker", () => {
    markers.togglePlacement();
    markers.cancelPlacement();

    expect(markers.isPlacing).toBe(false);
    expect(markers.markers).toHaveLength(0);
  });

  it("clears markers and placement mode on match reset", () => {
    markers.togglePlacement();
    markers.place({ x: 100, y: 100 }, map);
    const previousRevision = markers.revision;

    markers.togglePlacement();
    markers.reset();

    expect(markers.markers).toEqual([]);
    expect(markers.isPlacing).toBe(false);
    expect(markers.revision).toBeGreaterThan(previousRevision);

    markers.togglePlacement();
    expect(markers.place({ x: 200, y: 200 }, map)).toMatchObject({
      id: 1,
      slot: 1,
    });
  });
});
