import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  REPAIR_STATIONS,
  TERRAIN_OPEN,
  TERRAIN_WATER,
  repairStationAmount,
  tileCenter,
  validateRepairStations,
} from "@bac/content";
import {
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
} from "@bac/simulation";
import {
  TILE,
  type Entity,
  type EntityKind,
  type GameState,
  type PlayerId,
} from "@bac/shared";

const PORT_REPAIR = REPAIR_STATIONS.port!;
const PULSE = PORT_REPAIR.intervalTicks;

/** Verdant Divide with only the headquarters left. */
function field(): GameState {
  const state = createGame(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

const terrainAt = (state: GameState, x: number, y: number) =>
  state.map.terrain[y * state.map.width + x];

/** Open land tiles that touch water, scanned in a fixed order. */
function banks(state: GameState): { x: number; y: number }[] {
  const { width, height } = state.map;
  const found: { x: number; y: number }[] = [];
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++)
      if (
        terrainAt(state, x, y) === TERRAIN_OPEN &&
        [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].some(
          ([dx, dy]) => terrainAt(state, x + dx!, y + dy!) === TERRAIN_WATER,
        )
      )
        found.push({ x, y });
  return found;
}

/** Tiles of `terrain` whose centre lies between `min` and `max` from `from`. */
function tilesAround(
  state: GameState,
  from: Entity,
  terrain: number,
  min: number,
  max: number,
): { x: number; y: number }[] {
  const { width, height } = state.map;
  const found: { x: number; y: number; d: number }[] = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (terrainAt(state, x, y) !== terrain) continue;
      const centre = tileCenter(x, y);
      const d = Math.hypot(centre.x - from.x, centre.y - from.y);
      if (d >= min && d <= max) found.push({ x, y, d });
    }
  return found.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
}

/** A finished Port of `owner` on the first river bank of the map. */
function finishedPort(state: GameState, owner: PlayerId = 0): Entity {
  const site = banks(state)[0]!;
  const port = spawnEntity(state, "port", owner, tileCenter(site.x, site.y));
  port.construction = 0;
  return port;
}

/** An idle unit on the `index`-th tile of `terrain` within `max` of `port`. */
function near(
  state: GameState,
  port: Entity,
  kind: EntityKind,
  options: {
    owner?: PlayerId;
    index?: number;
    terrain?: number;
    min?: number;
    max?: number;
  } = {},
): Entity {
  const {
    owner = 0,
    index = 0,
    terrain = TERRAIN_WATER,
    min = 0,
    max = PORT_REPAIR.radius,
  } = options;
  const tile = tilesAround(state, port, terrain, min, max)[index]!;
  const unit = spawnEntity(state, kind, owner, tileCenter(tile.x, tile.y));
  unit.order = { type: "idle" };
  return unit;
}

function wound(unit: Entity, missing: number): Entity {
  unit.health = unit.maxHealth - missing;
  return unit;
}

/** Steps to the start of the next repair pulse. */
function alignToPulse(state: GameState): void {
  while (state.tick % PULSE !== 0) step(state);
}

/** Runs `pulses` whole repair rhythms from a pulse tick. */
function runPulses(state: GameState, pulses: number): void {
  for (let i = 0; i < pulses * PULSE; i++) step(state);
}

const perPulse = (kind: EntityKind) =>
  repairStationAmount(PORT_REPAIR, DEFINITIONS[kind].health);

