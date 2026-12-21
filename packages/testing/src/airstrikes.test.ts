import { describe, expect, it } from "vitest";
import {
  AIRSTRIKE_DAMAGE,
  AIRSTRIKE_COST,
  airstrikeDuration,
  tileCenter,
} from "@bac/content";
import { type GameState, type PlayerId, TILE } from "@bac/shared";
import {
  createGame,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { advance } from "./index";

function battlefield() {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

function order(
  state: GameState,
  tileX: number,
  tileY: number,
  owner: PlayerId = 0,
) {
  return {
    type: "airstrike",
    tick: state.tick,
    playerId: owner,
    headquartersId: headquarters(state, owner)!.id,
    tileX,
    tileY,
  };
}

function harvester(state: GameState, owner: PlayerId, x: number, y: number) {
  const unit = spawnEntity(state, "harvester", owner, tileCenter(x, y));
  unit.order = { type: "idle" };
  return unit;
}

describe("headquarters airstrikes", () => {
  it("validates headquarters, tile boundaries, extra fields and price before accepting a strike", () => {
    const state = battlefield();
    const strike = order(state, 4, 5);
    for (const changes of [
      { tileX: -1 },
      { tileX: state.map.width },
      { tileY: state.map.height },
      { tileX: 1.1 },
      { tileY: null },
      { tileY: undefined },
      { headquartersId: 6 },
      { headquartersId: 999 },
      { damage: 500 },
    ])
      expect(submitCommand(state, { ...strike, ...changes }).ok).toBe(false);
    state.players[0].credits = AIRSTRIKE_COST - 1;
    expect(submitCommand(state, strike).ok).toBe(false);
    expect(state.commands).toHaveLength(0);
  });

  it.each([true, false])(
    "reserves funds across production and airstrikes (production first: %s)",
    (productionFirst) => {
      const state = battlefield();
      state.players[0].credits = AIRSTRIKE_COST;
      const strike = order(state, 4, 5);
      const produce = {
        type: "produce",
        playerId: 0,
        tick: 0,
        headquartersId: 1,
        kind: "soldier",
      };
      const [first, second] = productionFirst
        ? [produce, strike]
        : [strike, produce];
      expect(submitCommand(state, first).ok).toBe(true);
      expect(submitCommand(state, second).ok).toBe(false);
      expect(state.players[0].credits).toBe(AIRSTRIKE_COST);
      step(state);
      expect(state.airstrikes.length).toBe(productionFirst ? 0 : 1);
    },
  );

  it.each([true, false])(
    "shares the last credits with mine placement (mine first: %s)",
    (mineFirst) => {
      const state = createGame();
      state.players[0].credits = AIRSTRIKE_COST;
      const strike = order(state, 7, 10);
      const mine = { type: "place-mine", tick: 0, playerId: 0, sentinelId: 3 };
      const [first, second] = mineFirst ? [mine, strike] : [strike, mine];
      expect(submitCommand(state, first).ok).toBe(true);
      expect(submitCommand(state, second)).toEqual({
        ok: false,
        reason: "Not enough credits.",
      });
      step(state);
      expect(state.mines.length).toBe(mineFirst ? 1 : 0);
      expect(state.airstrikes.length).toBe(mineFirst ? 0 : 1);
    },
  );

  it("applies a strike queued on the current tick on the next step, from that tick", () => {
    // Moved from airstrike.spec.ts: a strike accepted while the game stands
    // still (paused) waits as a pending command, then the next step flies it
    // from the tick it was queued, charged once.
    const state = battlefield();
    advance(state, 40);
    const tick = state.tick;
    const credits = state.players[0].credits - state.players[0].gathered;
    expect(submitCommand(state, order(state, 20, 8)).ok).toBe(true);
    expect(state.tick).toBe(tick);
    expect(state.airstrikes).toEqual([]);
    expect(state.commands.filter((c) => c.type === "airstrike")).toHaveLength(
      1,
    );
    step(state);
    expect(state.airstrikes).toEqual([
      { owner: 0, headquartersId: 1, tileX: 20, tileY: 8, startTick: tick },
    ]);
    expect(state.commands.filter((c) => c.type === "airstrike")).toEqual([]);
    expect(state.players[0].credits - state.players[0].gathered).toBe(
      credits - AIRSTRIKE_COST,
    );
  });

  it("charges once per pass, allows the other team to fly, then releases the slot", () => {
    const state = battlefield();
    for (const owner of [0, 1] as const) {
      const strike = order(state, 5, 8, owner);
      expect(submitCommand(state, strike).ok).toBe(true);
      expect(submitCommand(state, strike).ok).toBe(false);
    }
    step(state);
    for (const owner of [0, 1] as const) {
      expect(state.players[owner].credits).toBe(360 - AIRSTRIKE_COST);
      expect(submitCommand(state, order(state, 5, 8, owner)).ok).toBe(false);
    }
    advance(state, airstrikeDuration(state.map.width) + 1);
    expect(state.airstrikes).toEqual([]);
    expect(submitCommand(state, order(state, 5, 8)).ok).toBe(true);
  });

  it.each([0, 1] as const)(
    "drops in flight order and clips the far map edge for player %i",
    (owner) => {
      const state = battlefield();
      const x = owner === 0 ? state.map.width - 1 : 0;
      expect(submitCommand(state, order(state, x, 0, owner)).ok).toBe(true);
      const hits = [];
      for (let i = 0; i < airstrikeDuration(state.map.width) + 1; i++) {
        step(state);
        for (const event of state.events.filter(
          (e) => e.tick === state.tick - 1 && e.type === "airstrike-impact",
        ))
          hits.push({ x: Math.floor(event.to.x / TILE), tick: state.tick });
      }
      expect(hits.map((h) => h.x)).toEqual(
        owner === 0 ? [x - 1, x] : [x + 1, x],
      );
      expect(hits[1]!.tick - hits[0]!.tick).toBe(6);
      expect(state.airstrikes).toEqual([]);
    },
  );

  it("samples occupancy at each impact, includes both teams, and ignores adjacent rows", () => {
    const state = battlefield();
    const first = harvester(state, 0, 8, 10),
      second = harvester(state, 1, 9, 10);
    const leaving = harvester(state, 1, 10, 10),
      arriving = harvester(state, 0, 10, 9);
    const offRow = harvester(state, 0, 9, 9);
    expect(submitCommand(state, order(state, 9, 10)).ok).toBe(true);
    for (const [unit, y] of [
      [leaving, 11],
      [arriving, 10],
    ] as const) {
      expect(
        submitCommand(state, {
          type: "move",
          tick: 0,
          playerId: unit.owner,
          entityIds: [unit.id],
          destination: tileCenter(10, y),
        }).ok,
      ).toBe(true);
    }
    advance(state, 69);
    expect(first.health).toBe(first.maxHealth);
    step(state);
    expect(first.health).toBe(first.maxHealth - AIRSTRIKE_DAMAGE);
    expect(second.health).toBe(second.maxHealth);
    const restored = restore(serialize(state));
    advance(state, 6);
    expect(second.health).toBe(second.maxHealth - AIRSTRIKE_DAMAGE);
    expect(arriving.health).toBe(arriving.maxHealth);
    advance(state, 6);
    expect(arriving.health).toBe(arriving.maxHealth - AIRSTRIKE_DAMAGE);
    for (const unit of [leaving, offRow])
      expect(unit.health).toBe(unit.maxHealth);
    advance(restored, 12);
    expect(serialize(restored)).toBe(serialize(state));
    advance(state, 250);
    advance(restored, 250);
    expect(serialize(restored)).toBe(serialize(state));
    expect(first.health).toBe(first.maxHealth - AIRSTRIKE_DAMAGE);
  });

  it("leaves headquarters standing at full health on a direct hit", () => {
    const state = battlefield();
    const hq = headquarters(state, 1)!;
    const hqTileX = Math.floor(hq.x / TILE);
    const hqTileY = Math.floor(hq.y / TILE);
    expect(submitCommand(state, order(state, hqTileX, hqTileY)).ok).toBe(true);
    let directImpact = false;
    for (let i = 0; i < airstrikeDuration(state.map.width) + 1; i++) {
      step(state);
      if (
        state.events.some(
          (e) =>
            e.tick === state.tick - 1 &&
            e.type === "airstrike-impact" &&
            Math.floor(e.to.x / TILE) === hqTileX &&
            Math.floor(e.to.y / TILE) === hqTileY,
        )
      )
        directImpact = true;
    }
    expect(directImpact).toBe(true);
    expect(state.airstrikes).toEqual([]);
    expect(hq.health).toBe(hq.maxHealth);
  });

  it("loads snapshots saved before aircraft existed", () => {
    const { airstrikes, ...legacy } = battlefield();
    expect(restore(JSON.stringify(legacy)).airstrikes).toEqual(airstrikes);
  });

  it("absorbs airstrike damage in shield first and carries overflow into health", () => {
    const state = battlefield();
    const fullShield = spawnEntity(
      state,
      "shielded-sentinel",
      1,
      tileCenter(8, 10),
    );
    const partialShield = spawnEntity(
      state,
      "shielded-sentinel",
      1,
      tileCenter(9, 10),
    );
    partialShield.shield = 15;
    const depletedShield = spawnEntity(
      state,
      "shielded-sentinel",
      1,
      tileCenter(10, 10),
    );
    depletedShield.shield = 0;

    expect(submitCommand(state, order(state, 9, 10, 0)).ok).toBe(true);
    advance(state, 90);

    // Full shield (100) absorbs all of AIRSTRIKE_DAMAGE (35), leaving health untouched.
    expect(fullShield.shield).toBe(100 - AIRSTRIKE_DAMAGE);
    expect(fullShield.health).toBe(fullShield.maxHealth);

    // Partial shield (15) absorbs 15 and the rest overflows into health.
    expect(partialShield.shield).toBe(0);
    expect(partialShield.health).toBe(
      partialShield.maxHealth - (AIRSTRIKE_DAMAGE - 15),
    );

    // Depleted shield (0) takes full AIRSTRIKE_DAMAGE to health.
    expect(depletedShield.shield).toBe(0);
    expect(depletedShield.health).toBe(
      depletedShield.maxHealth - AIRSTRIKE_DAMAGE,
    );
  });

  // Balance from #201: a strike must matter against a squad without
  // replacing an attack on defenses.
  function strike(state: GameState, tileX: number, tileY: number) {
    expect(submitCommand(state, order(state, tileX, tileY)).ok).toBe(true);
    advance(state, airstrikeDuration(state.map.width) + 1);
    expect(state.airstrikes).toEqual([]);
  }

  it("leaves every Sentinel in a clump below half health and kills a wounded one", () => {
    const state = battlefield();
    const clump = [8, 9, 10].map((x) =>
      spawnEntity(state, "soldier", 1, tileCenter(x, 10)),
    );
    const wounded = spawnEntity(state, "soldier", 1, tileCenter(9, 11));
    for (const unit of [...clump, wounded]) unit.order = { type: "idle" };
    wounded.health = AIRSTRIKE_DAMAGE;
    strike(state, 9, 10);
    for (const unit of clump) {
      expect(unit.health).toBe(unit.maxHealth - AIRSTRIKE_DAMAGE);
      expect(unit.health).toBeLessThan(unit.maxHealth / 2);
    }
    // Off the strike row: untouched.
    expect(wounded.health).toBe(AIRSTRIKE_DAMAGE);
    state.players[0].credits = AIRSTRIKE_COST;
    strike(state, 9, 11);
    expect(wounded.health).toBeLessThanOrEqual(0);
  });

  it("needs five strikes to destroy a finished Turret", () => {
    const state = battlefield();
    const turret = spawnEntity(state, "turret", 1, tileCenter(9, 10));
    turret.construction = 0;
    state.players[0].credits = AIRSTRIKE_COST * 5;
    for (let i = 1; i <= 4; i++) {
      strike(state, 9, 10);
      expect(turret.health).toBe(turret.maxHealth - i * AIRSTRIKE_DAMAGE);
    }
    expect(turret.health).toBeGreaterThan(0);
    strike(state, 9, 10);
    expect(turret.health).toBeLessThanOrEqual(0);
  });

  it("rejects malformed, expired, and duplicate-owner airstrikes during restore", () => {
    const base = battlefield();
    base.tick = 100;

    const badTile = JSON.parse(serialize(base));
    badTile.airstrikes = [
      { owner: 0, headquartersId: 1, tileX: -1, tileY: 10, startTick: 100 },
    ];
    expect(() => restore(JSON.stringify(badTile))).toThrow(
      "Invalid pending airstrikes",
    );

    const futureTick = JSON.parse(serialize(base));
    futureTick.airstrikes = [
      { owner: 0, headquartersId: 1, tileX: 10, tileY: 10, startTick: 101 },
    ];
    expect(() => restore(JSON.stringify(futureTick))).toThrow(
      "Invalid pending airstrikes",
    );

    const duplicateOwner = JSON.parse(serialize(base));
    duplicateOwner.airstrikes = [
      { owner: 0, headquartersId: 1, tileX: 10, tileY: 10, startTick: 99 },
      { owner: 0, headquartersId: 1, tileX: 11, tileY: 10, startTick: 100 },
    ];
    expect(() => restore(JSON.stringify(duplicateOwner))).toThrow(
      "Invalid pending airstrikes",
    );

    expect(() => restore(" ".repeat(3_000_001))).toThrow(
      "Unsupported or invalid snapshot",
    );
  });
});
