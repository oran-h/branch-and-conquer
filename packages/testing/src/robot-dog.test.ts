import { describe, expect, it } from "vitest";
import {
  BASE_BLAST_CHARGE_TICKS,
  DEFINITIONS,
  MINE_DAMAGE,
  ROBOT_DOG_DISARM_TICKS,
  tileCenter,
} from "@bac/content";
import {
  ELEVATION_HIGH_GROUND,
  ELEVATION_PLAIN,
  TERRAIN_RAMP,
  TICKS_PER_SECOND,
  type Entity,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import {
  createGame,
  headquarters,
  observe,
  restore,
  seesTile,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
} from "@bac/simulation";
import { advance } from "./index";

function scenario() {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.map.terrain.fill(0);
  state.map.elevation?.fill(ELEVATION_PLAIN);
  state.map.vantagePoints = [];
  for (const explored of state.explored) explored.fill(1);
  return state;
}

function addMine(
  state: GameState,
  owner: PlayerId,
  tileX: number,
  tileY: number,
) {
  const mine = { id: state.nextId++, owner, tileX, tileY };
  state.mines.push(mine);
  return mine;
}

function orderDisarm(
  state: GameState,
  dog: Entity,
  mineId: number,
  tick = state.tick,
) {
  return submitCommand(state, {
    type: "disarm-mine",
    playerId: dog.owner,
    dogId: dog.id,
    mineId,
    tick,
  });
}

function waitForDisarm(state: GameState, dog: Entity): number {
  for (let i = 0; i < 400; i++) {
    if (dog.order.type === "disarm-mine" && dog.order.completesAt !== null)
      return dog.order.completesAt;
    step(state);
  }
  throw new Error(`Robot Dog did not reach the mine from ${dog.x},${dog.y}`);
}

function stop(state: GameState, unit: Entity) {
  expect(
    submitCommand(state, {
      type: "stop",
      playerId: unit.owner,
      entityIds: [unit.id],
      tick: state.tick,
    }).ok,
  ).toBe(true);
}

function guard(state: GameState, x: number, y: number, suppressFire = true) {
  const sentinel = spawnEntity(state, "soldier", 1, tileCenter(x, y));
  if (suppressFire) sentinel.weapon!.nextAttack = 10_000;
  return sentinel;
}

function guardedCorridors(exposeDetour = false, lone = false) {
  const state = scenario();
  const { width, terrain } = state.map;
  terrain.fill(1);
  const open = (x: number, y: number) => {
    terrain[y * width + x] = 0;
  };
  for (let x = 12; x <= 22; x++) {
    open(x, 6);
    open(x, 10);
  }
  for (let y = 6; y <= 10; y++) {
    open(12, y);
    open(22, y);
  }
  const dog = spawnEntity(
    state,
    "robot-dog",
    0,
    tileCenter(lone ? 19 : 12, 10),
  );
  const mine = addMine(state, 1, 22, 10);
  // Without a scout, the approaching dog must detect the mine itself.
  if (!lone) spawnEntity(state, "robot-dog", 0, tileCenter(23, 11));
  open(21, 13);
  const westernGuard = guard(state, 21, 13);
  if (exposeDetour) {
    open(16, 3);
    guard(state, 16, 3);
  }
  expect(orderDisarm(state, dog, mine.id).ok).toBe(true);
  return { state, mine, dog, westernGuard };
}

function shippedMineDetour(owner: PlayerId) {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const enemy = owner === 0 ? 1 : 0;
  for (const x of [15, 17]) {
    const guard = spawnEntity(state, "soldier", enemy, tileCenter(x, 19));
    expect(
      submitCommand(state, {
        type: "place-mine",
        playerId: enemy,
        tick: state.tick,
        sentinelId: guard.id,
      }).ok,
    ).toBe(true);
    step(state);
    state.entities = state.entities.filter((e) => e.id !== guard.id);
  }
  const target = state.mines[0]!;
  const blocker = state.mines[1]!;
  expect(target.tileX).toBe(15);
  expect(blocker.tileX).toBe(17);
  const dog = spawnEntity(state, "robot-dog", owner, tileCenter(19, 19));
  expect(observe(state, owner).mines).toContain(blocker);
  expect(orderDisarm(state, dog, target.id!).ok).toBe(true);

  for (
    let ticks = 0;
    ticks < 100 && observe(state, owner).mines.includes(blocker);
    ticks++
  )
    step(state);
  expect(observe(state, owner).mines).not.toContain(blocker);
  expect(dog.order).toMatchObject({
    type: "disarm-mine",
    mineId: target.id,
    completesAt: null,
  });
  return { state, dog, target, blocker };
}

describe("Robot Dog", () => {
  it("charges 200 credits and produces a dog in half the Sentinel's training ticks", () => {
    const state = scenario();
    const hq = headquarters(state, 0)!;
    const request = () =>
      submitCommand(state, {
        type: "produce",
        kind: "robot-dog",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq.id,
      });
    state.players[0].credits = 199;
    expect(request().ok).toBe(false);
    state.players[0].credits++;
    expect(request().ok).toBe(true);
    const ticks = DEFINITIONS.soldier.buildTicks / 2;
    expect(DEFINITIONS["robot-dog"].buildTicks).toBe(ticks);
    advance(state, ticks - 1);
    expect(state.players[0].credits).toBe(0);
    expect(state.entities.some((e) => e.kind === "robot-dog")).toBe(false);
    step(state);
    expect(state.entities.find((e) => e.kind === "robot-dog")).toMatchObject({
      owner: 0,
      order: { type: "idle" },
    });
  });

  it.each([false, true])(
    "takes the safer detour to the mine when detour exposure is %s",
    (exposeDetour) => {
      const { state, dog, mine } = guardedCorridors(exposeDetour);
      waitForDisarm(state, dog);
      // The western approach is much shorter, but sits in the Sentinel's
      // weapon range throughout the five-second disarm. The northern guard,
      // when present, makes the detour exposed in transit as well.
      expect(tileOf(dog)).toEqual({ tileX: mine.tileX, tileY: mine.tileY - 1 });
      expect(dog.health).toBe(dog.maxHealth);
    },
  );

  it("completes a lone Dog's safer detour after losing sight of the mine", () => {
    const { state, dog, mine } = guardedCorridors(false, true);
    expect(observe(state, dog.owner).mines).toContain(mine);
    for (
      let ticks = 0;
      ticks < 100 && observe(state, dog.owner).mines.includes(mine);
      ticks++
    )
      step(state);
    expect(observe(state, dog.owner).mines).not.toContain(mine);
    expect(dog.order).toMatchObject({
      type: "disarm-mine",
      mineId: mine.id,
      completesAt: null,
    });

    const resumed = restore(serialize(state));
    const resumedDog = resumed.entities.find((entity) => entity.id === dog.id)!;
    const finish = waitForDisarm(resumed, resumedDog);
    expect(tileOf(resumedDog)).toEqual({
      tileX: mine.tileX,
      tileY: mine.tileY - 1,
    });
    advance(resumed, finish - resumed.tick);
    expect(resumed.mines).toContainEqual(mine);
    step(resumed);
    expect(resumed.mines).toEqual([]);
    expect(resumedDog.order).toEqual({ type: "idle" });
    expect(resumedDog.health).toBe(dog.maxHealth);
  });

  it.each([0, 1] as const)(
    "disarms a reachable mine after taking the longer route on Verdant Divide for owner %s",
    (owner) => {
      const { state, dog, blocker } = shippedMineDetour(owner);
      const enemy = owner === 0 ? 1 : 0;
      state.explored[enemy].fill(1);
      const visibleOrder = (viewer: PlayerId) =>
        observe(state, viewer).entities.find((entity) => entity.id === dog.id)!
          .order;
      expect(visibleOrder(enemy)).toHaveProperty("type", "disarm-mine");
      expect(visibleOrder(enemy)).not.toHaveProperty("knownMineTiles");
      expect(visibleOrder(owner)).toHaveProperty("knownMineTiles", [
        { tileX: blocker.tileX, tileY: blocker.tileY },
      ]);
      const snapshot = serialize(state);
      const loaded = restore(snapshot);
      expect(serialize(loaded)).toBe(snapshot);
      for (const game of [state, loaded]) {
        for (let ticks = 0; ticks < 1000 && game.mines.length === 2; ticks++)
          step(game);
        expect(game.mines).toEqual([blocker]);
        expect(game.entities.find((e) => e.id === dog.id)).toMatchObject({
          health: dog.maxHealth,
          order: { type: "idle" },
        });
      }
      expect(serialize(loaded)).toBe(serialize(state));
    },
  );

  it.each(["removed", "replaced"] as const)(
    "does not learn that a remembered blocker was %s until it can see the tile",
    (change) => {
      const { state, dog, blocker } = shippedMineDetour(0);
      const edited = restore(serialize(state));
      edited.mines = edited.mines.filter((mine) => mine.id !== blocker.id);
      if (change === "replaced")
        addMine(edited, blocker.owner, blocker.tileX, blocker.tileY);
      const loaded = restore(serialize(edited));
      const loadedDog = loaded.entities.find((entity) => entity.id === dog.id)!;
      let hiddenTicks = 0;
      while (
        !seesTile(dog, blocker.tileX, blocker.tileY) &&
        hiddenTicks < 500
      ) {
        expect(loadedDog).toEqual(dog);
        step(state);
        step(loaded);
        hiddenTicks++;
      }
      expect(hiddenTicks).toBeGreaterThan(10);
      expect(seesTile(dog, blocker.tileX, blocker.tileY)).toBe(true);
      step(state);
      step(loaded);
      const tile = { tileX: blocker.tileX, tileY: blocker.tileY };
      expect(dog.order).toMatchObject({ knownMineTiles: [tile] });
      if (change === "removed")
        expect(loadedDog.order).not.toHaveProperty("knownMineTiles");
      else expect(loadedDog.order).toMatchObject({ knownMineTiles: [tile] });
    },
  );

  it("detonates its target if a Base Blast kills the Dog on the final disarm tick", () => {
    const state = scenario();
    const hq = headquarters(state, 0)!;
    const { tileX, tileY } = tileOf(hq);
    const mine = addMine(state, 0, tileX + 4, tileY);
    const dog = spawnEntity(
      state,
      "robot-dog",
      1,
      tileCenter(tileX + 3, tileY),
    );
    expect(orderDisarm(state, dog, mine.id).ok).toBe(true);
    const finish = waitForDisarm(state, dog);
    advance(state, finish + 1 - BASE_BLAST_CHARGE_TICKS - state.tick);
    expect(
      submitCommand(state, {
        type: "base-blast",
        playerId: 0,
        headquartersId: hq.id,
        tick: state.tick,
      }).ok,
    ).toBe(true);
    advance(state, finish - state.tick);
    expect(state.mines).toContain(mine);
    expect(dog.health).toBe(dog.maxHealth);
    step(state);
    expect(state.entities).not.toContain(dog);
    expect(state.mines).toEqual([]);
    expect(
      state.events.some((event) => event.type === "mine-disarm-blast"),
    ).toBe(true);
  });

  it("approaches a high-ground mine through the ramp instead of its cliff", () => {
    const state = scenario();
    const { elevation, width, terrain } = state.map;
    const mine = addMine(state, 1, 23, 22);
    const dog = spawnEntity(state, "robot-dog", 0, tileCenter(19, 22));
    for (let y = 0; y < state.map.height; y++)
      for (let x = 21; x < width; x++)
        elevation![y * width + x] = ELEVATION_HIGH_GROUND;
    terrain[24 * width + 21] = TERRAIN_RAMP;
    expect(orderDisarm(state, dog, mine.id).ok).toBe(true);
    let crossedThroughRamp = false;
    for (let ticks = 0; ticks < 150; ticks++) {
      step(state);
      const location = tileOf(dog);
      if (location.tileX === 21 && location.tileY === 24)
        crossedThroughRamp = true;
      if (dog.order.type === "disarm-mine" && dog.order.completesAt !== null)
        break;
    }
    expect(crossedThroughRamp).toBe(true);
    expect(dog.order).toMatchObject({
      type: "disarm-mine",
      mineId: mine.id,
      completesAt: expect.any(Number),
    });
  });

  it("cannot tell that an unseen target was replaced until it returns to sight", () => {
    const { state, dog, mine } = guardedCorridors(false, true);
    for (
      let ticks = 0;
      ticks < 100 && observe(state, dog.owner).mines.includes(mine);
      ticks++
    )
      step(state);
    expect(observe(state, dog.owner).mines).not.toContain(mine);
    const edited = restore(serialize(state));
    edited.mines = [];
    const replacement = addMine(edited, mine.owner, mine.tileX, mine.tileY);
    const changed = restore(serialize(edited));
    const changedDog = changed.entities.find((entity) => entity.id === dog.id)!;
    for (let ticks = 0; ticks < 400; ticks++) {
      step(state);
      step(changed);
      if (observe(state, dog.owner).mines.includes(mine)) break;
      expect(changedDog).toEqual(dog);
    }
    expect(observe(state, dog.owner).mines).toContain(mine);
    expect(observe(changed, dog.owner).mines).toContainEqual(replacement);
    step(changed);
    expect(changedDog.order).toEqual({ type: "idle" });
    expect(changed.mines).toEqual([replacement]);
  });

  it("restores a legacy approach using the original mine ID", () => {
    const { state, dog, mine } = guardedCorridors(false, true);
    step(state);
    expect(dog.movement!.path).not.toHaveLength(0);
    const snapshot = JSON.stringify(
      {
        ...state,
        entities: state.entities.map(({ movement, weapon, ...entity }) => ({
          ...entity,
          path: movement?.path ?? [],
          pathGoal: movement?.pathGoal ?? "",
          blockedTicks: movement?.blockedTicks ?? 0,
          nextAttack: weapon?.nextAttack ?? 0,
        })),
      },
      (key, value) => (key === "mineTile" ? undefined : value),
    );
    const resumed = restore(snapshot);
    const resumedDog = resumed.entities.find((entity) => entity.id === dog.id)!;
    expect(resumedDog.movement).toEqual(dog.movement);
    expect(resumedDog.order).toMatchObject({
      type: "disarm-mine",
      mineId: mine.id,
      mineTile: { tileX: mine.tileX, tileY: mine.tileY },
    });
    const finish = waitForDisarm(resumed, resumedDog);
    advance(resumed, finish - resumed.tick + 1);
    expect(resumed.mines).toEqual([]);
  });

  it("replans toward the other side of the mine when the guard moves", () => {
    const { state, mine, dog, westernGuard } = guardedCorridors();
    advance(state, 25);
    expect(tileOf(dog).tileY).toBeLessThan(10);

    // Move the sentry from covering the west approach to the northeast.
    // Both corridors stay open, so only their exposure changes.
    const { width, terrain } = state.map;
    terrain[7 * width + 24] = 0;
    Object.assign(westernGuard, tileCenter(24, 7));

    waitForDisarm(state, dog);
    expect(tileOf(dog)).toEqual({ tileX: mine.tileX - 1, tileY: mine.tileY });
  });

  it("routes around other enemy mines and keeps them armed", () => {
    const state = scenario();
    const dog = spawnEntity(state, "robot-dog", 0, tileCenter(12, 10));
    const obstacle = addMine(state, 1, 14, 10);
    const target = addMine(state, 1, 17, 10);
    expect(orderDisarm(state, dog, target.id).ok).toBe(true);
    const finish = waitForDisarm(state, dog);
    advance(state, finish - state.tick + 1);
    expect(state.mines).toEqual([obstacle]);
    expect(dog.health).toBe(dog.maxHealth);
  });

  it("waits for a physically blocked route and continues when the passage clears", () => {
    const state = scenario();
    const { width, terrain } = state.map;
    terrain.fill(1);
    for (let x = 12; x <= 17; x++) terrain[10 * width + x] = 0;
    const dog = spawnEntity(state, "robot-dog", 0, tileCenter(12, 10));
    const blocker = spawnEntity(state, "harvester", 0, tileCenter(14, 10));
    stop(state, blocker);
    const mine = addMine(state, 1, 17, 10);
    expect(orderDisarm(state, dog, mine.id).ok).toBe(true);
    advance(state, 30);
    expect(dog.order).toMatchObject({ type: "disarm-mine", completesAt: null });
    expect(tileOf(dog)).toEqual({ tileX: 12, tileY: 10 });
    terrain[9 * width + 14] = 0;
    Object.assign(blocker, tileCenter(14, 9));
    waitForDisarm(state, dog);
    expect(tileOf(dog)).toEqual({ tileX: 16, tileY: 10 });
  });

  it.each([0, 1] as const)(
    "clears a mine after exactly five seconds for player %i and can clear a second",
    (owner) => {
      const state = scenario();
      const dog = spawnEntity(state, "robot-dog", owner, tileCenter(16, 10));
      const enemy = owner === 0 ? 1 : 0;
      const mine = addMine(state, enemy, 17, 10);
      const nextMine = addMine(state, enemy, 20, 10);
      expect(orderDisarm(state, dog, mine.id).ok).toBe(true);
      const start = state.tick;
      step(state);
      expect(dog.order).toEqual({
        type: "disarm-mine",
        mineId: mine.id,
        mineTile: { tileX: mine.tileX, tileY: mine.tileY },
        completesAt: start + 5 * TICKS_PER_SECOND,
      });
      const origin = { x: dog.x, y: dog.y };
      advance(state, ROBOT_DOG_DISARM_TICKS - 1);
      expect(state.mines).toContain(mine);
      expect(dog).toMatchObject(origin);
      step(state);
      expect(state.mines).toEqual([nextMine]);
      expect(dog).toMatchObject({
        ...origin,
        health: dog.maxHealth,
        order: { type: "idle" },
      });
      expect(orderDisarm(state, dog, nextMine.id).ok).toBe(true);
      waitForDisarm(state, dog);
      advance(state, ROBOT_DOG_DISARM_TICKS);
      expect(state.mines).toEqual([]);
    },
  );

  it("leaves the mine armed if the dog is killed en route", () => {
    const state = scenario();
    const dog = spawnEntity(state, "robot-dog", 0, tileCenter(16, 10));
    const mine = addMine(state, 1, 21, 10);
    expect(orderDisarm(state, dog, mine.id).ok).toBe(true);
    step(state);
    expect(dog.order).toMatchObject({ type: "disarm-mine", completesAt: null });

    const enemy = guard(state, 16, 12, false);
    dog.health = DEFINITIONS.soldier.weapon!.damage;
    expect(
      submitCommand(state, {
        type: "attack",
        playerId: 1,
        entityIds: [enemy.id],
        targetId: dog.id,
        tick: state.tick,
      }).ok,
    ).toBe(true);
    step(state);
    expect(state.entities).not.toContain(dog);
    expect(state.mines).toEqual([mine]);
    expect(state.events.some((e) => e.type === "mine-disarm-blast")).toBe(
      false,
    );
  });

  it.each([false, true])(
    "detonates without collateral if the dog is killed during disarm (final tick: %s)",
    (finalTick) => {
      const state = scenario();
      const dog = spawnEntity(state, "robot-dog", 0, tileCenter(16, 10));
      const mine = addMine(state, 1, 17, 10);
      const teammate = spawnEntity(state, "harvester", 0, tileCenter(17, 9));
      stop(state, teammate);
      expect(orderDisarm(state, dog, mine.id).ok).toBe(true);
      const finish = waitForDisarm(state, dog);
      if (finalTick) advance(state, finish - state.tick);

      const enemy = guard(state, 16, 12, false);
      dog.health = DEFINITIONS.soldier.weapon!.damage;
      expect(
        submitCommand(state, {
          type: "attack",
          playerId: 1,
          entityIds: [enemy.id],
          targetId: dog.id,
          tick: state.tick,
        }).ok,
      ).toBe(true);
      step(state);

      expect(state.entities).not.toContain(dog);
      expect(state.mines).toHaveLength(0);
      expect(teammate.health).toBe(teammate.maxHealth);
      expect(enemy.health).toBe(enemy.maxHealth);
      expect(
        state.events.filter((e) => e.type === "mine-disarm-blast"),
      ).toEqual([
        expect.objectContaining({ to: tileCenter(mine.tileX, mine.tileY) }),
      ]);
    },
  );

  it("preserves a countdown on a duplicate order and cancels it on Stop", () => {
    const state = scenario();
    const dog = spawnEntity(state, "robot-dog", 0, tileCenter(16, 10));
    const mine = addMine(state, 1, 17, 10);
    expect(orderDisarm(state, dog, mine.id).ok).toBe(true);
    const finish = waitForDisarm(state, dog);
    advance(state, 20);
    orderDisarm(state, dog, mine.id);
    step(state);
    expect(dog.order).toMatchObject({
      type: "disarm-mine",
      completesAt: finish,
    });

    stop(state, dog);
    advance(state, ROBOT_DOG_DISARM_TICKS);
    expect(state.mines).toEqual([mine]);
    expect(dog.order.type).toBe("idle");
    expect(state.events.some((e) => e.type === "mine-disarm-blast")).toBe(
      false,
    );
  });

  it("retargets to a different mine and only removes the new target", () => {
    const state = scenario();
    const dog = spawnEntity(state, "robot-dog", 0, tileCenter(16, 10));
    const original = addMine(state, 1, 17, 10);
    const replacement = addMine(state, 1, 16, 9);
    expect(orderDisarm(state, dog, original.id).ok).toBe(true);
    const originalFinish = waitForDisarm(state, dog);
    advance(state, 40);
    expect(orderDisarm(state, dog, replacement.id).ok).toBe(true);
    step(state);
    const replacementFinish = waitForDisarm(state, dog);
    expect(replacementFinish).toBeGreaterThan(originalFinish);
    advance(state, replacementFinish - state.tick + 1);
    expect(state.mines).toEqual([original]);
  });

  it("resumes the in-progress disarm deterministically and clears a shared target once", () => {
    const state = scenario();
    const mine = addMine(state, 1, 17, 10);
    const first = spawnEntity(state, "robot-dog", 0, tileCenter(16, 10));
    const second = spawnEntity(state, "robot-dog", 0, tileCenter(18, 10));
    expect(orderDisarm(state, first, mine.id).ok).toBe(true);
    expect(orderDisarm(state, second, mine.id).ok).toBe(true);
    const finish = waitForDisarm(state, first);
    advance(state, 32);
    const saved = restore(serialize(state));
    const remaining = finish - state.tick + 1;
    advance(state, remaining + 1);
    advance(saved, remaining + 1);
    expect(state.mines).toHaveLength(0);
    expect(first.order.type).toBe("idle");
    expect(second.order.type).toBe("idle");
    expect(serialize(saved)).toBe(serialize(state));
  });

  it("lets a crossing ground unit trigger the mine on the last disarm tick", () => {
    const state = scenario();
    const dog = spawnEntity(state, "robot-dog", 0, tileCenter(16, 10));
    const mine = addMine(state, 1, 17, 10);
    expect(orderDisarm(state, dog, mine.id).ok).toBe(true);
    const finish = waitForDisarm(state, dog);
    advance(state, finish - state.tick);
    const harvester = spawnEntity(state, "harvester", 0, tileCenter(17, 10));
    stop(state, harvester);
    step(state);
    expect(harvester.health).toBe(harvester.maxHealth - MINE_DAMAGE);
    expect(dog.health).toBe(dog.maxHealth);
    expect(state.mines).toHaveLength(0);
  });

  it("assigns existing mines an identity when loading a legacy snapshot", () => {
    const state = scenario();
    const dog = spawnEntity(state, "robot-dog", 0, tileCenter(16, 10));
    state.mines = [
      { owner: 1, tileX: 17, tileY: 10 },
      { owner: 1, tileX: 20, tileY: 10 },
    ];
    const restored = restore(serialize(state));
    const [first, second] = restored.mines;
    expect(first?.id).toEqual(expect.any(Number));
    expect(second?.id).toEqual(expect.any(Number));
    expect(first?.id).not.toBe(second?.id);
    expect(restored.nextId).toBeGreaterThan(second!.id!);
    const restoredDog = restored.entities.find((e) => e.id === dog.id)!;
    expect(orderDisarm(restored, restoredDog, first!.id!).ok).toBe(true);
    advance(restored, ROBOT_DOG_DISARM_TICKS + 1);
    expect(restored.mines).toEqual([second]);
  });

  it.each([0, 1] as const)(
    "mine visibility belongs to living Robot Dogs, and hidden IDs cannot be targeted for player %i",
    (owner) => {
      const state = scenario();
      const enemy = owner === 0 ? 1 : 0;
      const mine = addMine(state, enemy, 20, 10);
      spawnEntity(state, "soldier", owner, tileCenter(19, 10));
      const dog = spawnEntity(state, "robot-dog", owner, tileCenter(14, 10));
      expect(observe(state, owner).mines).not.toContain(mine);
      expect(orderDisarm(state, dog, mine.id)).toEqual(
        orderDisarm(state, dog, 9999),
      );
      expect(orderDisarm(state, dog, mine.id).ok).toBe(false);

      Object.assign(dog, tileCenter(15, 10));
      expect(observe(state, owner).mines).toContain(mine);
      expect(orderDisarm(state, dog, mine.id, state.tick + 2).ok).toBe(true);
      const restored = restore(serialize(state));
      expect(observe(restored, owner).mines).toContainEqual(mine);

      Object.assign(dog, tileCenter(14, 10));
      expect(observe(state, owner).mines).not.toContain(mine);
      advance(state, 3);
      expect(dog.order.type).toBe("idle");
      expect(state.mines).toContain(mine);
      Object.assign(dog, tileCenter(19, 10));
      dog.health = 0;
      expect(observe(state, owner).mines).not.toContain(mine);
    },
  );

  it("preserves owner-only placement checks when an enemy mine is hidden", () => {
    const state = scenario();
    const { tileX, tileY } = addMine(state, 1, 20, 16);
    const unit = spawnEntity(state, "soldier", 0, tileCenter(tileX, tileY));
    expect(observe(state, 0).mines).toHaveLength(0);
    expect(
      submitCommand(state, {
        type: "place-mine",
        playerId: 0,
        tick: state.tick,
        sentinelId: unit.id,
      }).ok,
    ).toBe(true);
    step(state);
    expect(unit.health).toBe(unit.maxHealth - MINE_DAMAGE);
    expect(state.mines).toEqual([
      { owner: 0, tileX, tileY, id: expect.any(Number) },
    ]);
  });

  it("rejects invalid orders and never disarms a replacement on the same tile from a stale command", () => {
    const state = scenario();
    const dog = spawnEntity(state, "robot-dog", 0, tileCenter(16, 10));
    const friend = addMine(state, 0, 16, 9);
    const enemy = addMine(state, 1, 17, 10);
    const soldier = spawnEntity(state, "soldier", 0, tileCenter(12, 10));
    expect(orderDisarm(state, dog, friend.id).ok).toBe(false);
    expect(orderDisarm(state, dog, Number.NaN).ok).toBe(false);
    expect(orderDisarm(state, soldier, enemy.id).ok).toBe(false);
    expect(
      submitCommand(state, {
        type: "disarm-mine",
        playerId: 1,
        dogId: dog.id,
        mineId: friend.id,
        tick: state.tick,
      }).ok,
    ).toBe(false);
    expect(orderDisarm(state, dog, enemy.id, state.tick + 2).ok).toBe(true);
    state.mines = state.mines.filter((mine) => mine !== enemy);
    const replacement = addMine(state, 1, enemy.tileX, enemy.tileY);
    advance(state, ROBOT_DOG_DISARM_TICKS + 10);
    expect(state.mines).toEqual([friend, replacement]);
    expect(dog.order.type).toBe("idle");
  });
});

describe("Robot Dog snapshot validation", () => {
  function snapshotWithDisarm(owner: PlayerId = 0) {
    const state = scenario();
    const dog = spawnEntity(state, "robot-dog", owner, tileCenter(16, 10));
    const enemy = owner === 0 ? 1 : 0;
    const mine = addMine(state, enemy, 17, 10);
    expect(orderDisarm(state, dog, mine.id).ok).toBe(true);
    const finish = waitForDisarm(state, dog);
    if (dog.order.type !== "disarm-mine") throw new Error("Expected disarm");
    return { state, dog, mine, finish, order: dog.order };
  }

  it.each([null, "11", 0, -1, 1.5, Number.MAX_SAFE_INTEGER])(
    "rejects a present invalid mine ID %s",
    (id) => {
      const { state } = snapshotWithDisarm();
      const snapshot = serialize(state);
      const corrupted = JSON.parse(snapshot);
      corrupted.mines[0].id = id;
      expect(() => restore(JSON.stringify(corrupted))).toThrow(
        "Invalid mine identity",
      );
    },
  );

  it("rejects a mine ID shared with another mine or an allocated entity", () => {
    const { state, dog, mine } = snapshotWithDisarm();
    state.mines.unshift({ ...mine, owner: dog.owner, tileX: 22 });
    expect(() => restore(serialize(state))).toThrow("Invalid mine identity");
    state.mines[0]!.id = dog.id;
    expect(() => restore(serialize(state))).toThrow("Invalid mine identity");
  });

  it("reserves IDs of transport riders, strongpoint occupants and active recon flights when restoring mines", () => {
    const { state } = snapshotWithDisarm();
    const transport = spawnEntity(
      state,
      "troop-transport",
      0,
      tileCenter(9, 9),
    );
    const soldier = spawnEntity(state, "soldier", 0, tileCenter(9, 10));
    expect(
      submitCommand(state, {
        type: "board",
        playerId: 0,
        tick: state.tick,
        transportId: transport.id,
        entityIds: [soldier.id],
      }).ok,
    ).toBe(true);
    expect(
      submitCommand(state, {
        type: "launch-recon",
        playerId: 0,
        tick: state.tick,
        headquartersId: headquarters(state, 0)!.id,
        route: [
          { tileX: 9, tileY: 9 },
          { tileX: 12, tileY: 9 },
        ],
      }).ok,
    ).toBe(true);
    for (let i = 0; i < 20 && !transport.passengers?.length; i++) step(state);
    expect(transport.passengers?.[0]?.id).toBe(soldier.id);
    expect(state.recons).toHaveLength(1);
    const strongpoint = state.garrisons![0]!;
    const occupant = spawnEntity(state, "soldier", 0, tileCenter(29, 5));
    expect(
      submitCommand(state, {
        type: "enter-garrison",
        playerId: 0,
        tick: state.tick,
        entityIds: [occupant.id],
        garrisonId: strongpoint.id,
      }).ok,
    ).toBe(true);
    step(state);
    expect(strongpoint.occupants.map((unit) => unit.id)).toEqual([occupant.id]);
    expect(state.entities.some((unit) => unit.id === occupant.id)).toBe(false);
    const snapshot = serialize(state);
    expect(restore(snapshot).mines).toEqual(state.mines);
    for (const id of [soldier.id, occupant.id, state.recons[0]!.id]) {
      const corrupted = JSON.parse(snapshot);
      corrupted.mines[0].id = id;
      expect(() => restore(JSON.stringify(corrupted))).toThrow(
        "Invalid mine identity",
      );
    }
  });

  it.each([0, 1] as const)(
    "rejects invalid disarm orders and continues the final countdown tick for player %i",
    (owner) => {
      const { state, dog, mine, finish } = snapshotWithDisarm(owner);
      advance(state, finish - state.tick);
      const snapshot = serialize(state);
      const invalidOrders = [
        { mineId: state.nextId },
        { mineId: "1" },
        { mineId: -1 },
        { completesAt: String(finish) },
        { completesAt: finish - 1 },
        { completesAt: finish + ROBOT_DOG_DISARM_TICKS + 1 },
        { completesAt: undefined },
        { mineTile: { tileX: mine.tileX + 1, tileY: mine.tileY } },
      ];
      for (const fields of invalidOrders) {
        const edited = JSON.parse(snapshot);
        Object.assign(
          edited.entities.find((e: Entity) => e.id === dog.id).order,
          fields,
        );
        expect(() => restore(JSON.stringify(edited))).toThrow(
          /Invalid (disarm|mine)/,
        );
      }
      dog.kind = "soldier";
      dog.weapon = { nextAttack: 0 };
      expect(() => restore(serialize(state))).toThrow("Invalid disarm order");
      const restored = restore(snapshot);
      step(restored);
      expect(restored.mines).toHaveLength(0);

      // A legitimate target may already be gone. A legacy mine at the same
      // tile is allocated a new identity even if a saved order remembers it.
      const stale = JSON.parse(snapshot);
      delete stale.mines[0].id;
      const resumed = restore(JSON.stringify(stale));
      expect(resumed.mines[0]?.id).not.toBe(mine.id);
      step(resumed);
      expect(resumed.mines).toHaveLength(1);
    },
  );
});
