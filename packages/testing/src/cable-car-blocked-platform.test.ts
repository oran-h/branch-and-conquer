import { tileCenter } from "@bac/content";
import { TILE, type GameState, type PlayerId } from "@bac/shared";
import { describe, expect, it } from "vitest";
import {
  createGame,
  restore,
  serialize,
  spawnEntity,
  submitCommand,
} from "@bac/simulation";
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

function riders(state: GameState, count: number) {
  const kinds = ["soldier", "medic", "soldier", "shielded-sentinel"] as const;
  const spots = [
    tileCenter(10, 7),
    tileCenter(9, 7),
    tileCenter(10, 8),
    tileCenter(9, 8),
  ];
  const units = kinds
    .slice(0, count)
    .map((kind, i) => spawnEntity(state, kind, 0, spots[i]!));
  expect(
    submitCommand(state, {
      type: "board-cable-car",
      playerId: 0,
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
