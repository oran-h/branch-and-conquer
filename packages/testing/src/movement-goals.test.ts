import { expect, it } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import { TILE } from "@bac/shared";
import { createGame, spawnEntity, step, submitCommand } from "@bac/simulation";
import { findPathTo, nearestWalkable } from "../../simulation/src/pathfinding";
import { move } from "../../simulation/src/systems/movement";

it("distinguishes traffic from an unreachable point and finishes the move when traffic clears", () => {
  const state = createGame();
  state.entities = [];
  state.map.terrain.fill(1);
  const y = 6;
  for (let x = 5; x <= 9; x++) state.map.terrain[y * state.map.width + x] = 0;
  const unit = spawnEntity(state, "soldier", 0, tileCenter(5, y));
  const blocker = spawnEntity(state, "soldier", 0, tileCenter(6, y));
  const destination = tileCenter(9, y);
  const results = Array.from({ length: 30 }, () =>
    move(state, unit, destination),
  );
  expect(results).toContain("blocked");
  expect(results).not.toContain("unreachable");
  state.entities = [unit];
  let result;
  for (let tick = 0; tick < 100 && result !== "arrived"; tick++)
    result = move(state, unit, destination);
  expect(result).toBe("arrived");
  state.map.terrain[y * state.map.width + 7] = 1;
  expect(move(state, unit, blocker)).toBe("unreachable");
});

it("finds an alternate action tile without cutting a terrain corner or entering an occupied goal", () => {
  const state = createGame();
  state.entities = [];
  state.map.terrain.fill(1);
  const { width, terrain } = state.map;
  for (const [x, y] of [
    [5, 5],
    [6, 6],
    [5, 4],
    [4, 4],
    [4, 3],
  ] as const)
    terrain[y * width + x] = 0;
  const start = tileCenter(5, 5);
  const acrossCorner = tileCenter(6, 6);
  const occupiedGoal = tileCenter(4, 4);
  const openGoal = tileCenter(4, 3);
  const matches = (point: typeof start) =>
    [acrossCorner, occupiedGoal, openGoal].some(
      ({ x, y }) => point.x === x && point.y === y,
    );
  expect(findPathTo(state, start, matches)).toEqual([
    tileCenter(5, 4),
    occupiedGoal,
  ]);
  // Keep an alternate path lit so the occupied action tile isn't needed to
  // reach the open one.
  terrain[3 * width + 5] = 0;
  expect(findPathTo(state, start, matches, new Set([4 * width + 4]))).toEqual([
    tileCenter(5, 4),
    tileCenter(5, 3),
    openGoal,
  ]);
});

it("reaches firing range across an impassable wall and pursues a target that retreats", () => {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.map.terrain.fill(0);
  for (let y = 0; y < state.map.height; y++)
    state.map.terrain[y * state.map.width + 20] = 1;
  const attacker = spawnEntity(state, "soldier", 0, tileCenter(15, 8));
  const target = spawnEntity(state, "tank", 1, tileCenter(21, 8));
  target.weapon!.nextAttack = 10_000;
  state.explored[0].fill(1);
  expect(
    submitCommand(state, {
      type: "attack",
      playerId: 0,
      tick: 0,
      targetId: target.id,
      entityIds: [attacker.id],
    }).ok,
  ).toBe(true);
  for (let i = 0; i < 120 && target.health === target.maxHealth; i++)
    step(state);
  expect(target.health).toBeLessThan(target.maxHealth);
  expect(attacker.x).toBeLessThan(20 * TILE);

  const before = target.health;
  target.y += 5 * TILE;
  for (let i = 0; i < 140 && target.health === before; i++) step(state);
  expect(target.health).toBeLessThan(before);
  expect(attacker.x).toBeLessThan(20 * TILE);
  expect(
    Math.hypot(attacker.x - target.x, attacker.y - target.y),
  ).toBeLessThanOrEqual(
    DEFINITIONS.soldier.weapon!.range + DEFINITIONS.tank.radius,
  );
});

it("banks partial cargo when the old fixed approach is cut off", () => {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.map.terrain.fill(0);
  const hq = state.entities.find((entity) => entity.owner === 0)!;
  // Leave the old point-search destination walkable but isolate it, so the
  // Harvester must choose another tile within delivery range.
  const oldApproach = nearestWalkable(state, hq)!;
  const x = Math.floor(oldApproach.x / TILE);
  const y = Math.floor(oldApproach.y / TILE);
  for (const [dx, dy] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ] as const)
    state.map.terrain[(y + dy) * state.map.width + x + dx] = 1;
  const worker = spawnEntity(state, "harvester", 0, {
    x: hq.x + 4 * TILE,
    y: hq.y,
  });
  worker.cargo = 37;
  const credits = state.players[0].credits;
  expect(
    submitCommand(state, {
      type: "return-cargo",
      playerId: 0,
      tick: 0,
      harvesterId: worker.id,
    }).ok,
  ).toBe(true);
  for (let i = 0; i < 160 && worker.cargo > 0; i++) step(state);
  expect(worker.cargo).toBe(0);
  expect(state.players[0].credits).toBe(credits + 37);
});
