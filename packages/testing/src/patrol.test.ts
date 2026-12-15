import { expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import {
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type GameState, type PlayerId } from "@bac/shared";
import { advance } from "./index";

function fixture(owner: PlayerId) {
  const state = createGame();
  state.map.terrain.fill(0);
  const units = state.entities.filter((entity) => entity.owner === owner);
  const soldiers = units.filter(({ kind }) => kind === "soldier");
  const harvester = units.find(({ kind }) => kind === "harvester")!;
  Object.assign(soldiers[0]!, tileCenter(15, 4));
  Object.assign(soldiers[1]!, tileCenter(15, 6));
  return { state, soldiers, harvester };
}

const patrol = (state: GameState, playerId: PlayerId, entityIds: number[]) =>
  submitCommand(state, {
    type: "patrol",
    playerId,
    tick: state.tick,
    entityIds,
    destination: tileCenter(20, 5),
  });

it.each([0, 1] as const)(
  "repeats both legs for player %s and preserves the Harvester task",
  (owner) => {
    const { state, soldiers, harvester } = fixture(owner);
    const selected = soldiers.slice(0, 2);
    const ids = [...selected, harvester].map(({ id }) => id);
    expect(patrol(state, owner, ids)).toEqual({ ok: true });
    step(state);
    expect(harvester.order.type).toBe("harvest");
    expect(selected.map(({ order }) => order)).toEqual(
      [4, 6].map((y) => ({
        type: "patrol",
        origin: tileCenter(15, y),
        destination: tileCenter(20, 5),
        returning: false,
      })),
    );
    const resumed = restore(serialize(state));
    const replay = fixture(owner).state;
    expect(patrol(replay, owner, ids).ok).toBe(true);
    step(replay);
    const reversals = selected.map(() => 0);
    for (let tick = 0; tick < 300; tick++) {
      const previous = selected.map(({ order }) => order);
      step(state);
      step(resumed);
      step(replay);
      selected.forEach(({ order }, index) => {
        if (order !== previous[index]) reversals[index]!++;
      });
    }
    expect(reversals.every((count) => count >= 3)).toBe(true);
    expect(hashState(resumed)).toBe(hashState(state));
    expect(hashState(replay)).toBe(hashState(state));
  },
);

it("fires during the patrol, resumes the route, and accepts replacement orders", () => {
  const { state, soldiers } = fixture(0);
  const unit = soldiers[0]!;
  const enemy = state.entities.find(
    (e) => e.owner === 1 && e.kind === "soldier",
  )!;
  Object.assign(enemy, tileCenter(16, 4));
  state.explored[0][4 * state.map.width + 16] = 1;
  enemy.health = 1;
  expect(patrol(state, 0, [unit.id]).ok).toBe(true);
  const origin = { x: unit.x, y: unit.y };
  step(state);
  expect(enemy.health).toBeLessThanOrEqual(0);
  expect(unit).toMatchObject(origin);
  advance(state, 10);
  expect(unit.order).toMatchObject({ type: "patrol", returning: false });
  expect(unit.x).toBeGreaterThan(origin.x);
  expect(
    submitCommand(state, {
      type: "move",
      playerId: 0,
      tick: state.tick,
      entityIds: [unit.id],
      destination: tileCenter(18, 4),
    }).ok,
  ).toBe(true);
  step(state);
  expect(unit.order.type).toBe("move");
  expect(patrol(state, 0, [unit.id]).ok).toBe(true);
  step(state);
  expect(
    submitCommand(state, {
      type: "stop",
      playerId: 0,
      tick: state.tick,
      entityIds: [unit.id],
    }).ok,
  ).toBe(true);
  step(state);
  expect(unit.order.type).toBe("idle");
});

it("rejects illegal orders and ends a patrol if an endpoint becomes blocked", () => {
  const { state, soldiers, harvester } = fixture(0);
  const { id } = soldiers[0]!;
  const index = 5 * state.map.width + 20;
  state.map.terrain[index] = 1;
  expect(patrol(state, 0, [id])).toEqual({
    ok: false,
    reason: "Choose a reachable patrol destination.",
  });
  expect(patrol(state, 0, [harvester.id]).ok).toBe(false);
  expect(patrol(state, 1, [id]).ok).toBe(false);
  state.map.terrain[index] = 0;
  expect(patrol(state, 0, [id]).ok).toBe(true);
  step(state);
  state.map.terrain[index] = 1;
  step(state);
  expect(soldiers[0]!.order.type).toBe("idle");
});

it("crosses the tile boundary on both legs even when its endpoints are close", () => {
  const { state, soldiers } = fixture(0);
  const unit = soldiers[0]!;
  const boundary = 16 * TILE;
  unit.x = boundary - 20;
  expect(
    submitCommand(state, {
      type: "patrol",
      playerId: 0,
      tick: state.tick,
      entityIds: [unit.id],
      destination: { x: boundary + 20, y: unit.y },
    }).ok,
  ).toBe(true);

  step(state);
  expect(unit.x).toBeGreaterThanOrEqual(boundary);
  expect(unit.order).toMatchObject({ type: "patrol", returning: true });
  step(state);
  expect(unit.x).toBeLessThan(boundary);
  expect(unit.order).toMatchObject({ type: "patrol", returning: false });
});

it("rejects a patrol on the current tile and preserves the existing route", () => {
  const { state, soldiers } = fixture(0);
  const unit = soldiers[0]!;
  expect(patrol(state, 0, [unit.id]).ok).toBe(true);
  step(state);
  const previous = unit.order;
  expect(
    submitCommand(state, {
      type: "patrol",
      playerId: 0,
      tick: state.tick,
      entityIds: [unit.id],
      destination: { x: unit.x, y: unit.y },
    }),
  ).toEqual({ ok: false, reason: "Choose a different tile to patrol." });
  step(state);
  expect(unit.order).toBe(previous);
});

it("holds units already at the destination when the group patrols", () => {
  const { state, soldiers } = fixture(0);
  const [holding, traveling] = [soldiers[0]!, soldiers[1]!];
  const destination = tileCenter(20, 5);
  Object.assign(holding, destination);
  for (const queued of [false, true]) {
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: state.tick,
        entityIds: [holding.id],
        destination: tileCenter(22, 5),
        queued,
      }).ok,
    ).toBe(true);
  }
  expect(patrol(state, 0, [holding.id, traveling.id]).ok).toBe(true);

  advance(state, 10);
  expect(holding).toMatchObject({
    ...destination,
    order: { type: "idle" },
    waypoints: [],
  });
  expect(traveling.order.type).toBe("patrol");
});

