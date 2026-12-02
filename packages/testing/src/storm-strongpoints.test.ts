import { describe, expect, it } from "vitest";
import { GARRISON, STORM_DAMAGE, tileCenter } from "@bac/content";
import type { GameState, PlayerId } from "@bac/shared";
import { createGame, spawnEntity, step, submitCommand } from "@bac/simulation";
import { resolveStorms } from "../../simulation/src/systems/storms";

const PLAYERS = [0, 1] as const;
/** Every caller × occupant owner pair, so friendly and enemy storms are covered. */
const PAIRS = PLAYERS.flatMap((caller) =>
  PLAYERS.map((occupant) => [caller, occupant] as const),
);

/** A cleared field with three of `occupant`'s soldiers inside the first strongpoint. */
function fixture(occupant: PlayerId) {
  const state = createGame(632);
  state.entities = state.entities.filter(
    (unit) => unit.kind === "headquarters",
  );
  state.map.terrain.fill(0);
  state.map.elevation!.fill(0);
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  const building = state.garrisons![0]!;
  const units = Array.from({ length: 3 }, (_, index) =>
    spawnEntity(state, "soldier", occupant, tileCenter(29 + index, 5)),
  );
  expect(
    submitCommand(state, {
      type: "enter-garrison",
      playerId: occupant,
      tick: state.tick,
      entityIds: units.map((unit) => unit.id),
      garrisonId: building.id,
    }),
  ).toEqual({ ok: true });
  step(state);
  expect(building.occupants).toHaveLength(3);
  expect(building.health).toBe(GARRISON.health);
  const centerX = Math.floor(building.x / 1000);
  const centerY = Math.floor(building.y / 1000);
  return { state, building, units, centerX, centerY };
}

/** Lands `caller`'s storm centred on (tileX, tileY) this tick. */
function storm(
  state: GameState,
  caller: PlayerId,
  tileX: number,
  tileY: number,
): void {
  state.storms.push({
    owner: caller,
    beaconId: 0,
    tileX,
    tileY,
    impactTick: state.tick,
  });
  resolveStorms(state);
  expect(state.storms).toEqual([]);
}

describe("Storms damage strongpoints", () => {
  it.each(PAIRS)(
    "a storm by player %i overlapping a strongpoint held by player %i lowers its health by STORM_DAMAGE",
    (caller, occupant) => {
      const { state, building, units, centerX, centerY } = fixture(occupant);
      // Overlaps only the strongpoint's edge column.
      storm(state, caller, centerX + GARRISON.halfTiles + 1, centerY);
      expect(building.health).toBe(GARRISON.health - STORM_DAMAGE);
      expect(building.occupants).toHaveLength(3);
      expect(units.every((unit) => unit.health === unit.maxHealth)).toBe(true);
    },
  );

  it.each(PAIRS)(
    "a storm by player %i covering many tiles of player %i's strongpoint hits it only once",
    (caller, occupant) => {
      const { state, building, centerX, centerY } = fixture(occupant);
      // Centred on the strongpoint: all nine of its tiles are in the square.
      storm(state, caller, centerX, centerY);
      expect(building.health).toBe(GARRISON.health - STORM_DAMAGE);
    },
  );

  it.each(PAIRS)(
    "a storm by player %i just outside player %i's strongpoint leaves it untouched",
    (caller, occupant) => {
      const { state, building, units, centerX, centerY } = fixture(occupant);
      storm(state, caller, centerX + GARRISON.halfTiles + 2, centerY);
      expect(building.health).toBe(GARRISON.health);
      expect(building.occupants).toHaveLength(3);
      expect(building.owner).toBe(occupant);
      expect(units.every((unit) => unit.health === unit.maxHealth)).toBe(true);
    },
  );

  it.each(PAIRS)(
    "a storm by player %i that brings player %i's strongpoint to 0 collapses it",
    (caller, occupant) => {
      const { state, building, units, centerX, centerY } = fixture(occupant);
      building.health = STORM_DAMAGE;
      const lost = [state.players[0].lost, state.players[1].lost];
      storm(state, caller, centerX, centerY);
      expect(building.health).toBe(0);
      expect(building.occupants).toEqual([]);
      expect(building.owner).toBeNull();
      expect(units.every((unit) => unit.health === 0)).toBe(true);
      expect(state.players[occupant].lost).toBe(lost[occupant]! + 3);
      expect(state.players[(1 - occupant) as PlayerId].lost).toBe(
        lost[1 - occupant]!,
      );
    },
  );

  it.each(PLAYERS)(
    "units in the square still take STORM_DAMAGE from player %i's storm",
    (caller) => {
      const { state, centerX, centerY } = fixture(0);
      const tileX = centerX + GARRISON.halfTiles + 3;
      const tank = spawnEntity(
        state,
        "tank",
        (1 - caller) as PlayerId,
        tileCenter(tileX, centerY),
      );
      expect(tank.maxHealth).toBeGreaterThan(STORM_DAMAGE);
      storm(state, caller, tileX, centerY);
      expect(tank.health).toBe(tank.maxHealth - STORM_DAMAGE);
    },
  );
});
