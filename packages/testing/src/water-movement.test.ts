import { describe, expect, it } from "vitest";
import { DEFINITIONS, domainOf, tileCenter } from "@bac/content";
import {
  createGame,
  findPath,
  nearestWalkable,
  navigable,
  spawnEntity,
  step,
  submitCommand,
  walkable,
} from "@bac/simulation";
import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import { exploreAll } from "./explore";

/** Terrain codes (content/src/maps/terrain.ts). */
const WATER = 2,
  BRIDGE = 3;

/** Only the headquarters remain, every tile explored: a clean river. */
function river(battlefield?: "copper-spring"): GameState {
  const state = battlefield ? createGame(1, battlefield) : createGame(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return exploreAll(state);
}

const terrainAt = (state: GameState, point: Point) =>
  state.map.terrain[
    Math.floor(point.y / TILE) * state.map.width + Math.floor(point.x / TILE)
  ];
const tileOfPoint = (point: Point) => ({
  x: Math.floor(point.x / TILE),
  y: Math.floor(point.y / TILE),
});

const move = (state: GameState, entity: Entity, destination: Point) =>
  submitCommand(state, {
    type: "move",
    playerId: entity.owner,
    tick: state.tick,
    entityIds: [entity.id],
    destination,
  });

describe("ships and the ground: domains", () => {
  it("makes the Gunboat a water unit trained at a Port, and everything else a ground unit", () => {
    expect(domainOf("gunboat")).toBe("water");
    expect(DEFINITIONS.gunboat.producer).toBe("port");
    for (const kind of ["soldier", "tank", "harvester", "medic"] as const)
      expect(domainOf(kind)).toBe("ground");
  });

  it("lets a ground unit stand on open and bridge tiles and a ship on water and bridge tiles", () => {
    const state = river();
    // The north flank bridge of Verdant Divide: 2 tiles wide over the river.
    expect(terrainAt(state, tileCenter(26, 7))).toBe(BRIDGE);
    expect(walkable(state, 26, 7)).toBe(true);
    expect(navigable(state, 26, 7)).toBe(true);
    // Open water above it, and open land beside it.
    expect(terrainAt(state, tileCenter(26, 4))).toBe(WATER);
    expect(walkable(state, 26, 4)).toBe(false);
    expect(navigable(state, 26, 4)).toBe(true);
    expect(walkable(state, 22, 4)).toBe(true);
    expect(navigable(state, 22, 4)).toBe(false);
  });

  it("finds a route for a ship under a bridge, and none for a ground unit across the water", () => {
    const state = river();
    const up = tileCenter(26, 3),
      down = tileCenter(26, 12);
    const route = findPath(state, up, down, undefined, "water");
    expect(route.length).toBeGreaterThan(0);
    // The whole river there is covered by the bridge: the route must pass under it.
    expect(route.some((p) => terrainAt(state, p) === BRIDGE)).toBe(true);
    expect(route.every((p) => navigable(state, ...tileXY(p)))).toBe(true);
    // A ground unit crosses the same river only by the bridge.
    const bank = findPath(state, tileCenter(22, 7), tileCenter(32, 7));
    expect(bank.length).toBeGreaterThan(0);
    expect(bank.every((p) => walkable(state, ...tileXY(p)))).toBe(true);
    expect(bank.some((p) => terrainAt(state, p) === BRIDGE)).toBe(true);
  });

  it("resolves an order to land to the nearest water tile, and an order to water to the nearest land for a ground unit", () => {
    const state = river();
    const ship = spawnEntity(state, "gunboat", 0, tileCenter(26, 3));
    expect(move(state, ship, tileCenter(20, 3)).ok).toBe(true);
    step(state);
    expect(ship.order.type).toBe("move");
    if (ship.order.type !== "move") return;
    expect(navigable(state, ...tileXY(ship.order.destination))).toBe(true);

    const soldier = spawnEntity(state, "soldier", 0, tileCenter(22, 3));
    expect(move(state, soldier, tileCenter(26, 3)).ok).toBe(true);
    step(state);
    expect(soldier.order.type).toBe("move");
    if (soldier.order.type !== "move") return;
    expect(walkable(state, ...tileXY(soldier.order.destination))).toBe(true);
    expect(nearestWalkable(state, tileCenter(26, 3), "water")).toEqual(
      tileCenter(26, 3),
    );
  });
});

const tileXY = (p: Point): [number, number] => {
  const { x, y } = tileOfPoint(p);
  return [x, y];
};

describe("a Gunboat on the river", () => {
  it("sails to a point along the river and under the bridge, and never leaves the water", () => {
    const state = river();
    const ship = spawnEntity(state, "gunboat", 0, tileCenter(26, 3));
    const goal = tileCenter(26, 12);
    expect(move(state, ship, goal).ok).toBe(true);
    step(state);
    let underBridge = false;
    for (let t = 0; t < 600 && ship.order.type !== "idle"; t++) {
      step(state);
      const terrain = terrainAt(state, ship);
      expect([WATER, BRIDGE]).toContain(terrain);
      if (terrain === BRIDGE) underBridge = true;
    }
    expect(underBridge).toBe(true);
    expect(Math.hypot(ship.x - goal.x, ship.y - goal.y)).toBeLessThan(TILE);
  });

  it("never enters land, even when ordered far inland", () => {
    const state = river();
    const ship = spawnEntity(state, "gunboat", 0, tileCenter(26, 3));
    expect(move(state, ship, tileCenter(5, 40)).ok).toBe(true);
    for (let t = 0; t < 1200; t++) {
      step(state);
      expect([WATER, BRIDGE]).toContain(terrainAt(state, ship));
    }
  });

  it("does not block a ground unit that crosses the same bridge at the same time, and is not blocked by it", () => {
    const state = river();
    // The ship passes under the bridge from the north while a soldier walks
    // over the same two bridge tiles from the west.
    const ship = spawnEntity(state, "gunboat", 0, tileCenter(26, 4));
    const soldier = spawnEntity(state, "soldier", 0, tileCenter(23, 7));
    expect(move(state, ship, tileCenter(26, 11)).ok).toBe(true);
    // Continue past the strongpoint footprint (29..31), to legal bank ground.
    expect(move(state, soldier, tileCenter(32, 7)).ok).toBe(true);
    let met = false;
    for (let t = 0; t < 600; t++) {
      step(state);
      if (
        terrainAt(state, ship) === BRIDGE &&
        terrainAt(state, soldier) === BRIDGE &&
        Math.hypot(ship.x - soldier.x, ship.y - soldier.y) < TILE
      )
        met = true;
    }
    expect(met, "they shared a bridge tile").toBe(true);
    expect(
      Math.hypot(ship.x - tileCenter(26, 11).x, ship.y - tileCenter(26, 11).y),
    ).toBeLessThan(TILE);
    expect(
      Math.hypot(
        soldier.x - tileCenter(32, 7).x,
        soldier.y - tileCenter(32, 7).y,
      ),
    ).toBeLessThan(TILE);
    expect(ship.movement!.blockedTicks).toBe(0);
    expect(soldier.movement!.blockedTicks).toBe(0);
  });

  it("collides with other ships and not with ground units", () => {
    const state = river();
    const first = spawnEntity(state, "gunboat", 0, tileCenter(26, 3));
    const second = spawnEntity(state, "gunboat", 0, tileCenter(26, 4));
    const walker = spawnEntity(state, "soldier", 0, tileCenter(22, 3));
    // A destination straight through the first ship: the second must go around or wait.
    expect(move(state, second, tileCenter(26, 2)).ok).toBe(true);
    expect(move(state, walker, tileCenter(24, 3)).ok).toBe(true);
    for (let t = 0; t < 200; t++) {
      step(state);
      expect(
        Math.hypot(first.x - second.x, first.y - second.y),
      ).toBeGreaterThanOrEqual(DEFINITIONS.gunboat.radius * 2 - 1);
    }
  });

  it("sails on the spring of Copper Spring as well", () => {
    const state = river("copper-spring");
    const start = tileCenter(16, 13),
      end = tileCenter(22, 14);
    expect(navigable(state, ...tileXY(start))).toBe(true);
    const ship = spawnEntity(state, "gunboat", 0, start);
    expect(move(state, ship, end).ok).toBe(true);
    step(state);
    for (let t = 0; t < 400 && ship.order.type !== "idle"; t++) step(state);
    expect(Math.hypot(ship.x - end.x, ship.y - end.y)).toBeLessThan(TILE);
  });
});

describe("a Gunboat in a fight", () => {
  it("shoots a Tank on the bank, and the Tank closes in and shoots back with the existing weapons", () => {
    const state = river();
    // The Gunboat (range 4000) outranges the Tank (3500): 3800 apart.
    const ship = spawnEntity(state, "gunboat", 0, tileCenter(26, 3));
    const tank = spawnEntity(state, "tank", 1, { x: ship.x - 3800, y: ship.y });
    submitCommand(state, {
      type: "attack",
      playerId: 1,
      tick: state.tick,
      entityIds: [tank.id],
      targetId: ship.id,
    });
    for (let t = 0; t < 200; t++) step(state);
    expect(tank.health).toBeLessThan(DEFINITIONS.tank.health);
    expect(ship.health).toBeLessThan(DEFINITIONS.gunboat.health);
    // It fired from the water without moving onto land.
    expect([WATER, BRIDGE]).toContain(terrainAt(state, ship));
  });

  it("fights across a bridge: a ship under the deck and a Sentinel on it are both ground-layer targets for each other", () => {
    const state = river();
    // The ship sails under the first bridge tile, the Sentinel stands on the second.
    const ship = spawnEntity(state, "gunboat", 0, tileCenter(26, 8));
    const soldier = spawnEntity(state, "soldier", 1, tileCenter(26, 7));
    expect(terrainAt(state, ship)).toBe(BRIDGE);
    expect(terrainAt(state, soldier)).toBe(BRIDGE);
    for (const [shooter, target] of [
      [ship, soldier],
      [soldier, ship],
    ] as const)
      expect(
        submitCommand(state, {
          type: "attack",
          playerId: shooter.owner,
          tick: state.tick,
          entityIds: [shooter.id],
          targetId: target.id,
        }).ok,
      ).toBe(true);
    for (let t = 0; t < 120; t++) step(state);
    expect(soldier.health).toBeLessThan(DEFINITIONS.soldier.health);
    expect(ship.health).toBeLessThan(DEFINITIONS.gunboat.health);
  });
});
