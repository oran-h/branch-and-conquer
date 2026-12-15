import { describe, expect, it } from "vitest";
import {
  BATTLEFIELDS,
  NAVAL_BATTLEFIELD,
  DEFINITIONS,
  TERRAIN_BRIDGE,
  TERRAIN_ROCK,
  TERRAIN_WATER,
  TERRITORY,
  tileCenter,
  validateTerritory,
  WORKER_BEHAVIORS,
  type TerritoryRules,
} from "@bac/content";
import type {
  BattlefieldId,
  Entity,
  EntityKind,
  GameState,
  PlayerId,
} from "@bac/shared";
import {
  captureRate,
  createGame,
  hashState,
  headquarters,
  isCoreTile,
  isOwnable,
  restore,
  serialize,
  spawnEntity,
  startTerritory,
  step,
  territoryOwner,
  tileOf,
  updateTerritory,
} from "@bac/simulation";

/**
 * Territory (#365): every tile belongs to a player or nobody. These tests
 * cover the starting territory; capture and snapshots follow below.
 */

const MAPS = Object.keys(BATTLEFIELDS) as BattlefieldId[];
const gameOn = (id: BattlefieldId) =>
  createGame(2026, id, id === NAVAL_BATTLEFIELD ? "naval" : "skirmish");

/** Squared tile distance from (x, y) to `owner`'s headquarters tile. */
function hqDistanceSq(state: GameState, owner: 0 | 1, x: number, y: number) {
  const hq = tileOf(headquarters(state, owner)!);
  return (x - hq.tileX) ** 2 + (y - hq.tileY) ** 2;
}

describe("start territory", () => {
  it("owns exactly the tiles within the start radius of each HQ on every shipped map", () => {
    for (const id of MAPS) {
      const state = gameOn(id);
      const { width, height } = state.map;
      const limit = TERRITORY.startRadiusTiles ** 2;
      const expected: number[] = [];
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const d0 = hqDistanceSq(state, 0, x, y),
            d1 = hqDistanceSq(state, 1, x, y);
          const in0 = d0 <= limit,
            in1 = d1 <= limit;
          const terrain = state.map.terrain[y * width + x];
          if (terrain === TERRAIN_WATER || terrain === TERRAIN_ROCK)
            expected.push(-1);
          else if (in0 && in1) expected.push(d0 < d1 ? 0 : d1 < d0 ? 1 : -1);
          else expected.push(in0 ? 0 : in1 ? 1 : -1);
        }
      expect(state.territory!.owner).toEqual(expected);
      expect(state.territory!.progress.every((p) => p === 0)).toBe(true);
    }
  });

  it("start territories are disjoint and mirror each other", () => {
    for (const id of MAPS) {
      const state = gameOn(id);
      const owner = state.territory!.owner;
      expect(owner.filter((o) => o === 0).length).toBe(
        owner.filter((o) => o === 1).length,
      );
      const limit = TERRITORY.startRadiusTiles ** 2;
      for (let y = 0; y < state.map.height; y++)
        for (let x = 0; x < state.map.width; x++)
          expect(
            hqDistanceSq(state, 0, x, y) <= limit &&
              hqDistanceSq(state, 1, x, y) <= limit,
          ).toBe(false);
    }
  });

  it("core tiles are those within 4 tiles of an HQ", () => {
    const state = createGame();
    const hq = tileOf(headquarters(state, 0)!);
    expect(isCoreTile(state, hq.tileX, hq.tileY)).toBe(true);
    expect(isCoreTile(state, hq.tileX + 4, hq.tileY)).toBe(true);
    expect(isCoreTile(state, hq.tileX + 5, hq.tileY)).toBe(false);
  });

  it("territoryOwner returns null off the map and for neutral tiles", () => {
    const state = createGame();
    const hq = tileOf(headquarters(state, 1)!);
    expect(territoryOwner(state, hq.tileX, hq.tileY)).toBe(1);
    expect(territoryOwner(state, -1, 0)).toBeNull();
    expect(territoryOwner(state, state.map.width, 0)).toBeNull();
    const neutral = state.territory!.owner.indexOf(-1);
    expect(
      territoryOwner(
        state,
        neutral % state.map.width,
        Math.floor(neutral / state.map.width),
      ),
    ).toBeNull();
  });

  it("startTerritory reproduces the territory of a new game", () => {
    const state = createGame();
    expect(startTerritory(state)).toEqual(state.territory);
  });

  it("every ground fighter and building pushes the border", () => {
    // A new ground unit or building needs a TERRITORY.presence entry (#365);
    // flyers, ships and work units (Harvesters, the Bulldozer) never get one.
    const missing = (Object.keys(DEFINITIONS) as EntityKind[]).filter(
      (kind) => {
        const d = DEFINITIONS[kind];
        const counts =
          d.layer !== "air" &&
          d.domain !== "water" &&
          !WORKER_BEHAVIORS.includes(d.behavior);
        return counts && !TERRITORY.presence[kind];
      },
    );
    expect(missing).toEqual([]);
  });

  it("presence never reaches beyond the piece's own sight, so territory reveals nothing hidden", () => {
    // A tile becomes yours only through your presence; if presence reached
    // past sight, a refused build or a border change could reveal ground you
    // have not seen (#365 review note).
    for (const [kind, presence] of Object.entries(TERRITORY.presence))
      expect(presence!.radiusTiles * 1000, kind).toBeLessThanOrEqual(
        DEFINITIONS[kind as EntityKind].vision,
      );
    expect(() =>
      validateTerritory({
        ...TERRITORY,
        presence: {
          ...TERRITORY.presence,
          soldier: { weight: 1, radiusTiles: 6 },
        },
      }),
    ).toThrow();
  });

  it("content rejects invalid territory rules", () => {
    expect(() => validateTerritory(TERRITORY)).not.toThrow();
    expect(() =>
      validateTerritory({ ...TERRITORY, coreRadiusTiles: 8 }),
    ).toThrow();
    expect(() =>
      validateTerritory({ ...TERRITORY, distanceStrength: 101 }),
    ).toThrow();
    expect(() =>
      validateTerritory({
        ...TERRITORY,
        presence: {
          ...TERRITORY.presence,
          aircraft: { weight: 1, radiusTiles: 3 },
        },
      }),
    ).toThrow();
    expect(() =>
      validateTerritory({
        ...TERRITORY,
        presence: {
          ...TERRITORY.presence,
          bulldozer: { weight: 1, radiusTiles: 3 },
        },
      }),
    ).toThrow();
  });
});

