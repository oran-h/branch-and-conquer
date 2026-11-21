import { describe, expect, it } from "vitest";
import {
  createGame,
  distance,
  hashState,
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
import { restore, serialize } from "@bac/simulation";
import { SkirmishOpponent } from "@bac/computer-ai";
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

/** Steps until one side's units in `ids` are all destroyed; returns the tick count. */
function fight(state: GameState, ids: number[], limit = 2000): number {
  const start = state.tick;
  const alive = (owner: number) =>
    state.entities.some((e) => ids.includes(e.id) && e.owner === owner);
  while (alive(0) && alive(1) && state.tick - start < limit) step(state);
  return state.tick - start;
}

describe("tank", () => {
  it("is a valid, producible heavy unit: tougher, harder-hitting, slower and costlier than a Sentinel", () => {
    expect(() => validateDefinitions(DEFINITIONS)).not.toThrow();
    expect(UNIT_KINDS).toContain("tank");
    expect(tank.behavior).toBe("combat");
    expect(tank.damage).toBeGreaterThanOrEqual(4 * sentinel.damage);
    expect(tank.health).toBeGreaterThan(sentinel.health);
    expect(tank.cost).toBeGreaterThan(sentinel.cost);
    expect(tank.buildTicks).toBeGreaterThan(sentinel.buildTicks);
    expect(tank.speed).toBeLessThan(sentinel.speed);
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
    expect(target.maxHealth - target.health).toBe(tank.damage);
    const first = state.tick;
    while (target.health > target.maxHealth - 2 * tank.damage) step(state);
    expect(target.health).toBe(target.maxHealth - 2 * tank.damage);
    expect(state.tick - first).toBe(tank.cooldown);
    expect(attacker.health).toBe(tank.health);
  });

  it("destroys a Sentinel in two shots and survives the duel", () => {
    const state = emptyField();
    const heavy = spawnEntity(state, "tank", 0, tileCenter(10, 10));
    const light = spawnEntity(state, "soldier", 1, tileCenter(12, 10));
    const ticks = fight(state, [heavy.id, light.id]);
    expect(state.entities.some((e) => e.id === light.id)).toBe(false);
    expect(heavy.health).toBeGreaterThan(tank.health / 2);
    // Two shots: one at contact and one a cooldown later.
    expect(ticks).toBeLessThanOrEqual(tank.cooldown + 5);
  });

  it("loses to five Sentinels that together cost more", () => {
    const state = emptyField();
    const heavy = spawnEntity(state, "tank", 1, tileCenter(13, 10));
    const squad = [8, 9, 10, 11, 12].map((y) =>
      spawnEntity(state, "soldier", 0, tileCenter(11, y)),
    );
    expect(5 * sentinel.cost).toBeGreaterThan(tank.cost);
    fight(state, [heavy.id, ...squad.map((e) => e.id)]);
    expect(state.entities.some((e) => e.id === heavy.id)).toBe(false);
    const survivors = squad.filter((s) =>
      state.entities.some((e) => e.id === s.id),
    );
    expect(survivors.length).toBeGreaterThanOrEqual(2);
  });

  it("destroys a finished Turret on its own, and two tanks do it comfortably", () => {
    // The Turret (270 credits, range 4000) outranges the tank (3500), so the
    // tank takes fire on its approach. A balance change to either side should
    // be a deliberate decision that updates this scenario.
    const duel = (tanks: number) => {
      const state = emptyField();
      const turret = spawnEntity(state, "turret", 1, tileCenter(20, 14));
      turret.construction = 0;
      const attackers = Array.from({ length: tanks }, (_, i) =>
        spawnEntity(state, "tank", 0, tileCenter(12, 13 + i * 2)),
      );
      submitCommand(state, {
        type: "attack",
        playerId: 0,
        tick: state.tick,
        entityIds: attackers.map((e) => e.id),
        targetId: turret.id,
      });
      fight(state, [turret.id, ...attackers.map((e) => e.id)], 3000);
      return {
        turretAlive: state.entities.some((e) => e.id === turret.id),
        health: attackers.map(
          (a) => state.entities.find((e) => e.id === a.id)?.health ?? 0,
        ),
      };
    };
    const one = duel(1);
    expect(one.turretAlive).toBe(false);
    expect(one.health[0]).toBeGreaterThan(0);
    // Armor classes (#146): the Turret is a rifle and hits the heavy Tank for
    // 6 instead of 12, so a lone Tank now keeps 282 of 450 health (it lost
    // over half before). The Sniper Tower is the anti-armor defense.
    expect(one.health[0]).toBe(282);
    const two = duel(2);
    expect(two.turretAlive).toBe(false);
    expect(two.health.every((h) => h > tank.health / 2)).toBe(true);
  });

  it("is built and sent into battle by the computer opponent", () => {
    const state = createGame();
    let builtAt = -1;
    while (state.outcome === "playing" && state.tick < 6000 && builtAt < 0) {
      advance(state, 20, [1]);
      if (state.entities.some((e) => e.kind === "tank" && e.owner === 1))
        builtAt = state.tick;
    }
    expect(builtAt).toBeGreaterThan(0);
    advance(state, 2400, [1]);
    expect(
      state.entities.some(
        (e) => e.kind === "tank" && e.owner === 1 && e.order.type !== "idle",
      ) || state.outcome !== "playing",
    ).toBe(true);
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

  it("continues identically from a snapshot taken while a tank is in production", () => {
    const state = createGame();
    state.players[0].credits = 1000;
    produce(state, "tank", 0);
    advance(state, 150, [1]);
    expect(headquarters(state, 0)!.queue[0]?.kind).toBe("tank");
    const resumed = restore(serialize(state));
    advance(state, 1500, [1]);
    advance(resumed, 1500, [1]);
    expect(state.entities.some((e) => e.kind === "tank" && e.owner === 0)).toBe(
      true,
    );
    expect(hashState(resumed)).toBe(hashState(state));
  });

  it("pauses the opponent's reinforcements while it saves for a tank, within a pinned bound", () => {
    // The opponent saves for each tank instead of buying Sentinels. Ticks in
    // which it could afford a Sentinel and had queue space but queued nothing
    // measure that pause (red opponent, idle blue). On the Sentinel-only rule
    // the longest such stretch was 19 ticks; with tanks it is 540 (27 s).
    // Buying Sentinels while saving instead never reaches 300 credits with
    // two harvesters, so this bound pins the intended trade-off.
    const state = createGame();
    const opponent = new SkirmishOpponent();
    let stretch = 0,
      longest = 0,
      firstTank = -1;
    while (state.outcome === "playing" && state.tick < 4000) {
      const commands = opponent.commands(state, 1);
      const hq = headquarters(state, 1)!;
      const idle =
        state.players[1].credits >= sentinel.cost &&
        hq.queue.length < 2 &&
        !commands.some((c) => c.type === "produce");
      stretch = idle ? stretch + 1 : 0;
      longest = Math.max(longest, stretch);
      for (const command of commands) submitCommand(state, command);
      if (
        firstTank < 0 &&
        state.entities.some((e) => e.kind === "tank" && e.owner === 1)
      )
        firstTank = state.tick;
      step(state);
    }
    expect(firstTank).toBeGreaterThan(0);
    expect(firstTank).toBeLessThanOrEqual(1200);
    expect(longest).toBeGreaterThan(0);
    expect(longest).toBeLessThanOrEqual(600);
  });

  it("replays identically with tank production on both sides", () => {
    const run = () => {
      const state = createGame();
      produce(state, "tank", 0);
      advance(state, 1500, [1]);
      return hashState(state);
    };
    expect(run()).toBe(run());
  });
});