it("lets a Gunboat patrol between water tiles under a bridge and refuses land or mixed-domain patrols (#364)", () => {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  // Carve a short river channel with a bridge tile in the middle (terrain 2 = water, 3 = bridge).
  const y = 10;
  for (let x = 20; x <= 26; x++)
    state.map.terrain[y * state.map.width + x] = x === 23 ? 3 : 2;
  const boat = spawnEntity(state, "gunboat", 0, tileCenter(21, y));
  const soldier = spawnEntity(state, "soldier", 0, tileCenter(18, y));

  // Land destination is refused for a ship.
  expect(
    submitCommand(state, {
      type: "patrol",
      playerId: 0,
      tick: state.tick,
      entityIds: [boat.id],
      destination: tileCenter(18, y),
    }),
  ).toEqual({ ok: false, reason: "Choose a reachable patrol destination." });

  // Mixed ship + ground selection cannot reach the same tile.
  for (const destination of [tileCenter(25, y), tileCenter(18, y)]) {
    expect(
      submitCommand(state, {
        type: "patrol",
        playerId: 0,
        tick: state.tick,
        entityIds: [boat.id, soldier.id],
        destination,
      }),
    ).toEqual({ ok: false, reason: "Choose a reachable patrol destination." });
  }

  // Water-to-water patrol across the bridge turns around on both legs.
  expect(
    submitCommand(state, {
      type: "patrol",
      playerId: 0,
      tick: state.tick,
      entityIds: [boat.id],
      destination: tileCenter(25, y),
    }).ok,
  ).toBe(true);
  let turns = 0;
  for (let t = 0; t < 240; t++) {
    const before = boat.order;
    step(state);
    if (
      before.type === "patrol" &&
      boat.order.type === "patrol" &&
      before.returning !== boat.order.returning
    )
      turns++;
  }
  expect(turns).toBeGreaterThanOrEqual(2);
});