/** Only both headquarters remain, so nothing else pushes the border. */
function battlefield(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

/** A piece that never fires or walks, so staged presence stays as staged. */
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

/** The ownable tile with the smallest difference between its two HQ distances. */
function midline(state: GameState): { x: number; y: number } {
  let best = { x: 0, y: 0 },
    bestGap = Infinity;
  for (let y = 0; y < state.map.height; y++)
    for (let x = 0; x < state.map.width; x++) {
      if (!isOwnable(state, x, y)) continue;
      const gap = Math.abs(
        Math.sqrt(hqDistanceSq(state, 0, x, y)) -
          Math.sqrt(hqDistanceSq(state, 1, x, y)),
      );
      if (gap < bestGap) [best, bestGap] = [{ x, y }, gap];
    }
  return best;
}

const FLAT: TerritoryRules = { ...TERRITORY, distanceStrength: 0 };
const index = (state: GameState, x: number, y: number) =>
  y * state.map.width + x;

describe("territory capture", () => {
  it("a soldier flips a neutral tile after neutralThreshold / baseRate updates", () => {
    const state = battlefield();
    const { x, y } = midline(state);
    passive(state, "soldier", 0, x, y);
    const updates = FLAT.neutralThreshold / FLAT.baseRate;
    for (let i = 1; i < updates; i++) updateTerritory(state, FLAT);
    expect(territoryOwner(state, x, y)).toBeNull();
    updateTerritory(state, FLAT);
    expect(territoryOwner(state, x, y)).toBe(0);
    expect(state.territory!.progress[index(state, x, y)]).toBe(0);
  });

  it("an enemy tile takes enemyThreshold / rate updates", () => {
    const state = battlefield();
    const { x, y } = midline(state);
    state.territory!.owner[index(state, x, y)] = 1;
    passive(state, "soldier", 0, x, y);
    const updates = Math.ceil(FLAT.enemyThreshold / FLAT.baseRate);
    for (let i = 1; i < updates; i++) updateTerritory(state, FLAT);
    expect(territoryOwner(state, x, y)).toBe(1);
    updateTerritory(state, FLAT);
    expect(territoryOwner(state, x, y)).toBe(0);
  });

  it("capture is faster near your own HQ and slower deep in enemy ground", () => {
    const state = battlefield();
    const blue = tileOf(headquarters(state, 0)!),
      red = tileOf(headquarters(state, 1)!);
    const mid = midline(state);
    const home = captureRate(state, 0, blue.tileX + 5, blue.tileY);
    const middle = captureRate(state, 0, mid.x, mid.y);
    const deep = captureRate(state, 0, red.tileX - 5, red.tileY);
    expect(home).toBeGreaterThan(TERRITORY.baseRate);
    expect(Math.abs(middle - TERRITORY.baseRate)).toBeLessThanOrEqual(2);
    expect(deep).toBeLessThan(TERRITORY.baseRate);
    expect(deep).toBeGreaterThanOrEqual(TERRITORY.minRate);
    // Red sees the same map from the other side.
    expect(captureRate(state, 1, red.tileX - 5, red.tileY)).toBe(home);
    const tiles: [number, number][] = [
      [blue.tileX + 5, blue.tileY],
      [mid.x, mid.y],
      [red.tileX - 5, red.tileY],
    ];
    for (const [tx, ty] of tiles)
      expect(captureRate(state, 0, tx, ty, FLAT)).toBe(TERRITORY.baseRate);
  });

  it("equal presence holds progress still", () => {
    const state = battlefield();
    const { x, y } = midline(state);
    state.territory!.progress[index(state, x, y)] = 150;
    passive(state, "soldier", 0, x, y);
    passive(state, "soldier", 1, x, y);
    for (let i = 0; i < 5; i++) updateTerritory(state, FLAT);
    expect(state.territory!.progress[index(state, x, y)]).toBe(150);
    expect(territoryOwner(state, x, y)).toBeNull();
  });

  it("progress decays when presence leaves, and ground stays owned", () => {
    const state = battlefield();
    const { x, y } = midline(state);
    state.territory!.owner[index(state, x, y)] = 1;
    const soldier = passive(state, "soldier", 0, x, y);
    for (let i = 0; i < 4; i++) updateTerritory(state, FLAT);
    expect(state.territory!.progress[index(state, x, y)]).toBe(400);
    state.entities = state.entities.filter((e) => e !== soldier);
    updateTerritory(state, FLAT);
    expect(state.territory!.progress[index(state, x, y)]).toBe(
      400 - FLAT.decayRate,
    );
    updateTerritory(state, FLAT);
    updateTerritory(state, FLAT);
    expect(state.territory!.progress[index(state, x, y)]).toBe(0);
    expect(territoryOwner(state, x, y)).toBe(1);

    passive(state, "soldier", 0, x, y);
    for (let i = 0; i < 8; i++) updateTerritory(state, FLAT);
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    for (let i = 0; i < 20; i++) updateTerritory(state, FLAT);
    expect(territoryOwner(state, x, y)).toBe(0);
  });

  it("flyers, ships and harvesters never move the border", () => {
    const state = battlefield();
    const { x, y } = midline(state);
    for (const kind of [
      "aircraft",
      "anti-tank-drone",
      "harvester",
      "heavy-harvester",
    ] as const)
      passive(state, kind, 0, x, y);
    passive(state, "gunboat", 0, 15, 16);
    const before = structuredClone(state.territory);
    for (let i = 0; i < 20; i++) updateTerritory(state, FLAT);
    expect(state.territory).toEqual(before);
  });

  it("a building under construction gives no presence", () => {
    const state = battlefield();
    const { x, y } = midline(state);
    const turret = passive(state, "turret", 0, x, y);
    turret.construction = 100;
    for (let i = 0; i < 5; i++) updateTerritory(state, FLAT);
    expect(territoryOwner(state, x, y)).toBeNull();
    turret.construction = 0;
    for (let i = 0; i < 2; i++) updateTerritory(state, FLAT);
    expect(territoryOwner(state, x, y)).toBe(0);
  });

  it("core tiles never flip", () => {
    const state = battlefield();
    const blue = tileOf(headquarters(state, 0)!);
    const at = { x: blue.tileX + 2, y: blue.tileY };
    for (let i = 0; i < 6; i++) passive(state, "tank", 1, at.x, at.y);
    for (let i = 0; i < 200; i++) updateTerritory(state, FLAT);
    expect(territoryOwner(state, at.x, at.y)).toBe(0);
    expect(state.territory!.progress[index(state, at.x, at.y)]).toBe(0);
  });

  it("the update is skipped when an HQ is missing or the match is over", () => {
    const missing = battlefield();
    const { x, y } = midline(missing);
    passive(missing, "soldier", 0, x, y);
    missing.entities = missing.entities.filter(
      (e) => !(e.kind === "headquarters" && e.owner === 1),
    );
    const before = structuredClone(missing.territory);
    expect(() => updateTerritory(missing, FLAT)).not.toThrow();
    expect(missing.territory).toEqual(before);

    const over = battlefield();
    passive(over, "soldier", 0, x, y);
    over.outcome = "blue";
    updateTerritory(over, FLAT);
    expect(over.territory).toEqual(battlefield().territory);
  });

  it("step updates territory every updateIntervalTicks", () => {
    const state = battlefield();
    const { x, y } = midline(state);
    passive(state, "soldier", 0, x, y);
    step(state, undefined, FLAT);
    expect(state.territory!.progress[index(state, x, y)]).toBe(FLAT.baseRate);
    for (let i = 1; i < FLAT.updateIntervalTicks; i++)
      step(state, undefined, FLAT);
    expect(state.territory!.progress[index(state, x, y)]).toBe(FLAT.baseRate);
    step(state, undefined, FLAT);
    expect(territoryOwner(state, x, y)).toBe(0);
  });

  it("the result does not depend on entity storage order", () => {
    const build = () => {
      const state = battlefield();
      const { x, y } = midline(state);
      passive(state, "soldier", 0, x, y);
      passive(state, "tank", 1, x + 2, y);
      passive(state, "soldier", 1, x + 1, y + 1);
      return state;
    };
    const a = build(),
      b = build();
    b.entities.reverse();
    for (let i = 0; i < 40; i++) {
      updateTerritory(a);
      updateTerritory(b);
    }
    expect(b.territory).toEqual(a.territory);
  });
});

describe("territory snapshots", () => {
  /** Mid-capture: a blue soldier has pushed a neutral tile part of the way. */
  function midCapture(): { state: GameState; i: number } {
    const state = battlefield();
    const { x, y } = midline(state);
    passive(state, "soldier", 0, x, y);
    step(state);
    const i = index(state, x, y);
    expect(state.territory!.progress[i]).not.toBe(0);
    return { state, i };
  }

  it("a snapshot taken mid-capture continues identically", () => {
    const { state } = midCapture();
    const copy = restore(serialize(state));
    for (let t = 0; t < 200; t++) {
      step(state);
      step(copy);
    }
    expect(hashState(copy)).toBe(hashState(state));
  });

  it("a snapshot without territory gets the starting territory", () => {
    const snapshot = JSON.parse(serialize(createGame())) as GameState;
    delete snapshot.territory;
    const restored = restore(JSON.stringify(snapshot));
    expect(restored.territory).toEqual(startTerritory(restored));
  });

  it("invalid territory is rejected", () => {
    const corrupt = (change: (state: GameState) => void) => {
      const { state } = midCapture();
      change(state);
      return () => restore(serialize(state));
    };
    expect(corrupt((s) => s.territory!.owner.pop())).toThrow(
      "Invalid territory",
    );
    expect(corrupt((s) => (s.territory!.owner[0] = 2))).toThrow(
      "Invalid territory",
    );
    expect(corrupt((s) => (s.territory!.progress[0] = 1.5))).toThrow(
      "Invalid territory",
    );
    expect(
      corrupt((s) => (s.territory!.progress[0] = TERRITORY.enemyThreshold)),
    ).toThrow("Invalid territory");
    expect(corrupt((s) => (s.territory = { owner: [], progress: [] }))).toThrow(
      "Invalid territory",
    );
  });
});

describe("ownable terrain", () => {
  const isBarrier = (t: number | undefined) =>
    t === TERRAIN_WATER || t === TERRAIN_ROCK;

  it("water and rock are never owned at the start", () => {
    for (const id of MAPS) {
      const state = gameOn(id);
      const owned = state.territory!.owner;
      state.map.terrain.forEach((t, i) => {
        if (isBarrier(t)) expect(owned[i]).toBe(-1);
      });
    }
  });

  it("a soldier on a river bank does not capture the river, but takes a bridge", () => {
    const state = battlefield();
    const { width, height, terrain } = state.map;
    // A bridge tile with a land tile beside it: stand there.
    let bank = { x: -1, y: -1 };
    for (let i = 0; i < terrain.length && bank.x < 0; i++) {
      if (terrain[i] !== TERRAIN_BRIDGE) continue;
      const x = i % width,
        y = Math.floor(i / width);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = x + dx,
          ny = y + dy;
        const t = terrain[ny * width + nx];
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && t === 0) {
          bank = { x: nx, y: ny };
          break;
        }
      }
    }
    expect(bank.x).toBeGreaterThanOrEqual(0);
    passive(state, "soldier", 0, bank.x, bank.y);
    for (let i = 0; i < 20; i++) updateTerritory(state, FLAT);
    let water = 0,
      bridges = 0;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const i = index(state, bank.x + dx, bank.y + dy);
        const t = terrain[i];
        if (isBarrier(t)) {
          water++;
          expect(state.territory!.owner[i]).toBe(-1);
          expect(state.territory!.progress[i]).toBe(0);
        }
        if (t === TERRAIN_BRIDGE && state.territory!.owner[i] === 0) bridges++;
      }
    expect(water).toBeGreaterThan(0);
    expect(bridges).toBeGreaterThan(0);
  });

  it("the next update clears water owned in an older snapshot, and restore loads it unchanged", () => {
    const state = createGame();
    const water = state.map.terrain.indexOf(TERRAIN_WATER);
    state.territory!.owner[water] = 0;
    state.territory!.progress[water] = 150;
    const snapshot = serialize(state);
    const restored = restore(snapshot);
    expect(serialize(restored)).toBe(snapshot);
    updateTerritory(restored);
    expect(restored.territory!.owner[water]).toBe(-1);
    expect(restored.territory!.progress[water]).toBe(0);
  });
});
