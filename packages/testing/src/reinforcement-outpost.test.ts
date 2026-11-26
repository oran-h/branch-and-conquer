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
