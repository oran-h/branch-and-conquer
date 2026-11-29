import { describe, expect, test } from "vitest";
import { BUILD_COOLDOWN_TICKS, DEFINITIONS, tileCenter } from "@bac/content";
import type { GameState, PlayerId } from "@bac/shared";
import {
  canObserve,
  createGame,
  findPath,
  hashState,
  headquarters,
  isCoreTile,
  navigable,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
  walkable,
} from "@bac/simulation";
import { TERRAIN_BRIDGE, TERRAIN_WATER } from "../../content/src/maps/terrain";
import { exploreAll } from "./explore";
import { advance } from "./index";
import { ownCorridor } from "./territory-helpers";

const WALL = DEFINITIONS.wall;

function field() {
  const state = createGame();
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  state.map.terrain.fill(0);
  // The terrain no longer has bridge tiles, so it has no bridge spans
  // either (#594); otherwise a snapshot of it is refused on restore.
  state.bridges = [];
  state.map.elevation?.fill(0);
  state.map.deposits = [];
  state.map.vantagePoints = [];
  return state;
}

function build(
  state: GameState,
  playerId: PlayerId,
  tileX: number,
  tileY: number,
) {
  return submitCommand(state, {
    type: "build",
    playerId,
    tick: state.tick,
    buildingKind: "wall",
    tileX,
    tileY,
  });
}

