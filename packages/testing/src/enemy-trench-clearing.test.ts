import { describe, expect, it } from "vitest";
import { OBSTACLE_CLEAR_TICKS, TRENCH_COST, tileCenter } from "@bac/content";
import type { GameState, PlayerId } from "@bac/shared";
import {
  createGame,
  findPath,
  isClearableTile,
  isEntrenched,
  observe,
  restore,
  scanActive,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
  walkable,
} from "@bac/simulation";

function advance(state: GameState, ticks: number) {
  for (let tick = 0; tick < ticks; tick++) step(state);
}

function setup(
  owner: PlayerId,
  map: "verdant-divide" | "copper-spring" = "verdant-divide",
) {
  const state = createGame(42, map);
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  const enemy: PlayerId = owner === 0 ? 1 : 0;
  const dozer = spawnEntity(state, "bulldozer", owner, tileCenter(12, 13));
  // An unarmed occupant isolates clearing and loss of cover from combat.
  const infantry = spawnEntity(state, "medic", enemy, tileCenter(13, 13));
  const trench = { owner: enemy, tileX: 13, tileY: 13 } as const;
  state.trenches.push(trench);
  step(state);
  const clear = () =>
    submitCommand(state, {
      type: "clear-obstacle",
      playerId: owner,
      tick: state.tick,
      entityIds: [dozer.id],
      tileX: 13,
      tileY: 13,
    });
  return { state, enemy, dozer, infantry, trench, clear };
}

