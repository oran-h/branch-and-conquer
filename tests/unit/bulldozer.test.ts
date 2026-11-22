import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  OBSTACLE_CLEAR_TICKS,
  tileCenter,
} from "../../packages/content/src";
import {
  createGame,
  findPath,
  headquarters,
  isClearableTile,
  placementCheck,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  walkable,
} from "../../packages/simulation/src";

describe("bulldozer obstacle clearing", () => {
  it("produces a Bulldozer at the headquarters with expected stats", () => {
    const state = createGame(42);
    const hq = headquarters(state, 0)!;
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const beforeCredits = state.players[0].credits;
    const res = submitCommand(state, {
      type: "produce",
      playerId: 0,
      tick: state.tick,
      headquartersId: hq.id,
      kind: "bulldozer",
    });
    expect(res).toEqual({ ok: true });
    for (let i = 0; i <= DEFINITIONS.bulldozer.buildTicks + 2; i++) step(state);
    expect(state.players[0].credits).toBe(
      beforeCredits - DEFINITIONS.bulldozer.cost,
    );
    const dozer = state.entities.find(
      (e) => e.owner === 0 && e.kind === "bulldozer",
    );
    expect(dozer).toBeDefined();
    expect(dozer!.maxHealth).toBe(DEFINITIONS.bulldozer.health);
    expect(DEFINITIONS.bulldozer.damage).toBe(0);
    expect(DEFINITIONS.bulldozer.weapon).toBeNull();
  });

  it("drives to a rock, clears it over OBSTACLE_CLEAR_TICKS, opens pathing and building placement", () => {
    const state = createGame(7);
    const rockX = 7;
    const rockY = 4;
    for (let x = 4; x <= 7; x++)
      state.map.terrain[4 * state.map.width + x] = x === 7 ? 1 : 0;
    expect(isClearableTile(state, rockX, rockY)).toBe(true);
    expect(walkable(state, rockX, rockY)).toBe(false);

    const dozer = spawnEntity(state, "bulldozer", 0, tileCenter(4, 4));
    const res = submitCommand(state, {
      type: "clear-obstacle",
      playerId: 0,
      tick: state.tick,
      entityIds: [dozer.id],
      tileX: rockX,
      tileY: rockY,
    });
    expect(res).toEqual({ ok: true });

    let clearedEventTick = -1;
    for (let i = 0; i < 200; i++) {
      step(state);
      if (state.events.some((e) => e.type === "obstacle-cleared")) {
        clearedEventTick = state.tick;
        break;
      }
    }
    expect(clearedEventTick).toBeGreaterThan(OBSTACLE_CLEAR_TICKS);
    expect(state.map.terrain[rockY * state.map.width + rockX]).toBe(0);
    expect(walkable(state, rockX, rockY)).toBe(true);
    expect(isClearableTile(state, rockX, rockY)).toBe(false);
    expect(dozer.order.type).toBe("idle");
    expect(dozer.clearProgress).toBe(0);

    // Other units can now path directly onto the cleared tile.
    const soldier = spawnEntity(state, "soldier", 0, tileCenter(6, 4));
    const path = findPath(state, soldier, tileCenter(rockX, rockY));
    expect(path.length).toBeGreaterThan(0);

    // Buildings can be placed on a cleared rock within HQ build range.
    const home = headquarters(state, 0)!;
    const nearX = Math.floor(home.x / 1000) + 4;
    const nearY = Math.floor(home.y / 1000);
    state.map.terrain[nearY * state.map.width + nearX] = 1;
    state.players[0].credits = 500;
    expect(placementCheck(state, 0, "turret", nearX, nearY).ok).toBe(false);
    dozer.x = tileCenter(nearX - 1, nearY).x;
    dozer.y = tileCenter(nearX - 1, nearY).y;
    expect(
      submitCommand(state, {
        type: "clear-obstacle",
        playerId: 0,
        tick: state.tick,
        entityIds: [dozer.id],
        tileX: nearX,
        tileY: nearY,
      }),
    ).toEqual({ ok: true });
    for (let i = 0; i <= OBSTACLE_CLEAR_TICKS + 2; i++) step(state);
    expect(state.map.terrain[nearY * state.map.width + nearX]).toBe(0);
    dozer.x = tileCenter(2, 4).x;
    dozer.y = tileCenter(2, 4).y;
    expect(placementCheck(state, 0, "turret", nearX, nearY)).toEqual({
      ok: true,
    });
  });

  it("cancels clearing cleanly if redirected or stopped mid-work", () => {
    const state = createGame(11);
    const rockX = 7;
    const rockY = 4;
    for (let x = 4; x <= 7; x++)
      state.map.terrain[4 * state.map.width + x] = x === 7 ? 1 : 0;
    const dozer = spawnEntity(state, "bulldozer", 0, tileCenter(6, 4));
    expect(
      submitCommand(state, {
        type: "clear-obstacle",
        playerId: 0,
        tick: state.tick,
        entityIds: [dozer.id],
        tileX: rockX,
        tileY: rockY,
      }),
    ).toEqual({ ok: true });

    for (let i = 0; i < Math.floor(OBSTACLE_CLEAR_TICKS / 2); i++) step(state);
    expect(dozer.clearProgress).toBeGreaterThan(0);
    expect(state.map.terrain[rockY * state.map.width + rockX]).toBe(1);

    expect(
      submitCommand(state, {
        type: "stop",
        playerId: 0,
        tick: state.tick,
        entityIds: [dozer.id],
      }),
    ).toEqual({ ok: true });
    step(state);

    expect(dozer.order.type).toBe("idle");
    expect(dozer.clearProgress).toBe(0);
    expect(state.map.terrain[rockY * state.map.width + rockX]).toBe(1);
  });

  it.each([false, true])(
    "routes around a sealed nearest tile or cancels a fully sealed rock (sealed: %s)",
    (sealed) => {
      const state = createGame();
      state.map.terrain.fill(0);
      const rocks = [
        [4, 0],
        [2, 0],
        [2, 1],
        [3, 1],
      ];
      if (sealed) rocks.push([4, 1], [5, 1], [5, 0]);
      for (const [x, y] of rocks)
        state.map.terrain[y! * state.map.width + x!] = 1;
      const dozer = spawnEntity(state, "bulldozer", 0, tileCenter(0, 0));
      expect(
        submitCommand(state, {
          type: "clear-obstacle",
          tick: 0,
          playerId: 0,
          entityIds: [dozer.id],
          tileX: 4,
          tileY: 0,
        }),
      ).toEqual({ ok: true });
      step(state);
      if (sealed) {
        expect(dozer.order.type).toBe("idle");
        expect(state.events).toContainEqual(
          expect.objectContaining({
            type: "clear-unreachable",
            entityId: dozer.id,
            owner: 0,
          }),
        );
        expect(state.map.terrain[4]).toBe(1);
      } else {
        for (let i = 0; i < 240 && state.map.terrain[4] === 1; i++) step(state);
        expect(state.map.terrain[4]).toBe(0);
        expect(dozer.order.type).toBe("idle");
      }
    },
  );

  it("preserves Copper Spring cliffs and refuses clearing with an explanation", () => {
    const state = createGame(42, "copper-spring");
    const index = state.map.terrain.indexOf(1);
    expect(index).toBeGreaterThanOrEqual(0);
    const tileX = index % state.map.width;
    const tileY = Math.floor(index / state.map.width);
    const dozer = spawnEntity(
      state,
      "bulldozer",
      0,
      tileCenter(tileX, tileY + 1),
    );
    expect(isClearableTile(state, tileX, tileY)).toBe(false);
    expect(
      submitCommand(state, {
        type: "clear-obstacle",
        tick: state.tick,
        playerId: 0,
        entityIds: [dozer.id],
        tileX,
        tileY,
      }),
    ).toEqual({ ok: false, reason: "Copper Spring cliffs cannot be cleared." });
    expect(state.commands).toHaveLength(0);
    expect(state.map.terrain[index]).toBe(1);
  });
  it("rejects invalid clear-obstacle commands", () => {
    const state = createGame(13);
    state.map.terrain[4 * state.map.width + 7] = 1;
    state.map.terrain[5 * state.map.width + 5] = 0;
    const soldier = spawnEntity(state, "soldier", 0, tileCenter(6, 4));
    const dozer = spawnEntity(state, "bulldozer", 0, tileCenter(6, 5));
    const enemyDozer = spawnEntity(state, "bulldozer", 1, tileCenter(30, 20));

    // Non-bulldozer unit
    expect(
      submitCommand(state, {
        type: "clear-obstacle",
        playerId: 0,
        tick: state.tick,
        entityIds: [soldier.id],
        tileX: 7,
        tileY: 4,
      }).ok,
    ).toBe(false);

    // Open ground (not a rock)
    expect(
      submitCommand(state, {
        type: "clear-obstacle",
        playerId: 0,
        tick: state.tick,
        entityIds: [dozer.id],
        tileX: 5,
        tileY: 5,
      }).ok,
    ).toBe(false);

    // Out-of-bounds tile
    expect(
      submitCommand(state, {
        type: "clear-obstacle",
        playerId: 0,
        tick: state.tick,
        entityIds: [dozer.id],
        tileX: -1,
        tileY: 4,
      }).ok,
    ).toBe(false);

    // Enemy bulldozer
    expect(
      submitCommand(state, {
        type: "clear-obstacle",
        playerId: 0,
        tick: state.tick,
        entityIds: [enemyDozer.id],
        tileX: 7,
        tileY: 4,
      }).ok,
    ).toBe(false);
  });

  it("preserves clearing progress and cleared terrain across snapshot restore", () => {
    const state = createGame(19);
    const rockX = 7;
    const rockY = 4;
    for (let x = 4; x <= 7; x++)
      state.map.terrain[4 * state.map.width + x] = x === 7 ? 1 : 0;
    const dozer = spawnEntity(state, "bulldozer", 0, tileCenter(6, 4));
    submitCommand(state, {
      type: "clear-obstacle",
      playerId: 0,
      tick: state.tick,
      entityIds: [dozer.id],
      tileX: rockX,
      tileY: rockY,
    });
    for (let i = 0; i < 25; i++) step(state);
    expect(dozer.clearProgress).toBe(25);

    const restored = restore(serialize(state));
    const restoredDozer = restored.entities.find((e) => e.id === dozer.id)!;
    expect(restoredDozer.clearProgress).toBe(25);
    expect(restoredDozer.order).toEqual({
      type: "clear",
      tileX: rockX,
      tileY: rockY,
    });

    for (let i = 0; i < OBSTACLE_CLEAR_TICKS; i++) step(restored);
    expect(restored.map.terrain[rockY * restored.map.width + rockX]).toBe(0);

    // Legacy snapshot without clearProgress restores cleanly to 0.
    const legacy = JSON.parse(serialize(createGame(21))) as {
      entities: Record<string, unknown>[];
    };
    for (const entity of legacy.entities) delete entity.clearProgress;
    const migrated = restore(JSON.stringify(legacy));
    expect(migrated.entities.every((e) => e.clearProgress === 0)).toBe(true);
  });
});
