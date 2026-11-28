import { describe, expect, it } from "vitest";
import { DEFINITIONS, POPULATION_LIMIT, tileCenter } from "@bac/content";
import { TICKS_PER_SECOND, type GameState, type PlayerId } from "@bac/shared";
import {
  createGame,
  hashState,
  reinforcementStatus,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { advance } from "./index";

const interval = 25 * TICKS_PER_SECOND;
const recruits = (state: GameState) =>
  state.entities.filter((entity) => entity.kind === "soldier");

function setup(owner: PlayerId = 0) {
  const state = createGame();
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  const outpost = spawnEntity(
    state,
    "reinforcement-outpost",
    owner,
    tileCenter(13, 37),
  );
  return { state, outpost };
}

describe("Reinforcement Outpost", () => {
  it.each([0, 1] as const)(
    "waits for construction and then a full cycle for player %i",
    (owner) => {
      const { state, outpost } = setup(owner);
      const credits = state.players[owner].credits;
      outpost.construction = DEFINITIONS[outpost.kind].buildTicks;
      advance(state, outpost.construction + interval - 1);
      expect(recruits(state)).toHaveLength(0);
      step(state);
      expect(recruits(state)).toHaveLength(1);
      expect(recruits(state)[0]).toMatchObject({
        owner,
        order: { type: "idle" },
      });
      expect(state.players[owner].credits).toBe(credits);
      advance(state, interval);
      expect(recruits(state)).toHaveLength(2);
    },
  );

  it.each([0, 1] as const)(
    "counts strongpoint occupants for player %i",
    (owner) => {
      const { state, outpost } = setup(owner);
      state.map.terrain.fill(0);
      const building = state.garrisons![0]!;
      building.owner = owner;
      building.occupants = Array.from({ length: 3 }, (_, index) =>
        spawnEntity(state, "soldier", owner, tileCenter(29 + index, 5)),
      );
      state.entities = state.entities.filter(
        (entity) => !building.occupants.includes(entity),
      );
      for (let i = 0; i < POPULATION_LIMIT - 3; i++)
        spawnEntity(state, "harvester", owner, tileCenter(10, 10));
      outpost.reinforcementRemaining = 0;
      step(state);
      expect(recruits(state)).toHaveLength(0);
      expect(outpost.reinforcementRemaining).toBe(0);
      expect(reinforcementStatus(state, outpost).status).toBe("unit-cap");

      expect(
        submitCommand(state, {
          type: "exit-garrison",
          playerId: owner,
          tick: state.tick,
          garrisonId: building.id,
        }),
      ).toEqual({ ok: true });
      step(state);
      expect(building.occupants).toHaveLength(0);
      expect(recruits(state)).toHaveLength(3);
      expect(outpost.reinforcementRemaining).toBe(0);
      expect(reinforcementStatus(state, outpost).status).toBe("unit-cap");

      state.entities.find((entity) => entity.kind === "harvester")!.health = 0;
      step(state);
      expect(recruits(state)).toHaveLength(4);
      expect(outpost.reinforcementRemaining).toBe(interval);
      step(state);
      expect(recruits(state)).toHaveLength(4);
    },
  );

  it("places through the build command while headquarters production continues", () => {
    const { state, outpost } = setup();
    state.entities = state.entities.filter(
      (entity) => entity.id !== outpost.id,
    );
    state.players[0].credits = 1000;
    expect(
      submitCommand(state, {
        type: "build",
        playerId: 0,
        tick: state.tick,
        buildingKind: "reinforcement-outpost",
        tileX: 13,
        tileY: 37,
      }).ok,
    ).toBe(true);
    expect(
      submitCommand(state, {
        type: "produce",
        headquartersId: 1,
        playerId: 0,
        tick: state.tick,
        kind: "soldier",
      }).ok,
    ).toBe(true);
    advance(state, DEFINITIONS[outpost.kind].buildTicks);
    expect(recruits(state)).toHaveLength(1);
    expect(
      state.entities.find((entity) => entity.kind === outpost.kind)
        ?.construction,
    ).toBe(0);
    expect(state.players[0].credits).toBe(460);
    advance(state, interval);
    expect(recruits(state)).toHaveLength(2);
  });

  it("loads a previous 30-second countdown within the new cycle", () => {
    const { state, outpost } = setup();
    outpost.reinforcementRemaining = 30 * TICKS_PER_SECOND;
    const loaded = restore(serialize(state));
    expect(
      loaded.entities.find((entity) => entity.id === outpost.id)
        ?.reinforcementRemaining,
    ).toBe(interval);
  });

  it("holds one recruit while blocked and resumes identically after restore", () => {
    const { state, outpost } = setup();
    const blockers: ReturnType<typeof spawnEntity>[] = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        if (dx || dy)
          blockers.push(
            spawnEntity(state, "turret", 0, tileCenter(13 + dx, 37 + dy)),
          );
    advance(state, 2 * interval);
    expect(reinforcementStatus(state, outpost).status).toBe("blocked-exit");
    const copy = restore(serialize(state));
    for (const game of [state, copy]) {
      game.entities = game.entities.filter(
        (entity) => entity.id !== blockers[0]!.id,
      );
      step(game);
      expect(recruits(game)).toHaveLength(1);
      advance(game, interval - 1);
      expect(recruits(game)).toHaveLength(1);
    }
    expect(hashState(copy)).toBe(hashState(state));
  });

  it("loses future reinforcements when an enemy destroys the outpost", () => {
    const { state, outpost } = setup();
    spawnEntity(state, "tank", 1, tileCenter(14, 37));
    advance(state, interval + 1);
    expect(outpost.health).toBeLessThanOrEqual(0);
    expect(recruits(state)).toHaveLength(0);
  });

  it.each(["tank", "gunboat"] as const)(
    "holds a recruit for a scheduled %s purchase until it is canceled",
    (kind) => {
      const { state, outpost } = setup();
      const producer =
        kind === "tank"
          ? state.entities.find(
              (entity) => entity.kind === "headquarters" && entity.owner === 0,
            )!
          : spawnEntity(state, "port", 0, tileCenter(20, 20));
      state.players[0].credits = DEFINITIONS[kind].cost;
      outpost.reinforcementRemaining = 0;
      for (let i = 0; i < POPULATION_LIMIT - 1; i++)
        spawnEntity(state, "harvester", 0, tileCenter(8, 37));

      expect(
        submitCommand(state, {
          type: "produce",
          playerId: 0,
          tick: state.tick + 2,
          headquartersId: producer.id,
          kind,
        }).ok,
      ).toBe(true);

      step(state);
      expect(recruits(state)).toHaveLength(0);
      expect(reinforcementStatus(state, outpost).status).toBe("unit-cap");
      expect(outpost.reinforcementRemaining).toBe(0);
      expect(producer.queue).toHaveLength(0);

      advance(state, 2);
      expect(producer.queue).toHaveLength(1);
      expect(producer.queue[0]).toMatchObject({ kind });
      expect(state.players[0].credits).toBe(0);
      expect(reinforcementStatus(state, outpost).status).toBe("unit-cap");

      expect(
        submitCommand(state, {
          type: "cancel",
          playerId: 0,
          tick: state.tick,
          headquartersId: producer.id,
          productionId: producer.queue[0]!.id,
        }).ok,
      ).toBe(true);
      step(state);
      expect(producer.queue).toHaveLength(0);
      expect(recruits(state)).toHaveLength(1);
      expect(outpost.reinforcementRemaining).toBe(interval);
    },
  );

  it.each([0, 1] as const)(
    "lets only one of two simultaneous Outposts take the last slot for player %i",
    (owner) => {
      const { state, outpost: first } = setup(owner);
      const second = spawnEntity(
        state,
        "reinforcement-outpost",
        owner,
        tileCenter(13, 33),
      );
      for (let i = 0; i < POPULATION_LIMIT - 1; i++)
        spawnEntity(state, "harvester", owner, tileCenter(8, 37));
      first.reinforcementRemaining = 1;
      second.reinforcementRemaining = 1;

      step(state);
      expect(recruits(state)).toHaveLength(1);
      const [served, held] =
        first.reinforcementRemaining === interval
          ? [first, second]
          : [second, first];
      expect(served.reinforcementRemaining).toBe(interval);
      expect(held.reinforcementRemaining).toBe(0);
      expect(reinforcementStatus(state, held).status).toBe("unit-cap");

      step(state);
      expect(recruits(state)).toHaveLength(1);
      expect(held.reinforcementRemaining).toBe(0);

      state.entities.find((entity) => entity.kind === "harvester")!.health = 0;
      step(state);
      expect(recruits(state)).toHaveLength(2);
      expect(held.reinforcementRemaining).toBe(interval);
      expect(served.reinforcementRemaining).toBe(interval - 2);
    },
  );

  it("holds at the shared cap and loses the recruit when destroyed", () => {
    const { state, outpost } = setup();
    for (let i = 0; i < POPULATION_LIMIT; i++)
      spawnEntity(state, "harvester", 0, tileCenter(8, 37));
    advance(state, interval + 1);
    expect(reinforcementStatus(state, outpost).status).toBe("unit-cap");
    outpost.health = 0;
    state.entities = state.entities.filter(
      (entity) => entity.kind !== "harvester",
    );
    step(state);
    expect(recruits(state)).toHaveLength(0);
  });
});