describe("Bulldozer enemy-trench clearing", () => {
  it.each([0, 1] as const)(
    "keeps scan-only trenches ineligible until normally explored for player %i",
    (owner) => {
      const { state, dozer, clear } = setup(owner);
      dozer.x = 13_500;
      dozer.y = 20_500;
      state.explored[owner].fill(0);
      state.players[owner].credits = 1000;
      const hq = state.entities.find(
        (entity) => entity.kind === "headquarters" && entity.owner === owner,
      )!;
      expect(
        submitCommand(state, {
          type: "scan",
          playerId: owner,
          tick: state.tick,
          headquartersId: hq.id,
        }),
      ).toEqual({ ok: true });
      step(state);
      expect(scanActive(state, owner)).toBe(true);
      expect(state.explored[owner][13 * state.map.width + 13]).toBe(0);
      expect(observe(state, owner).trenches).toHaveLength(1);
      expect(isClearableTile(state, 13, 13, owner)).toBe(false);
      expect(clear().ok).toBe(false);
      // Natural vision, while the same scan is active, makes this eligible.
      dozer.y = 14_500;
      step(state);
      expect(scanActive(state, owner)).toBe(true);
      expect(state.explored[owner][13 * state.map.width + 13]).toBe(1);
      expect(isClearableTile(state, 13, 13, owner)).toBe(true);
      expect(clear()).toEqual({ ok: true });
      advance(state, OBSTACLE_CLEAR_TICKS);
      expect(state.trenches).toEqual([]);
    },
  );

  it.each([0, 1] as const)(
    "opens the vehicle route after a full clearing action for player %i without a refund",
    (owner) => {
      const { state, dozer, infantry, trench, clear } = setup(owner);
      const credits = state.players.map((player) => player.credits);
      const position = { x: infantry.x, y: infantry.y };
      const health = infantry.health;

      expect(isEntrenched(state, infantry)).toBe(true);
      expect(walkable(state, 13, 13, dozer)).toBe(false);
      expect(clear()).toEqual({ ok: true });

      for (let tick = 0; tick < OBSTACLE_CLEAR_TICKS - 1; tick++) step(state);
      expect(state.trenches).toEqual([trench]);
      expect(isEntrenched(state, infantry)).toBe(true);
      expect(walkable(state, 13, 13, dozer)).toBe(false);

      step(state);
      expect(state.trenches).toEqual([]);
      expect(walkable(state, 13, 13, dozer)).toBe(true);
      expect(isEntrenched(state, infantry)).toBe(false);
      expect(state.entities).toContain(infantry);
      expect({ x: infantry.x, y: infantry.y }).toEqual(position);
      expect(infantry.health).toBe(health);
      expect(state.players.map((player) => player.credits)).toEqual(credits);
      expect(dozer.order.type).toBe("idle");
      expect(dozer.clearProgress).toBe(0);
    },
  );

  it.each([0, 1] as const)(
    "discards interrupted work and requires a full restart for player %i",
    (owner) => {
      const { state, dozer, trench, clear } = setup(owner);
      expect(clear().ok).toBe(true);
      advance(state, OBSTACLE_CLEAR_TICKS / 2);
      expect(dozer.clearProgress).toBe(OBSTACLE_CLEAR_TICKS / 2);
      expect(
        submitCommand(state, {
          type: "stop",
          playerId: owner,
          tick: state.tick,
          entityIds: [dozer.id],
        }).ok,
      ).toBe(true);
      advance(state, OBSTACLE_CLEAR_TICKS);
      expect(dozer.clearProgress).toBe(0);
      expect(state.trenches).toEqual([trench]);
      expect(clear().ok).toBe(true);
      advance(state, OBSTACLE_CLEAR_TICKS - 1);
      expect(state.trenches).toEqual([trench]);
      step(state);
      expect(state.trenches).toEqual([]);
    },
  );

  it.each([0, 1] as const)(
    "does not combine workers or clear twice for player %i",
    (owner) => {
      const { state, dozer, trench } = setup(owner);
      const second = spawnEntity(state, "bulldozer", owner, tileCenter(14, 13));
      expect(
        submitCommand(state, {
          type: "clear-obstacle",
          playerId: owner,
          tick: state.tick,
          entityIds: [dozer.id, second.id],
          tileX: 13,
          tileY: 13,
        }).ok,
      ).toBe(true);
      advance(state, OBSTACLE_CLEAR_TICKS - 1);
      expect(state.trenches).toEqual([trench]);
      expect(dozer.clearProgress).toBe(OBSTACLE_CLEAR_TICKS - 1);
      expect(second.clearProgress).toBe(OBSTACLE_CLEAR_TICKS - 1);
      step(state);
      expect(state.trenches).toEqual([]);
      expect(
        state.events.filter((event) => event.type === "obstacle-cleared"),
      ).toHaveLength(1);
      for (const worker of [dozer, second]) {
        expect(worker.order.type).toBe("idle");
        expect(worker.clearProgress).toBe(0);
      }
    },
  );

  it.each([0, 1] as const)(
    "keeps the trench when player %i's worker dies before completion",
    (owner) => {
      const { state, dozer, trench, clear } = setup(owner);
      expect(clear().ok).toBe(true);
      advance(state, OBSTACLE_CLEAR_TICKS / 2);
      dozer.health = 0;
      advance(state, OBSTACLE_CLEAR_TICKS);
      expect(state.entities).not.toContain(dozer);
      expect(state.trenches).toEqual([trench]);
      expect(walkable(state, 13, 13, dozer)).toBe(false);
    },
  );

  it.each([0, 1] as const)(
    "ends player %i's work if the enemy fills its own trench first",
    (owner) => {
      const { state, enemy, dozer, clear } = setup(owner);
      expect(clear().ok).toBe(true);
      advance(state, OBSTACLE_CLEAR_TICKS / 2);
      const sentinel = spawnEntity(state, "soldier", enemy, tileCenter(14, 14));
      const credits = state.players.map((player) => player.credits);
      expect(
        submitCommand(state, {
          type: "fill-trench",
          playerId: enemy,
          tick: state.tick,
          sentinelId: sentinel.id,
          tileX: 13,
          tileY: 13,
        }).ok,
      ).toBe(true);
      step(state);
      expect(state.trenches).toEqual([]);
      expect(dozer.order.type).toBe("idle");
      expect(dozer.clearProgress).toBe(0);
      expect(state.players[owner].credits).toBe(credits[owner]);
      expect(state.players[enemy].credits).toBe(
        credits[enemy]! + Math.floor(TRENCH_COST / 2),
      );
      expect(
        state.events.some((event) => event.type === "obstacle-cleared"),
      ).toBe(false);
    },
  );

  it.each([0, 1] as const)(
    "continues queued and half-finished clearing identically after restore for player %i",
    (owner) => {
      const { state, clear } = setup(owner);
      expect(clear().ok).toBe(true);
      const queued = restore(serialize(state));
      advance(state, OBSTACLE_CLEAR_TICKS / 2);
      advance(queued, OBSTACLE_CLEAR_TICKS / 2);
      expect(queued).toEqual(state);
      const resumed = restore(serialize(state));
      for (let tick = 0; tick < OBSTACLE_CLEAR_TICKS / 2; tick++) {
        step(state);
        step(queued);
        step(resumed);
        expect(queued).toEqual(state);
        expect(resumed).toEqual(state);
      }
      expect(state.trenches).toEqual([]);
    },
  );

  it.each([0, 1] as const)(
    "does not expose hidden trenches or clear player %i's friendly trenches",
    (owner) => {
      const { state, trench, clear } = setup(owner);
      // The legacy terrain-only query still does not advertise trenches.
      expect(isClearableTile(state, 13, 13)).toBe(false);
      expect(isClearableTile(state, 13, 13, owner)).toBe(true);
      state.explored[owner].fill(0);
      const hidden = clear();
      expect(hidden.ok).toBe(false);
      expect(isClearableTile(observe(state, owner), 13, 13, owner)).toBe(false);
      state.trenches = [];
      expect(clear()).toEqual(hidden);
      state.trenches = [{ ...trench, owner }];
      step(state);
      expect(clear().ok).toBe(false);
      expect(isClearableTile(state, -1, 13, owner)).toBe(false);
      expect(isClearableTile(state, 13.5, 13, owner)).toBe(false);
      expect(state.commands).toEqual([]);
    },
  );

  it.each([0, 1] as const)(
    "opens a direct route that player %i's Tank can actually traverse",
    (owner) => {
      const { state, dozer, infantry, clear } = setup(owner);
      // Leave the route and working tile free of units.
      state.entities = state.entities.filter(
        (entity) => entity.id !== infantry.id,
      );
      Object.assign(dozer, tileCenter(12, 12));
      const tank = spawnEntity(state, "tank", owner, tileCenter(11, 13));
      const goal = tileCenter(14, 13);
      const crossesTrench = (point: { x: number; y: number }) =>
        tileOf(point).tileX === 13 && tileOf(point).tileY === 13;
      expect(
        findPath(state, tank, goal, undefined, tank).some(crossesTrench),
      ).toBe(false);
      expect(clear().ok).toBe(true);
      advance(state, OBSTACLE_CLEAR_TICKS);
      expect(
        findPath(state, tank, goal, undefined, tank).some(crossesTrench),
      ).toBe(true);
      expect(
        submitCommand(state, {
          type: "move",
          playerId: owner,
          tick: state.tick,
          entityIds: [tank.id],
          destination: goal,
        }).ok,
      ).toBe(true);
      advance(state, 200);
      expect(tileOf(tank)).toEqual({ tileX: 14, tileY: 13 });
    },
  );

  it("allows enemy-trench clearing on Copper Spring while preserving its cliffs", () => {
    const { state, clear } = setup(0, "copper-spring");
    const cliff = state.map.terrain.indexOf(1);
    expect(cliff).toBeGreaterThanOrEqual(0);
    expect(
      isClearableTile(
        state,
        cliff % state.map.width,
        Math.floor(cliff / state.map.width),
        0,
      ),
    ).toBe(false);
    expect(clear().ok).toBe(true);
    advance(state, OBSTACLE_CLEAR_TICKS);
    expect(state.trenches).toEqual([]);
    expect(state.map.terrain[cliff]).toBe(1);
  });
});