describe("Ports repair nearby ships (#743)", () => {
  it("restores a share of a damaged Gunboat's health every second, for free, and never past full", () => {
    const state = field();
    const port = finishedPort(state);
    const boat = wound(near(state, port, "gunboat"), 100);
    const credits = state.players[0].credits;
    alignToPulse(state);
    expect(perPulse("gunboat")).toBe(8);
    runPulses(state, 1);
    expect(boat.health).toBe(boat.maxHealth - 100 + 8);
    runPulses(state, 2);
    expect(boat.health).toBe(boat.maxHealth - 100 + 24);
    // Twelve more pulses would restore 96 more; the hull stops at full.
    runPulses(state, 12);
    expect(boat.health).toBe(boat.maxHealth);
    expect(state.players[0].credits).toBe(credits);
  });

  it("marks each repair with a heal event from the Port to the ship", () => {
    const state = field();
    const port = finishedPort(state);
    const boat = wound(near(state, port, "gunboat"), 50);
    alignToPulse(state);
    step(state);
    expect(
      state.events.filter((e) => e.type === "heal" && e.healedId === boat.id),
    ).toEqual([
      expect.objectContaining({
        entityId: port.id,
        owner: 0,
        to: { x: boat.x, y: boat.y },
      }),
    ]);
  });

  it("repairs every kind of ship, each by its own share of maximum health", () => {
    const state = field();
    const port = finishedPort(state);
    const kinds: EntityKind[] = ["jet-ski", "gunboat", "warship"];
    const ships = kinds.map((kind, index) =>
      wound(near(state, port, kind, { index }), 60),
    );
    alignToPulse(state);
    runPulses(state, 1);
    expect(ships.map((s) => s.maxHealth - s.health)).toEqual(
      kinds.map((kind) => 60 - perPulse(kind)),
    );
    expect(kinds.map(perPulse)).toEqual([4, 8, 22]);
  });

  it("does not repair a ship beyond the Port's reach", () => {
    const state = field();
    const port = finishedPort(state);
    const far = wound(
      near(state, port, "gunboat", {
        min: PORT_REPAIR.radius + TILE,
        max: PORT_REPAIR.radius + 6 * TILE,
      }),
      100,
    );
    alignToPulse(state);
    runPulses(state, 3);
    expect(far.health).toBe(far.maxHealth - 100);
  });

  it("does not repair while the Port is under construction or once it is destroyed", () => {
    const building = field();
    const site = finishedPort(building);
    site.construction = DEFINITIONS.port.buildTicks;
    const waiting = wound(near(building, site, "gunboat"), 100);
    alignToPulse(building);
    runPulses(building, 2);
    expect(waiting.health).toBe(waiting.maxHealth - 100);

    const ruined = field();
    const port = finishedPort(ruined);
    const stranded = wound(near(ruined, port, "gunboat"), 100);
    port.health = 0;
    alignToPulse(ruined);
    runPulses(ruined, 2);
    expect(stranded.health).toBe(stranded.maxHealth - 100);
  });

  it("repairs only its owner's ships, for either side", () => {
    const state = field();
    const port = finishedPort(state, 1);
    const enemyBoat = wound(near(state, port, "gunboat", { index: 0 }), 100);
    const ownBoat = wound(
      near(state, port, "gunboat", { owner: 1, index: 1 }),
      100,
    );
    // Keep the two hulls from trading shots: this is about repair only.
    for (const boat of [enemyBoat, ownBoat]) boat.weapon = undefined;
    alignToPulse(state);
    runPulses(state, 1);
    expect(enemyBoat.health).toBe(enemyBoat.maxHealth - 100);
    expect(ownBoat.health).toBe(ownBoat.maxHealth - 100 + 8);
  });

  it("does not repair land units standing beside the Port", () => {
    const state = field();
    const port = finishedPort(state);
    const tank = wound(
      near(state, port, "tank", { terrain: TERRAIN_OPEN, min: TILE }),
      100,
    );
    alignToPulse(state);
    runPulses(state, 2);
    expect(tank.health).toBe(tank.maxHealth - 100);
  });

  it("heals a ship beside two Ports only once per pulse", () => {
    const state = field();
    const port = finishedPort(state);
    const reach = (from: Entity, x: number, y: number) =>
      Math.hypot(tileCenter(x, y).x - from.x, tileCenter(x, y).y - from.y);
    const site = banks(state).find(
      (b) => reach(port, b.x, b.y) > 0 && reach(port, b.x, b.y) <= 3 * TILE,
    )!;
    const second = spawnEntity(state, "port", 0, tileCenter(site.x, site.y));
    second.construction = 0;
    // Water both Ports reach.
    const tile = tilesAround(
      state,
      port,
      TERRAIN_WATER,
      0,
      PORT_REPAIR.radius,
    ).find((t) => reach(second, t.x, t.y) <= PORT_REPAIR.radius)!;
    const boat = wound(
      spawnEntity(state, "gunboat", 0, tileCenter(tile.x, tile.y)),
      100,
    );
    boat.order = { type: "idle" };
    alignToPulse(state);
    runPulses(state, 2);
    expect(boat.health).toBe(boat.maxHealth - 100 + 16);
  });

  it("skips a ship still locked out by a Medic's heal, and never heals it twice within a lockout beside a Medic", () => {
    const state = field();
    const port = finishedPort(state);
    const boat = wound(near(state, port, "gunboat"), 200);
    alignToPulse(state);
    boat.nextHealTick = state.tick + 1;
    step(state);
    expect(boat.health).toBe(boat.maxHealth - 200);

    const medic = near(state, port, "medic", {
      terrain: TERRAIN_OPEN,
      min: TILE,
    });
    const healedAt: number[] = [];
    for (let i = 0; i < 10 * PULSE; i++) {
      step(state);
      for (const e of state.events)
        if (
          e.type === "heal" &&
          e.healedId === boat.id &&
          e.tick === state.tick - 1
        )
          healedAt.push(e.tick);
    }
    expect(medic.health).toBeGreaterThan(0);
    expect(healedAt.length).toBeGreaterThan(5);
    for (let i = 1; i < healedAt.length; i++)
      expect(healedAt[i]! - healedAt[i - 1]!).toBeGreaterThanOrEqual(PULSE);
  });

  it("continues a repair identically after saving and restoring the match", () => {
    const state = field();
    const port = finishedPort(state);
    wound(near(state, port, "gunboat"), 150);
    wound(near(state, port, "warship", { index: 1 }), 300);
    alignToPulse(state);
    runPulses(state, 2);
    // Save halfway between two pulses.
    for (let i = 0; i < PULSE / 2; i++) step(state);
    const copy = restore(serialize(state));
    runPulses(state, 5);
    runPulses(copy, 5);
    expect(hashState(copy)).toBe(hashState(state));
  });

  it("rejects a repair station that is not a building or has no rhythm", () => {
    expect(() =>
      validateRepairStations(DEFINITIONS, {
        gunboat: { ...PORT_REPAIR },
      }),
    ).toThrow("not a building");
    expect(() =>
      validateRepairStations(DEFINITIONS, {
        port: { ...PORT_REPAIR, intervalTicks: 0 },
      }),
    ).toThrow("intervalTicks must be a positive integer");
    expect(() =>
      validateRepairStations(DEFINITIONS, {
        port: { ...PORT_REPAIR, percent: 101 },
      }),
    ).toThrow("percent must be a whole number from 1 to 100");
  });
});
