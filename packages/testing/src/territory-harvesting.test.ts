import { describe, expect, it } from "vitest";
import {
  TERRITORY,
  HARVEST_TICKS,
  validateTerritory,
  type TerritoryRules,
} from "@bac/content";
import { TILE, type Entity, type GameState, type PlayerId } from "@bac/shared";
import {
  createGame,
  step,
  submitCommand,
  validateCommand,
} from "@bac/simulation";

/**
 * Territory and the economy (#365): a Harvester may not take crystals from a
 * deposit on enemy territory. Neutral and own deposits work as before.
 *
 * The rules here never update the border after tick 0, so each test controls
 * exactly which tiles belong to whom.
 */
const FROZEN: TerritoryRules = {
  ...TERRITORY,
  updateIntervalTicks: 1_000_000_000,
};

function advance(state: GameState, ticks: number): void {
  for (let i = 0; i < ticks; i++) step(state, undefined, FROZEN);
}

const tileIndex = (state: GameState, point: { x: number; y: number }) =>
  Math.floor(point.y / TILE) * state.map.width + Math.floor(point.x / TILE);

function blueHarvester(state: GameState): Entity {
  return state.entities.find((e) => e.owner === 0 && e.kind === "harvester")!;
}

/** The deposit the blue Harvester heads for in a new game. */
function firstDeposit(state: GameState) {
  advance(state, 1);
  const order = blueHarvester(state).order;
  expect(order.type).toBe("harvest");
  const id = order.type === "harvest" ? order.depositId : null;
  return state.map.deposits.find((d) => d.id === id)!;
}

function setDepositOwner(state: GameState, depositId: number, owner: number) {
  const deposit = state.map.deposits.find((d) => d.id === depositId)!;
  state.territory!.owner[tileIndex(state, deposit)] = owner;
}

