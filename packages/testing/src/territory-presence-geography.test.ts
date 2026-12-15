import { describe, expect, it } from "vitest";
import {
  TERRAIN_BRIDGE,
  TERRAIN_OPEN,
  TERRAIN_ROCK,
  TERRAIN_WATER,
  TERRITORY,
  tileCenter,
  type TerritoryRules,
} from "@bac/content";
import type { Entity, EntityKind, GameState, PlayerId } from "@bac/shared";
import {
  createGame,
  spawnEntity,
  territoryOwner,
  updateTerritory,
} from "@bac/simulation";

/**
 * #950: presence must follow land/bridge reachability inside the radius, not
 * a Euclidean disc through water or unclimbable elevation steps.
 */

const FLAT: TerritoryRules = { ...TERRITORY, distanceStrength: 0 };

function emptyField(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.map.terrain.fill(TERRAIN_OPEN);
  if (state.map.elevation) state.map.elevation.fill(0);
  state.explored[0]!.fill(1);
  state.explored[1]!.fill(1);
  state.territory = {
    owner: Array(state.map.width * state.map.height).fill(-1),
    progress: Array(state.map.width * state.map.height).fill(0),
  };
  return state;
}

function passive(
  state: GameState,
  kind: EntityKind,
  owner: PlayerId,
  tileX: number,
  tileY: number,
): Entity {
  const entity = spawnEntity(state, kind, owner, tileCenter(tileX, tileY));
  if (entity.weapon) entity.weapon.nextAttack = Number.MAX_SAFE_INTEGER;
  entity.order = { type: "idle" };
  return entity;
}

const at = (state: GameState, x: number, y: number) => y * state.map.width + x;

describe("territory presence geography (#950)", () => {
  for (const owner of [0, 1] as const) {
    it(`does not push presence across open water (owner ${owner})`, () => {
      const state = emptyField();
      const { width, terrain } = state.map;
      // Horizontal river: south bank y=20, water y=21, north bank y=22.
      for (let x = 0; x < width; x++) terrain[21 * width + x] = TERRAIN_WATER;
      const south = { x: 24, y: 20 };
      const north = { x: 24, y: 22 };
      // Euclidean distance is 2 tiles (< infantry radius 3).
      passive(state, "soldier", owner, south.x, south.y);
      for (let i = 0; i < 5; i++) updateTerritory(state, FLAT);
      expect(state.territory!.progress[at(state, north.x, north.y)]).toBe(0);
      expect(territoryOwner(state, north.x, north.y)).toBeNull();
      // Same bank still receives presence (may already have flipped).
      expect(
        territoryOwner(state, south.x + 1, south.y) === owner ||
          (state.territory!.progress[at(state, south.x + 1, south.y)] ?? 0) > 0,
      ).toBe(true);
    });

    it(`pushes presence across a legal bridge (owner ${owner})`, () => {
      const state = emptyField();
      const { width, terrain } = state.map;
      for (let x = 0; x < width; x++) terrain[21 * width + x] = TERRAIN_WATER;
      terrain[21 * width + 24] = TERRAIN_BRIDGE;
      passive(state, "soldier", owner, 24, 20);
      const updates = Math.ceil(FLAT.neutralThreshold / FLAT.baseRate) + 2;
      for (let i = 0; i < updates; i++) updateTerritory(state, FLAT);
      expect(territoryOwner(state, 24, 21)).toBe(owner);
      expect(
        territoryOwner(state, 24, 22) === owner ||
          (state.territory!.progress[at(state, 24, 22)] ?? 0) > 0,
      ).toBe(true);
    });

    it(`does not push presence over an unclimbable cliff (owner ${owner})`, () => {
      const state = emptyField();
      const { width, elevation } = state.map;
      expect(elevation).toBeDefined();
      // Low ground y=20, high ground y=21 with step 2 and no ramp.
      for (let x = 0; x < width; x++) {
        elevation![20 * width + x] = 0;
        elevation![21 * width + x] = 2;
      }
      passive(state, "soldier", owner, 24, 20);
      for (let i = 0; i < 5; i++) updateTerritory(state, FLAT);
      expect(state.territory!.progress[at(state, 24, 21)]).toBe(0);
      expect(territoryOwner(state, 24, 21)).toBeNull();
      expect(
        territoryOwner(state, 25, 20) === owner ||
          (state.territory!.progress[at(state, 25, 20)] ?? 0) > 0,
      ).toBe(true);
    });
  }

  it("rock still blocks ownership and presence routes around it", () => {
    const state = emptyField();
    const { width, terrain } = state.map;
    // Rock wall with a one-tile gap: presence goes through the gap only.
    for (let x = 0; x < width; x++) terrain[21 * width + x] = TERRAIN_ROCK;
    terrain[21 * width + 24] = TERRAIN_OPEN;
    passive(state, "soldier", 0, 24, 20);
    for (let i = 0; i < 5; i++) updateTerritory(state, FLAT);
    expect(state.territory!.owner[at(state, 30, 21)]).toBe(-1);
    expect(
      territoryOwner(state, 24, 22) === 0 ||
        (state.territory!.progress[at(state, 24, 22)] ?? 0) > 0,
    ).toBe(true);
    expect(state.territory!.progress[at(state, 30, 22)]).toBe(0);
    expect(territoryOwner(state, 30, 22)).toBeNull();
  });
});
