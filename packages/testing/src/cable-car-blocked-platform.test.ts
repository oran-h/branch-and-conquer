import { DEFINITIONS, tileCenter } from "@bac/content";
import { TERRAIN_ROCK, TILE, type GameState, type PlayerId } from "@bac/shared";
import { describe, expect, it } from "vitest";
import {
  createGame,
  distance,
  restore,
  serialize,
  spawnEntity,
  submitCommand,
} from "@bac/simulation";
import { ARRIVAL_DISTANCE } from "../../simulation/src/systems/movement";
import { advance } from "./index";

const stations = [tileCenter(10, 7), tileCenter(28, 8)] as const;
// Station 1's platform tiles that are not cliff in this fixture.
const LANDING = [
  [28, 7],
  [28, 8],
  [28, 9],
  [29, 7],
  [29, 8],
  [29, 9],
] as const;

function fixture() {
  const state = createGame();
  state.garrisons = [];
  state.entities = state.entities.filter(
    (unit) => unit.kind === "headquarters",
  );
  state.map.terrain.fill(0);
  state.map.cableCar = { stations: [...stations] };
  for (let y = 6; y <= 9; y++)
    for (let x = 11; x <= 27; x++)
      state.map.terrain[y * state.map.width + x] = 2;
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  return state;
}

function riders(state: GameState, count: number, owner: PlayerId = 0) {
  const kinds = ["soldier", "medic", "soldier", "shielded-sentinel"] as const;
  const spots = [
    tileCenter(10, 7),
    tileCenter(9, 7),
    tileCenter(10, 8),
    tileCenter(9, 8),
  ];
  const units = kinds
    .slice(0, count)
    .map((kind, i) => spawnEntity(state, kind, owner, spots[i]!));
  expect(
    submitCommand(state, {
      type: "board-cable-car",
      playerId: owner,
      tick: state.tick,
      station: 0,
      entityIds: units.map((unit) => unit.id),
    }).ok,
  ).toBe(true);
  return units;
}

function trenches(
  state: GameState,
  owner: PlayerId,
  tiles: readonly (readonly [number, number])[],
) {
  for (const [tileX, tileY] of tiles)
    state.trenches.push({ owner, tileX, tileY });
}

const onSurface = (state: GameState, id: number) =>
  state.entities.some((unit) => unit.id === id);

describe("cable car landing on a blocked platform (#827)", () => {
  it("lets the riders who fit get off and lands the rest once a tile frees up", () => {
    const state = fixture();
    trenches(state, 1, LANDING.slice(0, 3));
    const units = riders(state, 4);
    advance(state, 200);
    const landed = units.filter((unit) => onSurface(state, unit.id));
    expect(landed).toHaveLength(3);
    expect(state.cableCar?.journey?.passengers).toHaveLength(1);
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: state.tick,
        entityIds: [landed[0]!.id],
        destination: tileCenter(33, 8),
      }).ok,
    ).toBe(true);
    advance(state, 60);
    expect(units.every((unit) => onSurface(state, unit.id))).toBe(true);
    expect(state.cableCar?.journey).toBeUndefined();
    expect(state.cableCar?.station).toBe(1);
  });

  it("lets infantry step into their own trenches on the platform", () => {
    const state = fixture();
    trenches(state, 0, LANDING);
    const units = riders(state, 4);
    advance(state, 200);
    expect(units.every((unit) => onSurface(state, unit.id))).toBe(true);
    expect(units.every((unit) => unit.x >= 28 * TILE)).toBe(true);
    expect(state.cableCar?.journey).toBeUndefined();
  });

  it("brings riders back when the whole landing platform is sealed", () => {
    const state = fixture();
    trenches(state, 1, LANDING);
    const units = riders(state, 4);
    advance(state, 140);
    expect(state.cableCar?.journey).toBeDefined();
    const copy = restore(serialize(state));
    advance(state, 300);
    advance(copy, 300);
    expect(serialize(copy)).toBe(serialize(state));
    expect(units.every((unit) => onSurface(state, unit.id))).toBe(true);
    expect(units.every((unit) => unit.x < 12 * TILE)).toBe(true);
    expect(state.cableCar?.journey).toBeUndefined();
    expect(state.cableCar?.station).toBe(0);
  });
});

