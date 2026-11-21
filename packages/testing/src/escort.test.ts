import { describe, expect, it } from "vitest";
import { HARVEST_CAPACITY, tileCenter } from "@bac/content";
import { TILE } from "@bac/shared";
import {
  createGame,
  distance,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { advance } from "./index";

const escort = {
  type: "escort",
  playerId: 0,
  tick: 0,
  entityIds: [3, 4, 5],
  targetId: 2,
} as const;
const escortOrder = { type: "escort", targetId: 2 };

describe("Harvester escorts", () => {
  it("keeps three Sentinels near the Harvester at the deposit and on repeated deliveries", () => {
    const state = createGame();
    const harvester = state.entities.find((e) => e.id === 2)!;
    const squad = state.entities.filter((e) =>
      escort.entityIds.some((id) => id === e.id),
    );
    expect(
      submitCommand(state, {
        type: "harvest",
        playerId: 0,
        tick: 0,
        entityIds: [2],
        depositId: 5,
      }).ok,
    ).toBe(true);
    expect(submitCommand(state, escort).ok).toBe(true);
    let loads = 0;
    let deliveries = 0;
    for (let i = 0; i < 3200 && deliveries < 2; i++) {
      const cargo = harvester.cargo;
      const gathered = state.players[0].gathered;
      step(state);
      const loaded =
        cargo < HARVEST_CAPACITY && harvester.cargo === HARVEST_CAPACITY;
      const delivered = gathered < state.players[0].gathered;
      if (loaded || delivered) {
        for (const unit of squad) {
          expect(unit.order).toEqual(escortOrder);
          expect(distance(unit, harvester)).toBeLessThan(3 * TILE);
        }
        if (loaded) loads++;
        if (delivered) deliveries++;
      }
    }
    expect([loads, deliveries]).toEqual([2, 2]);
  });

  it("fires in range and rejoins the Harvester when it moves away", () => {
    const state = createGame();
    const guard = state.entities.find((e) => e.id === 3)!;
    const harvester = state.entities.find((e) => e.id === 2)!;
    const enemy = spawnEntity(state, "harvester", 1, {
      x: guard.x + 2000,
      y: guard.y,
    });
    enemy.order = { type: "idle" };
    submitCommand(state, { ...escort, entityIds: [guard.id] });
    step(state);
    expect(
      state.events.some(
        (e) =>
          e.type === "shot" &&
          e.entityId === guard.id &&
          e.to.x === enemy.x &&
          e.to.y === enemy.y,
      ),
    ).toBe(true);
    expect(guard.order).toEqual(escortOrder);
    Object.assign(harvester, tileCenter(14, 27));
    harvester.order = { type: "idle" };
    advance(state, 200);
    expect(guard.order).toEqual(escortOrder);
    expect(distance(guard, harvester)).toBeLessThanOrEqual(2 * TILE);
    expect(
      submitCommand(state, {
        type: "stop",
        playerId: 0,
        tick: state.tick,
        entityIds: [guard.id],
      }).ok,
    ).toBe(true);
    step(state);
    expect(guard.order).toEqual({ type: "idle" });
  });

  it("rejects incompatible or dead units and leaves the command queue intact", () => {
    const state = createGame();
    state.entities.find((e) => e.id === 4)!.health = 0;
    for (const targetId of [1, 3, 7, 999, "2"]) {
      expect(
        submitCommand(state, { ...escort, entityIds: [3], targetId }).ok,
      ).toBe(false);
    }
    for (const entityIds of [[2, 3], [8], [1], [4], []]) {
      expect(submitCommand(state, { ...escort, entityIds }).ok).toBe(false);
    }
    state.entities.find((e) => e.id === 2)!.health = 0;
    expect(submitCommand(state, { ...escort, entityIds: [3] }).ok).toBe(false);
    expect(state.commands).toEqual([]);
  });

  it("ends an active escort and preserves other orders when a queued escort loses its target", () => {
    const state = createGame();
    submitCommand(state, { ...escort, entityIds: [3] });
    submitCommand(state, {
      type: "move",
      playerId: 0,
      tick: 0,
      entityIds: [4],
      destination: tileCenter(12, 9),
    });
    submitCommand(state, { ...escort, entityIds: [4], tick: 2 });
    step(state);
    state.entities.find((e) => e.id === 2)!.health = 0;
    advance(state, 2);
    expect(state.entities.find((e) => e.id === 3)!.order.type).toBe("idle");
    expect(state.entities.find((e) => e.id === 4)!.order.type).toBe("move");
  });

  it("replays and resumes the same escort through a delivery", () => {
    const original = createGame(),
      replay = createGame();
    for (const state of [original, replay]) submitCommand(state, escort);
    advance(original, 80);
    const resumed = restore(serialize(original));
    advance(original, 400);
    advance(resumed, 400);
    advance(replay, 480);
    expect(original.players[0].gathered).toBeGreaterThan(0);
    expect(serialize(resumed)).toBe(serialize(original));
    expect(serialize(replay)).toBe(serialize(original));
  });
});