describe("harvesting and territory", () => {
  it("a harvester never takes crystals from a deposit on enemy territory", () => {
    const state = createGame();
    const target = firstDeposit(state);
    const before = target.amount;
    setDepositOwner(state, target.id, 1);
    advance(state, 1200);
    expect(target.amount).toBe(before);
    expect(state.players[0].gathered).toBeGreaterThan(0);
  });

  it("without the restriction a harvester takes crystals from an enemy-territory deposit", () => {
    const state = createGame();
    const target = firstDeposit(state);
    const before = target.amount;
    setDepositOwner(state, target.id, 1);
    const open = { ...FROZEN, restrictEnemyDeposits: false };
    for (let i = 0; i < 1200; i++) step(state, undefined, open);
    expect(target.amount).toBeLessThan(before);
    expect(() =>
      validateTerritory({
        ...TERRITORY,
        restrictEnemyDeposits: 1 as unknown as boolean,
      }),
    ).toThrow();
  });

  it("a harvester whose deposit flips mid-trip delivers its cargo and moves on", () => {
    const state = createGame();
    const target = firstDeposit(state);
    const harvester = blueHarvester(state);
    let guard = 0;
    while (harvester.cargo === 0 && guard++ < 2000) advance(state, 1);
    expect(harvester.cargo).toBeGreaterThan(0);
    setDepositOwner(state, target.id, 1);
    // Nobody mines the flipped field any more: its amount never drops. It
    // may rise, because a field that still holds crystals regrows (#269).
    let previous = target.amount;
    for (let i = 0; i < 1200; i++) {
      advance(state, 1);
      expect(target.amount).toBeGreaterThanOrEqual(previous);
      previous = target.amount;
    }
    expect(state.players[0].gathered).toBeGreaterThan(0);
    const order = harvester.order;
    if (order.type === "harvest") expect(order.depositId).not.toBe(target.id);
  });

  it("with every deposit on enemy territory harvesters idle without errors", () => {
    const state = createGame();
    for (const deposit of state.map.deposits)
      setDepositOwner(state, deposit.id, 1);
    expect(() => advance(state, 600)).not.toThrow();
    // Red owns every deposit, so only red harvests.
    expect(state.players[0].gathered).toBe(0);
    expect(blueHarvester(state).cargo).toBe(0);
    expect(state.players[1].gathered).toBeGreaterThan(0);
  });

  it("neutral and own deposits are harvested as before", () => {
    const owned = createGame();
    const neutral = createGame();
    for (const deposit of neutral.map.deposits)
      setDepositOwner(neutral, deposit.id, -1);
    advance(owned, 1000);
    advance(neutral, 1000);
    expect(owned.players[0].gathered).toBeGreaterThan(0);
    expect(owned.players[0].gathered).toBe(neutral.players[0].gathered);
  });

  it("the harvest command is rejected for an enemy-territory deposit", () => {
    const state = createGame();
    const target = firstDeposit(state);
    const command = {
      type: "harvest",
      playerId: 0,
      tick: state.tick,
      entityIds: [blueHarvester(state).id],
      depositId: target.id,
    };
    expect(validateCommand(state, command)).toEqual({ ok: true });
    setDepositOwner(state, target.id, 1);
    expect(validateCommand(state, command)).toEqual({
      ok: false,
      reason: "That deposit is in enemy territory.",
    });
  });

  it.each([0, 1] as const)(
    "player %i admits and routes to an unseen deposit without learning its owner",
    (owner) => {
      const neutral = createGame();
      neutral.entities = neutral.entities.filter(
        (e) =>
          e.kind === "headquarters" ||
          (e.owner === owner && e.kind === "harvester"),
      );
      neutral.tick = 1;
      const worker = neutral.entities.find(
        (e) => e.owner === owner && e.kind === "harvester",
      )!;
      const target = neutral.map.deposits.find(
        (d) =>
          d.amount > 0 && neutral.explored[owner][tileIndex(neutral, d)] === 0,
      )!;
      expect(target).toBeTruthy();
      const hostile = structuredClone(neutral);
      setDepositOwner(hostile, target.id, owner === 0 ? 1 : 0);
      const command = {
        type: "harvest" as const,
        playerId: owner,
        tick: neutral.tick,
        entityIds: [worker.id],
        depositId: target.id,
      };
      expect(submitCommand(neutral, command)).toEqual({ ok: true });
      expect(submitCommand(hostile, command)).toEqual({ ok: true });
      advance(neutral, 3);
      advance(hostile, 3);
      const route = (state: GameState) => {
        const unit = state.entities.find((e) => e.id === worker.id)!;
        return { x: unit.x, y: unit.y, order: unit.order, path: unit.path };
      };
      expect(route(hostile)).toEqual(route(neutral));
      expect(hostile.explored[owner][tileIndex(hostile, target)]).toBe(0);

      hostile.explored[owner][tileIndex(hostile, target)] = 1;
      expect(
        validateCommand(hostile, { ...command, tick: hostile.tick }),
      ).toEqual({
        ok: false,
        reason: "That deposit is in enemy territory.",
      });
      step(hostile, undefined, FROZEN);
      const order = hostile.entities.find((e) => e.id === worker.id)!.order;
      expect(order.type).toBe("harvest");
      if (order.type === "harvest") expect(order.depositId).not.toBe(target.id);
    },
  );

  it.each([0, 1] as const)(
    "player %i never loads from hidden hostile ground on arrival",
    (owner: PlayerId) => {
      const state = createGame();
      state.entities = state.entities.filter(
        (e) =>
          e.kind === "headquarters" ||
          (e.owner === owner && e.kind === "harvester"),
      );
      state.tick = 1;
      const worker = state.entities.find(
        (e) => e.owner === owner && e.kind === "harvester",
      )!;
      const target = state.map.deposits.find(
        (d) => d.amount > 0 && state.explored[owner][tileIndex(state, d)] === 0,
      )!;
      setDepositOwner(state, target.id, owner === 0 ? 1 : 0);
      worker.x = target.x;
      worker.y = target.y;
      worker.order = { type: "harvest", depositId: target.id };
      worker.harvestProgress = HARVEST_TICKS - 1;
      const before = target.amount;
      step(state, undefined, FROZEN);
      expect(target.amount).toBe(before);
      expect(worker.cargo).toBe(0);
      expect(worker.harvestProgress).toBe(0);
      expect(state.explored[owner][tileIndex(state, target)]).toBe(1);
      step(state, undefined, FROZEN);
      if (worker.order.type === "harvest")
        expect(worker.order.depositId).not.toBe(target.id);
    },
  );
});