describe("defensive walls", () => {
  test.each([0, 1] as const)(
    "player %i can build adjacent segments and pays only for valid sites",
    (owner) => {
      const state = field();
      const { tileX: x, tileY: y } = tileOf(headquarters(state, owner)!);
      const dx = owner === 0 ? 1 : -1;
      const credits = state.players[owner].credits;
      expect(build(state, owner, x + dx * 2, y)).toMatchObject({
        ok: false,
        reason: "Keep the headquarters exits clear.",
      });
      const occupied = spawnEntity(
        state,
        "soldier",
        owner,
        tileCenter(x + dx * 4, y),
      );
      expect(build(state, owner, x + dx * 4, y)).toMatchObject({
        ok: false,
        reason: "Units are in the way.",
      });
      expect(state.players[owner].credits).toBe(credits);
      state.entities = state.entities.filter((entity) => entity !== occupied);

      expect(build(state, owner, x + dx * 4, y).ok).toBe(true);
      step(state);
      expect(state.players[owner].credits).toBe(credits - WALL.cost);
      const first = state.entities.find((entity) => entity.kind === "wall")!;
      expect(first).toMatchObject({ owner, health: WALL.health });
      expect(first.construction).toBeGreaterThan(0);
      expect(walkable(state, x + dx * 4, y)).toBe(false);
      expect(build(state, owner, x + dx * 4, y + dx).ok).toBe(false);
      advance(state, BUILD_COOLDOWN_TICKS);
      expect(first.construction).toBe(0);
      expect(build(state, owner, x + dx * 4, y).ok).toBe(false);
      expect(build(state, owner, x + dx * 4, y + dx).ok).toBe(true);
      step(state);
      expect(
        state.entities.filter((entity) => entity.kind === "wall"),
      ).toHaveLength(2);
      expect(state.players[owner].credits).toBe(credits - 2 * WALL.cost);
      advance(state, BUILD_COOLDOWN_TICKS);
      state.players[owner].credits = WALL.cost - 1;
      expect(build(state, owner, x + dx * 5, y).ok).toBe(false);
      expect(state.players[owner].credits).toBe(WALL.cost - 1);
    },
  );

  test.each([0, 1] as const)(
    "player %i can build only on connected territory away from the base",
    (owner) => {
      const state = field();
      const { tileX, tileY: y } = tileOf(headquarters(state, owner)!);
      const x = tileX + (owner === 0 ? 20 : -20);
      state.explored[owner].fill(1);
      const denied = {
        ok: false,
        reason: "Build on your territory, connected to your headquarters.",
      };
      const credits = state.players[owner].credits;
      const site = y * state.map.width + x;

      state.territory!.owner[site] = -1;
      expect(build(state, owner, x, y)).toEqual(denied);
      state.territory!.owner[site] = owner === 0 ? 1 : 0;
      expect(build(state, owner, x, y)).toEqual(denied);
      state.territory!.owner[site] = owner;
      expect(build(state, owner, x, y)).toEqual(denied);
      expect(state.players[owner].credits).toBe(credits);

      ownCorridor(state, owner, x, y);
      expect(build(state, owner, x, y)).toEqual({ ok: true });
      step(state);
      expect(state.players[owner].credits).toBe(credits - WALL.cost);
      expect(state.entities).toContainEqual(
        expect.objectContaining({ kind: "wall", owner, ...tileCenter(x, y) }),
      );
    },
  );

  test("rejects sealing a corridor and protects bridge and Port waterways", () => {
    const state = field();
    const { tileX: x, tileY: y } = tileOf(headquarters(state, 0)!);
    const { terrain, width } = state.map;
    terrain.fill(1);
    for (let dx = 2; dx <= 7; dx++) terrain[y * width + x + dx] = 0;
    expect(build(state, 0, x + 4, y)).toMatchObject({
      ok: false,
      reason: "That would wall off part of the map.",
    });

    terrain[y * width + x + 4] = TERRAIN_BRIDGE;
    terrain[y * width + x + 5] = TERRAIN_WATER;
    spawnEntity(state, "port", 0, tileCenter(x + 5, y + 1));
    expect(build(state, 0, x + 4, y).ok).toBe(false);
    expect(build(state, 0, x + 5, y).ok).toBe(false);
    expect(walkable(state, x + 4, y)).toBe(true);
    expect(navigable(state, x + 4, y)).toBe(true);
    expect(navigable(state, x + 5, y)).toBe(true);
  });

  test("an open flank adds travel time without preventing arrival", () => {
    const travelTime = (segments: number) => {
      const state = field();
      const start = tileCenter(16, 20);
      const destination = tileCenter(22, 20);
      const sentinel = spawnEntity(state, "soldier", 1, start);
      for (let index = 0; index < segments; index++)
        spawnEntity(state, "wall", 0, tileCenter(19, 20 + index));
      expect(
        submitCommand(state, {
          type: "move",
          playerId: 1,
          tick: state.tick,
          entityIds: [sentinel.id],
          destination,
        }).ok,
      ).toBe(true);
      step(state);
      while (sentinel.order.type === "move" && state.tick < 200) step(state);
      expect(tileOf(sentinel)).toEqual({ tileX: 22, tileY: 20 });
      expect(sentinel.order.type).toBe("idle");
      return state.tick;
    };

    expect(travelTime(2)).toBeGreaterThan(travelTime(0));
  });

  test("ground units detour, flyers cross, and an opened route replans after restore", () => {
    const state = field();
    const destination = tileCenter(22, 20);
    const directStart = tileCenter(16, 20);
    const ground = spawnEntity(state, "soldier", 0, directStart);
    const flyer = spawnEntity(state, "aircraft", 0, directStart);
    const wall = spawnEntity(state, "wall", 0, tileCenter(19, 20));
    for (const entity of [ground, flyer])
      expect(
        submitCommand(state, {
          type: "move",
          playerId: 0,
          tick: state.tick,
          entityIds: [entity.id],
          destination,
        }).ok,
      ).toBe(true);
    step(state);
    expect(
      ground.movement!.path.some((point) => point.y !== destination.y),
    ).toBe(true);
    let crossedWall = false;
    for (let tick = 0; tick < 60; tick++) {
      step(state);
      crossedWall ||= tileOf(flyer).tileX === 19 && flyer.y === destination.y;
      expect(tileOf(ground)).not.toEqual({ tileX: 19, tileY: 20 });
    }
    expect(crossedWall).toBe(true);
    const restored = restore(serialize(state));
    for (const game of [state, restored]) {
      game.entities.find((entity) => entity.id === wall.id)!.health = 0;
      step(game);
      expect(walkable(game, 19, 20)).toBe(true);
      expect(
        game.entities.find((entity) => entity.id === ground.id)!.movement!.path,
      ).toEqual([]);
      expect(
        findPath(game, directStart, destination).some(
          (point) => tileOf(point).tileX === 19,
        ),
      ).toBe(true);
      advance(game, 200);
    }
    expect(ground.order.type).toBe("idle");
    expect(tileOf(ground)).toEqual({ tileX: 22, tileY: 20 });
    expect(hashState(restored)).toBe(hashState(state));
  });

  test("an explored wall can take normal damage and be destroyed without firing back", () => {
    const state = field();
    const home = tileOf(headquarters(state, 0)!);
    const wallX = home.tileX + 4;
    const wallY = home.tileY;
    // A legal wall on HQ core territory stays hostile even under Tank pressure.
    expect(isCoreTile(state, wallX, wallY)).toBe(true);
    expect(build(state, 0, wallX, wallY)).toEqual({ ok: true });
    advance(state, BUILD_COOLDOWN_TICKS + 1);
    const wall = state.entities.find((entity) => entity.kind === "wall")!;
    expect(wall).toMatchObject({
      owner: 0,
      construction: 0,
      health: WALL.health,
    });
    state.explored[1].fill(0);
    const tank = spawnEntity(state, "tank", 1, tileCenter(wallX + 3, wallY));
    const attack = {
      type: "attack",
      playerId: 1,
      tick: state.tick,
      entityIds: [tank.id],
      targetId: wall.id,
    } as const;
    expect(canObserve(state, 1, wall)).toBe(false);
    expect(submitCommand(state, attack).ok).toBe(false);
    exploreAll(state);
    expect(submitCommand(state, attack).ok).toBe(true);
    step(state);
    expect(wall.health).toBeLessThan(WALL.health);
    expect(wall.health).toBeGreaterThan(0);
    expect(tank.health).toBe(tank.maxHealth);
    expect(walkable(state, wallX, wallY)).toBe(false);
    for (let tick = 0; tick < 400 && wall.health > 0; tick++) {
      step(state);
      expect(wall.owner).toBe(0);
    }
    expect(wall.health).toBeLessThanOrEqual(0);
    expect(state.entities.some((entity) => entity.id === wall.id)).toBe(false);
    expect(walkable(state, wallX, wallY)).toBe(true);
    expect(tank.health).toBe(tank.maxHealth);
  });

  test("a captured wall stays intact and stops being a hostile target", () => {
    const state = exploreAll(field());
    const wall = spawnEntity(state, "wall", 0, tileCenter(19, 20));
    const tank = spawnEntity(state, "tank", 1, tileCenter(22, 20));
    const attack = {
      type: "attack",
      playerId: 1,
      tick: state.tick,
      entityIds: [tank.id],
      targetId: wall.id,
    } as const;
    expect(wall.owner).toBe(0);
    expect(submitCommand(state, attack)).toEqual({ ok: true });
    for (let tick = 0; tick < 400 && wall.owner === 0; tick++) step(state);
    expect(wall.owner).toBe(1);
    expect(state.entities.find((entity) => entity.id === wall.id)).toBe(wall);
    expect(wall.health).toBeGreaterThan(0);
    expect(walkable(state, 19, 20)).toBe(false);
    const healthAfterCapture = wall.health;
    expect(submitCommand(state, { ...attack, tick: state.tick }).ok).toBe(
      false,
    );
    advance(state, 400);
    expect(wall.health).toBe(healthAfterCapture);
    expect(tank.health).toBe(tank.maxHealth);
  });
});
