import { describe, expect, it } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import {
  TERRAIN_OPEN,
  TERRAIN_ROCK,
  TILE,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import {
  createGame,
  hashState,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { advance } from "./index";

function deployScout(owner: PlayerId) {
  const state = createGame();
  state.players[owner].credits = DEFINITIONS.scout.cost;
  expect(
    submitCommand(state, {
      type: "produce",
      kind: "scout",
      playerId: owner,
      headquartersId: headquarters(state, owner)!.id,
      tick: state.tick,
    }).ok,
  ).toBe(true);
  advance(state, DEFINITIONS.scout.buildTicks);
  const scout = state.entities.find((entity) => entity.kind === "scout")!;
  return { state, scout };
}

function scoutingUnit(state: GameState, owner: PlayerId, position: Point) {
  const scout = spawnEntity(state, "scout", owner, position);
  scout.scoutNavigation = {};
  return scout;
}

describe("autonomous Scout navigation", () => {
  it.each([0, 1] as const)("explores after production on side %i", (owner) => {
    const { state, scout } = deployScout(owner);
    const explored = state.explored[owner].filter(Boolean).length;
    const start = { x: scout.x, y: scout.y };
    expect(scout.order.type).toBe("move");
    expect(scout.scoutNavigation).toBeDefined();
    advance(state, 100);
    expect({ x: scout.x, y: scout.y }).not.toEqual(start);
    expect(state.explored[owner].filter(Boolean).length).toBeGreaterThan(
      explored,
    );
  });

  it("does not set an order into an isolated patch of unexplored ground", () => {
    const state = createGame();
    state.entities = state.entities.filter(
      (entity) => entity.kind === "headquarters",
    );
    const { width, terrain, elevation } = state.map;
    terrain.fill(TERRAIN_ROCK);
    elevation!.fill(0);
    terrain[20 * width + 20] = TERRAIN_OPEN;
    terrain[20 * width + 35] = TERRAIN_OPEN;
    state.explored[0].fill(1);
    state.explored[0][20 * width + 35] = 0;
    const scout = scoutingUnit(state, 0, tileCenter(20, 20));
    advance(state, 45);
    expect(scout.order.type).toBe("idle");
    expect({ x: scout.x, y: scout.y }).toEqual(tileCenter(20, 20));
    expect(state.explored[0][20 * width + 35]).toBe(0);
  });

  it("breaks equal route ties in mirrored order for the two owners", () => {
    const state = createGame();
    state.entities = state.entities.filter(
      (entity) => entity.kind === "headquarters",
    );
    const { width, height } = state.map;
    state.map.terrain.fill(TERRAIN_OPEN);
    state.map.elevation!.fill(0);
    const north = tileCenter(28, 12);
    const south = tileCenter(28, 30);
    const mirror = ({ x, y }: { x: number; y: number }) => ({
      x: width * TILE - x,
      y: height * TILE - y,
    });
    for (const owner of [0, 1] as const) {
      state.explored[owner].fill(1);
      for (const point of [north, south]) {
        const { x, y } = owner === 0 ? point : mirror(point);
        state.explored[owner][
          Math.floor(y / TILE) * width + Math.floor(x / TILE)
        ] = 0;
      }
    }
    const start = tileCenter(28, 21);
    const blue = scoutingUnit(state, 0, start);
    const red = scoutingUnit(state, 1, mirror(start));
    step(state);
    expect(blue.order).toEqual({ type: "move", destination: north });
    expect(red.order).toEqual({ type: "move", destination: mirror(north) });
  });

  it("chooses a different destination after its path becomes unreachable", () => {
    const state = createGame();
    state.entities = state.entities.filter(
      (entity) => entity.kind === "headquarters",
    );
    const { width, terrain, elevation } = state.map;
    terrain.fill(TERRAIN_OPEN);
    elevation!.fill(0);
    state.explored[0].fill(1);
    const east = tileCenter(38, 20);
    const west = tileCenter(16, 20);
    state.explored[0][20 * width + 38] = 0;
    state.explored[0][20 * width + 16] = 0;
    const scout = scoutingUnit(state, 0, tileCenter(28, 20));

    step(state);
    expect(scout.order).toEqual({ type: "move", destination: east });
    for (let y = 19; y <= 21; y++)
      for (let x = 37; x <= 39; x++)
        if (x !== 38 || y !== 20) terrain[y * width + x] = TERRAIN_ROCK;
    step(state);
    step(state);
    expect(scout.order).toEqual({ type: "move", destination: west });
  });

  it("leaves a route when a stationary unit blocks its progress", () => {
    const state = createGame();
    state.entities = state.entities.filter(
      (entity) => entity.kind === "headquarters",
    );
    const { width, terrain, elevation } = state.map;
    terrain.fill(TERRAIN_ROCK);
    elevation!.fill(0);
    for (let x = 15; x <= 39; x++) terrain[20 * width + x] = TERRAIN_OPEN;
    state.explored[0].fill(1);
    const east = tileCenter(38, 20);
    const west = tileCenter(16, 20);
    state.explored[0][20 * width + 38] = 0;
    state.explored[0][20 * width + 16] = 0;
    const scout = scoutingUnit(state, 0, tileCenter(28, 20));
    const blocker = spawnEntity(state, "tank", 1, tileCenter(30, 20));
    blocker.weapon!.nextAttack = 1_000_000;

    step(state);
    expect(scout.order).toEqual({ type: "move", destination: east });
    advance(state, 95);
    expect(scout.order).toEqual({ type: "move", destination: west });
    expect(state.explored[0][20 * width + 38]).toBe(0);
  });

  it("does not use an unseen enemy building to choose a destination", () => {
    const state = createGame();
    state.entities = state.entities.filter(
      (entity) => entity.kind === "headquarters",
    );
    state.map.terrain.fill(TERRAIN_OPEN);
    state.map.elevation!.fill(0);
    state.explored[0].fill(1);
    state.explored[0][20 * state.map.width + 38] = 0;
    const destination = tileCenter(38, 20);
    const scout = scoutingUnit(state, 0, tileCenter(28, 20));
    spawnEntity(state, "wall", 1, destination);

    step(state);
    expect(scout.order).toEqual({ type: "move", destination });
    expect(state.explored[0][20 * state.map.width + 38]).toBe(0);
    step(state);
    expect(scout.movement?.path.at(-1)).toEqual(destination);
  });

  it("honors a direct stop order instead of restarting the automatic route", () => {
    const { state, scout } = deployScout(0);
    expect(scout.scoutNavigation).toBeDefined();
    expect(
      submitCommand(state, {
        type: "stop",
        playerId: 0,
        tick: state.tick,
        entityIds: [scout.id],
      }).ok,
    ).toBe(true);
    advance(state, 25);
    expect(scout.scoutNavigation).toBeUndefined();
    expect(scout.order).toEqual({ type: "idle" });
  });

  it("rejects direct attacks and leaves nearby enemies unharmed while idle or moving", () => {
    const state = createGame();
    state.map.terrain.fill(TERRAIN_OPEN);
    state.map.elevation!.fill(0);
    state.explored[0].fill(1);
    const scout = spawnEntity(state, "scout", 0, tileCenter(28, 20));
    const enemy = spawnEntity(state, "tank", 1, tileCenter(29, 20));
    enemy.weapon!.nextAttack = 1_000_000;
    expect(
      submitCommand(state, {
        type: "attack",
        playerId: 0,
        tick: state.tick,
        entityIds: [scout.id],
        targetId: enemy.id,
      }),
    ).toEqual({ ok: false, reason: "Selected units cannot attack." });
    advance(state, 25);
    expect(scout.order.type).toBe("idle");
    expect(enemy.health).toBe(DEFINITIONS.tank.health);

    const destination = tileCenter(26, 20);
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: state.tick,
        entityIds: [scout.id],
        destination,
      }).ok,
    ).toBe(true);
    advance(state, 30);
    expect(scout.order.type).toBe("idle");
    expect(Math.floor(scout.x / TILE)).toBe(26);
    expect(enemy.health).toBe(DEFINITIONS.tank.health);
  });

  it("resumes the same route and exploration after a mid-route snapshot", () => {
    const { state, scout } = deployScout(0);
    advance(state, 25);
    expect(scout.order.type).toBe("move");
    const restored = restore(serialize(state));
    advance(state, 100);
    advance(restored, 100);
    expect(hashState(restored)).toBe(hashState(state));
  });
});
