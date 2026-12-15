import { describe, expect, it } from "vitest";
import {
  createGame,
  distance,
  headquarters,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import {
  DEFINITIONS,
  HARVEST_CAPACITY,
  MINE_DAMAGE,
  UNIT_KINDS,
  tileCenter,
  validateDefinitions,
} from "@bac/content";
import { TILE } from "@bac/shared";
import type { GameState } from "@bac/shared";
import { advance } from "./index";
import { exploreAll } from "./explore";

const tank = DEFINITIONS.tank,
  sentinel = DEFINITIONS.soldier;

const produce = (state: GameState, kind = "tank", playerId = 0) =>
  submitCommand(state, {
    type: "produce",
    playerId,
    tick: state.tick,
    headquartersId: headquarters(state, playerId as 0 | 1)!.id,
    kind,
  });

/** A battlefield with only the two headquarters, which stay out of range. */
function emptyField(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  // Duels measure combat, not scouting.
  return exploreAll(state);
}

describe("tank", () => {
  it("is a valid, producible heavy unit: tougher, harder-hitting, slower and costlier than a Sentinel", () => {
    expect(() => validateDefinitions(DEFINITIONS)).not.toThrow();
    expect(UNIT_KINDS).toContain("tank");
    expect(tank.behavior).toBe("combat");
    expect(tank.weapon!.damage).toBeGreaterThanOrEqual(
      4 * sentinel.weapon!.damage,
    );
    expect(tank.health).toBeGreaterThan(sentinel.health);
    expect(tank.cost).toBeGreaterThan(sentinel.cost);
    expect(tank.buildTicks).toBeGreaterThan(sentinel.buildTicks);
    expect(tank.movement!.speed).toBeLessThan(sentinel.movement!.speed);
    // Group moves place units 650 apart; two tanks must fit side by side.
    expect(tank.radius * 2).toBeLessThan(650);
  });

  it("charges its cost, refunds the unbuilt part, and rejects it when unaffordable", () => {
    const state = createGame();
    expect(state.players[0].credits).toBe(360);
    expect(produce(state)).toEqual({ ok: true });
    step(state);
    expect(state.players[0].credits).toBe(360 - tank.cost);
    expect(produce(state)).toEqual({
      ok: false,
      reason: "Not enough credits.",
    });
    advance(state, tank.buildTicks / 3 - 1);
    const hq = headquarters(state, 0)!;
    const remaining = hq.queue[0]!.remaining;
    const credits = state.players[0].credits;
    expect(
      submitCommand(state, {
        type: "cancel",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq.id,
      }).ok,
    ).toBe(true);
    step(state);
    expect(state.players[0].credits).toBe(
      credits + Math.floor((tank.cost * remaining) / tank.buildTicks),
    );
    expect(hq.queue).toHaveLength(0);
  });

  it("is produced after its build time beside headquarters, clear of other units, and attack-moves to the rally", () => {
    const state = createGame();
    const target = tileCenter(14, 22);
    submitCommand(state, {
      type: "set-rally",
      playerId: 0,
      tick: 0,
      headquartersId: 1,
      destination: target,
    });
    expect(produce(state)).toEqual({ ok: true });
    const tanks = () => state.entities.filter((e) => e.kind === "tank");
    advance(state, tank.buildTicks - 1);
    expect(tanks()).toHaveLength(0);
    step(state);
    const [made] = tanks();
    expect(made).toBeDefined();
    expect(made!.owner).toBe(0);
    expect(made!.health).toBe(tank.health);
    expect(made!.order).toEqual({ type: "attack-move", destination: target });
    for (const other of state.entities)
      if (other.id !== made!.id && other.kind !== "headquarters")
        expect(distance(made!, other)).toBeGreaterThanOrEqual(
          tank.radius + DEFINITIONS[other.kind].radius,
        );
    expect(state.players[0].produced).toBe(1);
  });

  it("hits for its full damage once per cooldown", () => {
    const state = emptyField();
    const attacker = spawnEntity(state, "tank", 0, tileCenter(10, 10));
    const target = spawnEntity(state, "harvester", 1, tileCenter(13, 10));
    target.order = { type: "idle" };
    while (target.health === target.maxHealth && state.tick < 100) step(state);
    expect(target.maxHealth - target.health).toBe(tank.weapon!.damage);
    const first = state.tick;
    while (target.health > target.maxHealth - 2 * tank.weapon!.damage)
      step(state);
    expect(target.health).toBe(target.maxHealth - 2 * tank.weapon!.damage);
    expect(state.tick - first).toBe(tank.weapon!.cooldown);
    expect(attacker.health).toBe(tank.health);
  });

  it("cannot place a mine, and an enemy mine still damages it", () => {
    const state = emptyField();
    const own = spawnEntity(state, "tank", 0, tileCenter(12, 12));
    // Mines stay a Sentinel-only action (#37): the generic combat handling
    // for tanks must not extend it.
    const placed = submitCommand(state, {
      type: "place-mine",
      playerId: 0,
      tick: state.tick,
      sentinelId: own.id,
    });
    expect(placed).toMatchObject({ ok: false });
    expect(state.players[0].credits).toBe(360);
    const tileX = Math.floor(own.x / TILE),
      tileY = Math.floor(own.y / TILE);
    state.mines.push({ owner: 1, tileX, tileY });
    step(state);
    expect(state.mines).toEqual([]);
    expect(own.health).toBe(tank.health - MINE_DAMAGE);
  });

  it("escorts a friendly Harvester like a Sentinel: the same order and distance at every load and delivery", () => {
    /** Escort distance at each stop of the Harvester, for one escorting unit. */
    const escortDistances = (kind: "tank" | "soldier") => {
      const state = createGame();
      const harvester = state.entities.find(
        (e) => e.owner === 0 && e.kind === "harvester",
      )!;
      // Beside the headquarters, where a produced unit leaves it.
      const unit = spawnEntity(state, kind, 0, tileCenter(9, 36));
      expect(
        submitCommand(state, {
          type: "escort",
          playerId: 0,
          tick: state.tick,
          entityIds: [unit.id],
          targetId: harvester.id,
        }).ok,
      ).toBe(true);
      const distances: number[] = [];
      for (let i = 0; i < 2000 && distances.length < 6; i++) {
        const cargo = harvester.cargo,
          gathered = state.players[0].gathered;
        step(state);
        const loaded =
          cargo < HARVEST_CAPACITY && harvester.cargo === HARVEST_CAPACITY;
        if (loaded || gathered < state.players[0].gathered) {
          expect(unit.order).toEqual({
            type: "escort",
            targetId: harvester.id,
          });
          distances.push(distance(unit, harvester) / TILE);
        }
      }
      return distances;
    };
    const tankDistances = escortDistances("tank"),
      sentinelDistances = escortDistances("soldier");
    // Three loads and three deliveries; the slower tank keeps up all the same.
    expect(tankDistances).toHaveLength(6);
    tankDistances.forEach((d, i) =>
      expect(Math.abs(d - sentinelDistances[i]!)).toBeLessThan(0.5),
    );
  });
});