describe("cable car with both platforms sealed (#827)", () => {
  /** Rock on every open tile of station 0's platform. */
  function sealStationZero(state: GameState) {
    const { width } = state.map;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const i = (7 + dy) * width + 10 + dx;
        if (state.map.terrain[i] === 0) state.map.terrain[i] = TERRAIN_ROCK;
      }
  }

  it("lets every rider off near the station it reached instead of bouncing", () => {
    const state = fixture();
    const units = riders(state, 4);
    for (let i = 0; i < 200 && !state.cableCar?.journey; i++) advance(state, 1);
    expect(state.cableCar?.journey?.passengers).toHaveLength(4);
    // Seal both ends while the riders are aboard.
    sealStationZero(state);
    trenches(state, 1, LANDING);
    advance(state, 20);
    const copy = restore(serialize(state));
    advance(state, 400);
    advance(copy, 400);
    expect(serialize(copy)).toBe(serialize(state));
    expect(state.cableCar?.journey).toBeUndefined();
    expect(state.cableCar?.station).toBe(1);
    expect(units.every((unit) => onSurface(state, unit.id))).toBe(true);
    // Each on its own tile, just outside station 1's sealed platform.
    const tiles = units.map(
      (unit) => `${Math.floor(unit.x / TILE)},${Math.floor(unit.y / TILE)}`,
    );
    expect(new Set(tiles).size).toBe(4);
    for (const unit of units) {
      const ring = Math.max(
        Math.abs(Math.floor(unit.x / TILE) - 28),
        Math.abs(Math.floor(unit.y / TILE) - 8),
      );
      expect(ring).toBeGreaterThanOrEqual(2);
      expect(ring).toBeLessThanOrEqual(3);
    }
    // And they take orders again.
    expect(
      submitCommand(state, {
        type: "stop",
        playerId: 0,
        tick: state.tick,
        entityIds: units.map((unit) => unit.id),
      }).ok,
    ).toBe(true);
  });

  it("still takes riders back when only the far platform is sealed", () => {
    const state = fixture();
    trenches(state, 1, LANDING);
    const units = riders(state, 2);
    advance(state, 400);
    expect(state.cableCar?.journey).toBeUndefined();
    expect(state.cableCar?.station).toBe(0);
    expect(units.every((unit) => unit.x < 12 * TILE)).toBe(true);
  });

  // The first tile the fallback search tries, mirrored for player 1 (#343).
  const FIRST_FALLBACK = [tileCenter(28, 6), tileCenter(30, 10)] as const;

  it.each([0, 1] as const)(
    "lets player %i's rider off clear of a unit holding near the first fallback tile",
    (owner) => {
      for (const offset of [0, 100]) {
        const state = fixture();
        const blocker = spawnEntity(state, "shielded-sentinel", owner, {
          x: FIRST_FALLBACK[owner].x + offset,
          y: FIRST_FALLBACK[owner].y,
        });
        expect(
          submitCommand(state, {
            type: "hold-position",
            playerId: owner,
            tick: state.tick,
            entityIds: [blocker.id],
          }).ok,
        ).toBe(true);
        const at = { x: blocker.x, y: blocker.y };
        const [rider] = riders(state, 1, owner);
        for (let i = 0; i < 200 && !state.cableCar?.journey; i++)
          advance(state, 1);
        expect(state.cableCar?.journey?.passengers).toHaveLength(1);
        sealStationZero(state);
        // The other player's trenches, so the rider can't step into them.
        trenches(state, owner === 0 ? 1 : 0, LANDING);
        advance(state, 400);
        expect(state.cableCar?.journey).toBeUndefined();
        expect(state.cableCar?.station).toBe(1);
        expect(onSurface(state, rider!.id)).toBe(true);
        expect({ x: blocker.x, y: blocker.y }).toEqual(at);
        expect(distance(rider!, blocker)).toBeGreaterThanOrEqual(
          DEFINITIONS[blocker.kind].radius +
            DEFINITIONS[rider!.kind].radius +
            ARRIVAL_DISTANCE,
        );
        // On another tile than the one the blocker holds.
        expect(
          tileCenter(Math.floor(rider!.x / TILE), Math.floor(rider!.y / TILE)),
        ).not.toEqual(FIRST_FALLBACK[owner]);
      }
    },
  );
});
