import { describe, expect, it, vi } from "vitest";
vi.mock("../../apps/web/src/diagnostics", () => ({ recordCommand: vi.fn() }));
vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));
import { sound } from "../../apps/web/src/audio";
import { DEFINITIONS, QUEUE_LIMIT } from "../../packages/content/src";
import { TILE } from "../../packages/shared/src";
import {
  createGame,
  hashState,
  headquarters,
  observe,
  productionPrice,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "../../packages/simulation/src";
import { view } from "../../apps/web/src/game/session";
import { holdSelected } from "../../apps/web/src/input/selection";
import {
  produceUnit,
  produceUnits,
  productionBatchSize,
  resetProductionBatch,
  setProductionBatchSize,
} from "../../apps/web/src/input/production";
import {
  createOrderOverlayContext,
  drawSelectedOrderOverlay,
  orderLineAlpha,
} from "../../apps/web/src/rendering/order-overlays";

function exploreAll(state: ReturnType<typeof createGame>): void {
  state.explored[0].fill(1);
  state.explored[1].fill(1);
}

describe("Hold Position simulation & serialization", () => {
  it("fires at enemies in range, never chases out-of-range enemies or retaliates by moving", () => {
    const state = createGame(42);
    exploreAll(state);
    state.entities = state.entities.filter((e) => e.kind === "headquarters");

    const sentinel = spawnEntity(state, "soldier", 0, {
      x: 15 * TILE,
      y: 15 * TILE,
    });
    sentinel.health = sentinel.maxHealth = 500;
    const enemyArtillery = spawnEntity(state, "artillery", 1, {
      x: 23 * TILE,
      y: 15 * TILE,
    });
    const startX = sentinel.x;
    const startY = sentinel.y;

    const res = submitCommand(state, {
      type: "hold-position",
      playerId: 0,
      tick: state.tick,
      entityIds: [sentinel.id],
    });
    expect(res.ok).toBe(true);
    step(state);
    expect(sentinel.order.type).toBe("hold-position");

    // Simulate enemy artillery damaging the holding sentinel from beyond rifle range
    sentinel.lastAttackerId = enemyArtillery.id;
    sentinel.lastAttackedTick = state.tick;
    for (let i = 0; i < 30; i++) step(state);

    // Must remain anchored on its exact post (no retaliation chase!)
    expect(sentinel.x).toBe(startX);
    expect(sentinel.y).toBe(startY);
    expect(sentinel.order.type).toBe("hold-position");

    // Now place an enemy inside rifle range: sentinel fires without moving
    const closeEnemy = spawnEntity(state, "soldier", 1, {
      x: 17 * TILE,
      y: 15 * TILE,
    });
    const beforeHp = closeEnemy.health;
    for (let i = 0; i < 20; i++) step(state);
    expect(closeEnemy.health).toBeLessThan(beforeHp);
    expect(sentinel.x).toBe(startX);
    expect(sentinel.y).toBe(startY);

    // Stop cancels hold-position back to idle
    expect(
      submitCommand(state, {
        type: "stop",
        playerId: 0,
        tick: state.tick,
        entityIds: [sentinel.id],
      }).ok,
    ).toBe(true);
    step(state);
    expect(sentinel.order.type).toBe("idle");
  });

  it("applies only to combat units in a mixed selection and leaves Harvesters untouched", () => {
    const state = createGame(17);
    const sentinel = state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!;
    const harvester = state.entities.find(
      (e) => e.owner === 0 && e.kind === "harvester",
    )!;
    step(state);
    const harvesterOrderBefore = structuredClone(harvester.order);

    const res = submitCommand(state, {
      type: "hold-position",
      playerId: 0,
      tick: state.tick,
      entityIds: [sentinel.id, harvester.id],
    });
    expect(res.ok).toBe(true);
    step(state);

    expect(sentinel.order.type).toBe("hold-position");
    expect(harvester.order.type).toBe(harvesterOrderBefore.type);
    expect(harvester.order.type).not.toBe("hold-position");
  });

  it("excludes loitering and returning loaded UAVs from Hold Position while preserving mixed ground Hold", () => {
    const state = createGame(29);
    exploreAll(state);
    const sentinel = spawnEntity(state, "soldier", 0, {
      x: 16 * TILE,
      y: 16 * TILE,
    });
    const uav = spawnEntity(state, "uav", 0, {
      x: 24 * TILE,
      y: 16 * TILE,
    });
    uav.uav = {
      munitions: 2,
      loiter: { x: 24 * TILE, y: 16 * TILE },
      loiterStep: 0,
      returning: false,
      rearmUntil: null,
    };

    // 1. Loitering UAV alone is rejected by validation and holdSelected()
    const loiterRes = submitCommand(state, {
      type: "hold-position",
      playerId: 0,
      tick: state.tick,
      entityIds: [uav.id],
    });
    expect(loiterRes.ok).toBe(false);
    view.state = state;
    view.selected = [uav.id];
    view.started = true;
    view.paused = false;
    expect(holdSelected()).toBe(false);
    step(state);
    expect(uav.order.type).toBe("idle");

    // 2. Returning loaded UAV alone is rejected and keeps returning to HQ
    uav.uav.returning = true;
    const returningAlone = submitCommand(state, {
      type: "hold-position",
      playerId: 0,
      tick: state.tick,
      entityIds: [uav.id],
    });
    expect(returningAlone.ok).toBe(false);
    expect(uav.uav.returning).toBe(true);

    // 3. Mixed selection (Sentinel + returning loaded UAV): Sentinel holds,
    //    while the UAV's return and idle order remain untouched.
    const mixedRes = submitCommand(state, {
      type: "hold-position",
      playerId: 0,
      tick: state.tick,
      entityIds: [sentinel.id, uav.id],
    });
    expect(mixedRes.ok).toBe(true);
    step(state);
    expect(sentinel.order.type).toBe("hold-position");
    expect(uav.order.type).toBe("idle");
    expect(uav.uav.returning).toBe(true);
    expect(uav.uav.munitions).toBe(2);
  });

  it.each([0, 1] as const)(
    "enforces Machine Gunner weapon setup during Hold Position before firing (owner %i)",
    (owner) => {
      const state = createGame(37);
      exploreAll(state);
      state.entities = state.entities.filter((e) => e.kind === "headquarters");

      const enemyOwner = owner === 0 ? 1 : 0;
      const gunner = spawnEntity(state, "machine-gunner", owner, {
        x: 12 * TILE,
        y: 36 * TILE,
      });
      gunner.health = gunner.maxHealth = 600;
      // Move the Gunner across open ground so its setup timer resets on redeployment.
      expect(
        submitCommand(state, {
          type: "move",
          playerId: owner,
          tick: state.tick,
          entityIds: [gunner.id],
          destination: { x: 15 * TILE, y: 36 * TILE },
        }).ok,
      ).toBe(true);
      for (let i = 0; i < 6; i++) step(state);
      expect(gunner.movedAt).toBe(state.tick - 1);

      // Spawn a legal enemy inside weapon range and switch to Hold Position.
      const enemy = spawnEntity(state, "soldier", enemyOwner, {
        x: gunner.x + 2 * TILE,
        y: gunner.y,
      });
      enemy.health = enemy.maxHealth = 400;
      const holdX = gunner.x;
      const holdY = gunner.y;
      expect(
        submitCommand(state, {
          type: "hold-position",
          playerId: owner,
          tick: state.tick,
          entityIds: [gunner.id],
        }).ok,
      ).toBe(true);

      const setupTicks = DEFINITIONS["machine-gunner"].setupTicks!;
      for (let i = 0; i < setupTicks - 1; i++) step(state);
      expect(enemy.health).toBe(enemy.maxHealth);
      expect(gunner.x).toBe(holdX);
      expect(gunner.y).toBe(holdY);

      // Once setup completes, the Gunner fires in place without moving.
      for (let i = 0; i < 10; i++) step(state);
      expect(enemy.health).toBeLessThan(enemy.maxHealth);
      expect(gunner.x).toBe(holdX);
      expect(gunner.y).toBe(holdY);
      expect(gunner.order.type).toBe("hold-position");
    },
  );

  it("heals wounded allies in range when a Medic holds position without moving", () => {
    const state = createGame(23);
    exploreAll(state);
    state.entities = state.entities.filter((e) => e.kind === "headquarters");

    const medic = spawnEntity(state, "medic", 0, {
      x: 16 * TILE,
      y: 16 * TILE,
    });
    const wounded = spawnEntity(state, "soldier", 0, {
      x: 17 * TILE,
      y: 16 * TILE,
    });
    wounded.health = 40;
    const startX = medic.x;
    const startY = medic.y;

    submitCommand(state, {
      type: "hold-position",
      playerId: 0,
      tick: state.tick,
      entityIds: [medic.id],
    });
    for (let i = 0; i < 30; i++) step(state);

    expect(wounded.health).toBeGreaterThan(40);
    expect(medic.x).toBe(startX);
    expect(medic.y).toBe(startY);
  });

  it("preserves hold-position identically across serialize/restore", () => {
    const state = createGame(31);
    const sentinel = state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!;
    submitCommand(state, {
      type: "hold-position",
      playerId: 0,
      tick: state.tick,
      entityIds: [sentinel.id],
    });
    step(state);
    const loaded = restore(serialize(state));
    const loadedSentinel = loaded.entities.find((e) => e.id === sentinel.id)!;
    expect(loadedSentinel.order.type).toBe("hold-position");
    for (let i = 0; i < 10; i++) {
      step(state);
      step(loaded);
    }
    expect(hashState(loaded)).toBe(hashState(state));
  });
});

describe("Batch Production (×1 | ×5 & Shift+Click)", () => {
  it("queues 1 by default, up to 5 with ×5 or Shift, respects credits/queue limit, and resets cleanly", () => {
    const state = createGame(7);
    const hq = headquarters(state, 0)!;
    view.state = state;
    view.selected = [hq.id];
    view.started = true;
    view.paused = false;
    resetProductionBatch();

    expect(productionBatchSize()).toBe(1);

    // Give enough credits for exactly 3 Sentinels (3 * 90 = 270)
    vi.mocked(sound).mockClear();
    state.players[0].credits = DEFINITIONS.soldier.cost * 3;
    setProductionBatchSize(5);
    expect(produceUnit("soldier")).toBe(true);
    expect(sound).toHaveBeenCalledTimes(1);
    expect(sound).toHaveBeenCalledWith("purchase");
    step(state);
    expect(hq.queue.length).toBe(3);
    expect(state.players[0].credits).toBe(0);
    expect(view.message).toContain("Queued 3 Sentinels");

    // Refill credits and trigger Shift+Click while selector is ×1 -> fills remaining 2 slots up to QUEUE_LIMIT (5)
    resetProductionBatch();
    expect(productionBatchSize()).toBe(1);
    state.players[0].credits = 2000;
    const added = produceUnits("soldier", 5);
    expect(added).toBe(QUEUE_LIMIT - 3);
    step(state);
    expect(hq.queue.length).toBe(QUEUE_LIMIT);
  });

  it("respects escalating dynamic Harvester prices across a batch without double-charging", () => {
    const state = createGame(9);
    const hq = headquarters(state, 0)!;
    view.state = state;
    view.selected = [hq.id];
    view.started = true;
    view.paused = false;
    resetProductionBatch();

    // Fund exact dynamic sum of the next 2 Harvesters (2nd at base + 3rd at escalated price)
    const p1 = productionPrice(state, 0, "harvester", 0);
    const p2 = productionPrice(state, 0, "harvester", 1);
    const p3 = productionPrice(state, 0, "harvester", 2);
    expect(p2).toBeGreaterThan(p1);
    expect(p3).toBeGreaterThan(p2);
    state.players[0].credits = p1 + p2;
    const queued = produceUnits("harvester", 5);
    expect(queued).toBe(2);
    step(state);
    expect(hq.queue.length).toBe(2);
    expect(state.players[0].credits).toBe(0);
  });
});

describe("Order Visualization overlays & FoW safety", () => {
  it("scales line opacity down for larger selections and deduplicates shared reticles while respecting FoW", () => {
    expect(orderLineAlpha(1).primary).toBeGreaterThan(
      orderLineAlpha(8).primary,
    );
    expect(orderLineAlpha(8).primary).toBeGreaterThan(
      orderLineAlpha(16).primary,
    );

    const state = createGame(55);
    const s1 = spawnEntity(state, "soldier", 0, { x: 10 * TILE, y: 10 * TILE });
    const s2 = spawnEntity(state, "soldier", 0, { x: 11 * TILE, y: 10 * TILE });
    const hiddenEnemy = spawnEntity(state, "soldier", 1, {
      x: 50 * TILE,
      y: 35 * TILE,
    });
    s1.order = { type: "attack", targetId: hiddenEnemy.id };
    s2.order = { type: "attack", targetId: hiddenEnemy.id };

    const g = {
      lineStyle: vi.fn(),
      lineBetween: vi.fn(),
      fillStyle: vi.fn(),
      fillCircle: vi.fn(),
      strokeCircle: vi.fn(),
    };

    // Hidden enemy is absent from observed() -> zero reticles or attack lines drawn
    const obsHidden = observe(state, 0);
    const ctxHidden = createOrderOverlayContext(obsHidden, 2);
    drawSelectedOrderOverlay(g as never, s1, 100, 100, 0, ctxHidden);
    expect(g.strokeCircle).not.toHaveBeenCalled();

    // Once explored, both units target the same enemy -> reticle drawn ONCE
    exploreAll(state);
    const obsVisible = observe(state, 0);
    const ctxVisible = createOrderOverlayContext(obsVisible, 2);
    drawSelectedOrderOverlay(g as never, s1, 100, 100, 0, ctxVisible);
    drawSelectedOrderOverlay(g as never, s2, 120, 100, 0, ctxVisible);
    expect(g.strokeCircle).toHaveBeenCalledTimes(1);
    expect(ctxVisible.drawnReticles.has(hiddenEnemy.id)).toBe(true);
  });
});
