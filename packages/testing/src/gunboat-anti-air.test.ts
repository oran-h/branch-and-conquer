import { describe, expect, it } from "vitest";
import { coverOf } from "@bac/computer-ai";
import { DEFINITIONS, tileCenter } from "@bac/content";
import {
  TICKS_PER_SECOND,
  type Entity,
  type EntityKind,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import {
  canTarget,
  createGame,
  headquarters,
  observe,
  shotDamage,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { exploreAll } from "./explore";

// Gunboat anti-air (#372): a Gunboat's cannon also hits flyers, for a reduced
// share of its damage, so a lone helicopter still beats one Gunboat but not
// two. Only the Gunboat changes; no ship-wide default is added.

const BOAT = DEFINITIONS.gunboat;
const HELI = DEFINITIONS.aircraft;
const WATER = 2;

/** Verdant Divide with only the headquarters left, explored by both sides. */
function river(): GameState {
  const s = exploreAll(createGame(1));
  s.entities = s.entities.filter((e) => e.kind === "headquarters");
  return s;
}

/**
 * The first row of `count` water tiles, `gap` tiles apart, on the map. The
 * ships sit two tiles apart, beyond the reach of the helicopter's one-tile
 * rocket splash, so each boat takes only the shots aimed at it.
 */
function waterRow(s: GameState, count: number, gap = 2) {
  const { width, height, terrain } = s.map;
  for (let y = 10; y < height - 10; y++)
    for (let x = 2; x < width - 2 - count * gap; x++)
      if (
        Array.from({ length: count }).every(
          (_, i) => terrain[y * width + x + i * gap] === WATER,
        )
      )
        return { x, y };
  throw new Error("no water row on the map");
}

function place(
  s: GameState,
  kind: EntityKind,
  owner: PlayerId,
  x: number,
  y: number,
): Entity {
  const e = spawnEntity(s, kind, owner, tileCenter(x, y));
  e.order = { type: "idle" };
  return e;
}

const attack = (s: GameState, attacker: Entity, target: Entity) =>
  submitCommand(s, {
    type: "attack",
    playerId: attacker.owner,
    tick: s.tick,
    entityIds: [attacker.id],
    targetId: target.id,
  });

const alive = (s: GameState, e: Entity) => s.entities.includes(e);

/**
 * Balance trial: idle Gunboats of `boatOwner` at full health on a row of
 * water, and one enemy helicopter at full health nine tiles north, out of
 * both weapons' range, ordered to attack the first boat. The boats have no
 * order: they fire on their own once the helicopter is in range. Runs until
 * one side is gone, then long enough for a downed helicopter's wreck to land.
 */
function trial(boatOwner: PlayerId, boatCount: number) {
  const s = river();
  const row = waterRow(s, boatCount);
  const boats = Array.from({ length: boatCount }, (_, i) =>
    place(s, "gunboat", boatOwner, row.x + i * 2, row.y),
  );
  const heliOwner: PlayerId = boatOwner === 0 ? 1 : 0;
  const heli = place(s, "aircraft", heliOwner, row.x, row.y - 9);
  expect(attack(s, heli, boats[0]!).ok).toBe(true);
  for (let t = 0; t < 60 * TICKS_PER_SECOND; t++) {
    step(s);
    if (!alive(s, heli) || boats.every((b) => !alive(s, b))) break;
  }
  for (let t = 0; t < HELI.crash!.ticks + 1; t++) step(s);
  return {
    heli: alive(s, heli) ? heli.health : 0,
    boats: boats.map((b) => (alive(s, b) ? b.health : 0)),
  };
}

describe("a Gunboat's cannon reaches flyers (#372)", () => {
  it("hits both layers, with a reduced share against a flyer", () => {
    expect(BOAT.targets).toEqual(["ground", "air"]);
    expect(canTarget({ kind: "gunboat" }, { kind: "aircraft" })).toBe(true);
    const s = river();
    const row = waterRow(s, 1);
    const boat = place(s, "gunboat", 0, row.x, row.y);
    const heli = place(s, "aircraft", 1, row.x, row.y - 2);
    const ship = place(s, "gunboat", 1, row.x + 2, row.y);
    const air = Math.floor(
      (BOAT.weapon!.damage * BOAT.airDamagePercent! + 50) / 100,
    );
    expect(shotDamage(s, boat, heli)).toBe(air);
    expect(shotDamage(s, boat, heli)).toBeLessThan(shotDamage(s, boat, ship));
  });

  it("fires on its own at a helicopter that flies into range", () => {
    const s = river();
    const row = waterRow(s, 1);
    const boat = place(s, "gunboat", 0, row.x, row.y);
    const heli = place(s, "aircraft", 1, row.x, row.y - 3);
    heli.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
    for (let t = 0; t < 40; t++) step(s);
    expect(heli.health).toBeLessThan(heli.maxHealth);
    expect(boat.order).toEqual({ type: "idle" });
  });

  it("accepts an explicit attack order on a helicopter, for either player", () => {
    for (const owner of [0, 1] as const) {
      const s = river();
      const row = waterRow(s, 1);
      const boat = place(s, "gunboat", owner, row.x, row.y);
      const heli = place(s, "aircraft", owner === 0 ? 1 : 0, row.x, row.y - 3);
      expect(attack(s, boat, heli).ok, `player ${owner}`).toBe(true);
    }
  });

  it("still leaves strike drones to rifles: a Gunboat never shoots one down", () => {
    const s = createGame();
    s.entities = s.entities.filter((e) => e.kind === "headquarters");
    s.explored[0].fill(1);
    s.explored[1].fill(1);
    const target = { x: 30, y: 37 };
    const hq = headquarters(s, 0)!;
    const to = tileCenter(target.x, target.y);
    const mid = {
      x: Math.floor((hq.x + to.x) / 2 / 1000),
      y: Math.floor((hq.y + to.y) / 2 / 1000),
    };
    const boats = [-1, 1].map((dy) =>
      place(s, "gunboat", 1, mid.x, mid.y + dy),
    );
    const tank = place(s, "tank", 1, target.x, target.y);
    expect(
      submitCommand(s, {
        type: "launch-drone",
        tick: s.tick,
        playerId: 0,
        headquartersId: hq.id,
        tileX: target.x,
        tileY: target.y,
      }).ok,
    ).toBe(true);
    for (let t = 0; t < 400 && (t === 0 || s.drones.length); t++) step(s);
    expect(s.events.some((e) => e.type === "intercept")).toBe(false);
    expect(s.events.some((e) => e.type === "drone-down")).toBe(false);
    expect(tank.health).toBeLessThan(tank.maxHealth);
    for (const boat of boats) expect(boat.health).toBe(boat.maxHealth);
  });
});

describe("balance trial: a helicopter against Gunboats (#372)", () => {
  for (const owner of [0, 1] as const) {
    it(`one helicopter sinks one Gunboat and survives (boat of player ${owner})`, () => {
      const result = trial(owner, 1);
      expect(result.boats).toEqual([0]);
      expect(result.heli).toBeGreaterThan(0);
      expect(result.heli).toBeLessThan(HELI.health);
    });

    // Two Gunboats (500 credits) against one helicopter (550): the
    // equal-cost engagement.
    it(`two Gunboats shoot one helicopter down (boats of player ${owner})`, () => {
      const result = trial(owner, 2);
      expect(result.heli).toBe(0);
      expect(result.boats.filter((hp) => hp > 0).length).toBeGreaterThan(0);
    });
  }

  it("gives both players the same result", () => {
    for (const count of [1, 2])
      expect(trial(0, count), `${count} boats`).toEqual(trial(1, count));
  });
});

describe("the computer opponent sees Gunboats as anti-air cover (#372)", () => {
  it("counts a Gunboat near a target when it plans a helicopter raid", () => {
    const s = river();
    const row = waterRow(s, 2);
    const target = place(s, "gunboat", 0, row.x, row.y);
    expect(coverOf(observe(s, 1), 1, target)).toBe(0);
    place(s, "gunboat", 0, row.x + 2, row.y);
    expect(coverOf(observe(s, 1), 1, target)).toBe(1);
  });
});
