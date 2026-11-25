import { describe, expect, it } from "vitest";
import {
  ELITE_KILLS,
  VETERAN_KILLS,
  tileCenter,
  veterancyDamagePercent,
  veterancyRank,
} from "@bac/content";
import {
  createGame,
  hashState,
  restore,
  serialize,
  shotDamage,
  spawnEntity,
  step,
} from "@bac/simulation";
import type { GameState } from "@bac/shared";

// Veterancy: a unit that scores kills ranks up and deals more damage. Rank is
// derived from the kill count; only surviving enemy units earn kills, and only
// for slain units, so buildings and ability kills grant nothing.

/** A match with only the two headquarters, so nothing disturbs the test units. */
function field(): GameState {
  const state = createGame(2026);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.players[0].credits = 5000;
  state.players[1].credits = 5000;
  return state;
}

const at = (tx: number, ty: number) => tileCenter(tx, ty);
const killsOf = (state: GameState, id: number) =>
  state.entities.find((e) => e.id === id)?.kills;

describe("veterancy rank and damage (pure)", () => {
  it("ranks a unit by its kill count", () => {
    expect(veterancyRank(0)).toBe("recruit");
    expect(veterancyRank(VETERAN_KILLS - 1)).toBe("recruit");
    expect(veterancyRank(VETERAN_KILLS)).toBe("veteran");
    expect(veterancyRank(ELITE_KILLS - 1)).toBe("veteran");
    expect(veterancyRank(ELITE_KILLS)).toBe("elite");
    expect(veterancyRank(ELITE_KILLS + 10)).toBe("elite");
  });

  it("scales damage 100 / 125 / 150 percent by rank", () => {
    expect(veterancyDamagePercent(0)).toBe(100);
    expect(veterancyDamagePercent(VETERAN_KILLS)).toBe(125);
    expect(veterancyDamagePercent(ELITE_KILLS)).toBe(150);
  });
});

describe("veterancy changes real combat damage (shotDamage)", () => {
  it.each([
    ["tank", 60, 75, 90],
    ["soldier", 13, 16, 20],
  ] as const)(
    "a %s deals recruit/veteran/elite damage to a light-armour target",
    (kind, recruit, veteran, elite) => {
      const state = field();
      const target = spawnEntity(state, "soldier", 1, at(30, 20)); // light armour
      const atk = spawnEntity(state, kind, 0, at(28, 20));
      atk.kills = 0;
      expect(shotDamage(state, atk, target)).toBe(recruit);
      atk.kills = VETERAN_KILLS;
      expect(shotDamage(state, atk, target)).toBe(veteran);
      atk.kills = ELITE_KILLS;
      expect(shotDamage(state, atk, target)).toBe(elite);
    },
  );
});

describe("earning kills in combat", () => {
  function run(state: GameState, ticks: number) {
    for (let t = 0; t < ticks; t++) step(state);
  }

  it("credits the unit that lands the killing shot, and no one else", () => {
    const state = field();
    const tank = spawnEntity(state, "tank", 0, at(30, 20));
    const prey = spawnEntity(state, "soldier", 1, at(32, 20));
    prey.health = 1; // one tank shot finishes it
    const bystander = spawnEntity(state, "tank", 0, at(10, 42)); // far, never fights
    run(state, 10);
    expect(state.entities.some((e) => e.id === prey.id)).toBe(false);
    expect(killsOf(state, tank.id)).toBe(1);
    expect(killsOf(state, bystander.id)).toBe(0);
  });

  it("ranks a unit up to Veteran after two kills, then it hits harder", () => {
    const state = field();
    const tank = spawnEntity(state, "tank", 0, at(30, 20));
    for (const tx of [32, 28]) {
      const prey = spawnEntity(state, "soldier", 1, at(tx, 20));
      prey.health = 1;
    }
    run(state, 60); // one shot per cooldown clears both
    expect(killsOf(state, tank.id)).toBe(VETERAN_KILLS);
    const target = spawnEntity(state, "soldier", 1, at(30, 24));
    expect(
      shotDamage(
        state,
        state.entities.find((e) => e.id === tank.id)!,
        target,
      ),
    ).toBe(75);
  });

  it("gives no kill for destroying a building (only slain units count)", () => {
    const state = field();
    const tank = spawnEntity(state, "tank", 0, at(30, 20));
    const turret = spawnEntity(state, "turret", 1, at(32, 20));
    turret.health = 1;
    turret.construction = 0;
    run(state, 10);
    expect(state.entities.some((e) => e.id === turret.id)).toBe(false);
    expect(killsOf(state, tank.id)).toBe(0);
  });

  it("gives no kill to a healer (Medic), but does to a plain unit in the same spot", () => {
    // A healer's weapon fires to heal; a kill it happens to land is incidental,
    // so it earns no combat rank. Staged by hand so the only difference between
    // the two runs is the killer's kind, isolating the healer guard.
    const stage = (killerKind: "medic" | "soldier") => {
      const state = field();
      const killer = spawnEntity(state, killerKind, 0, at(10, 10));
      const victim = spawnEntity(state, "soldier", 1, at(60, 40));
      victim.health = 0;
      victim.lastAttackerId = killer.id;
      victim.lastAttackedTick = state.tick;
      step(state);
      return killsOf(state, killer.id);
    };
    expect(stage("medic")).toBe(0);
    expect(stage("soldier")).toBe(1);
  });

  it("gives no kill when the lethal blow was not a shot this tick, or was friendly", () => {
    // No combat (units out of range); deaths are staged by hand to isolate the
    // credit rule that resolveOutcome applies.
    const stale = field();
    const killerA = spawnEntity(stale, "tank", 0, at(10, 10));
    const victimA = spawnEntity(stale, "soldier", 1, at(60, 40));
    victimA.health = 0;
    victimA.lastAttackerId = killerA.id;
    victimA.lastAttackedTick = stale.tick - 1; // an earlier shot, or area damage
    step(stale);
    expect(killsOf(stale, killerA.id)).toBe(0);

    const friendly = field();
    const killerB = spawnEntity(friendly, "tank", 0, at(10, 10));
    const victimB = spawnEntity(friendly, "soldier", 0, at(60, 40)); // same owner
    victimB.health = 0;
    victimB.lastAttackerId = killerB.id;
    victimB.lastAttackedTick = friendly.tick;
    step(friendly);
    expect(killsOf(friendly, killerB.id)).toBe(0);
  });
});

describe("veterancy survives save and load", () => {
  it("keeps a unit's kills and its damage across serialize/restore", () => {
    const state = field();
    const tank = spawnEntity(state, "tank", 0, at(30, 20));
    tank.kills = VETERAN_KILLS;
    const target = spawnEntity(state, "soldier", 1, at(28, 20));
    const twin = restore(serialize(state));
    expect(hashState(twin)).toBe(hashState(state));
    const twinTank = twin.entities.find((e) => e.id === tank.id)!;
    const twinTarget = twin.entities.find((e) => e.id === target.id)!;
    expect(twinTank.kills).toBe(VETERAN_KILLS);
    expect(shotDamage(twin, twinTank, twinTarget)).toBe(75);
  });

  it("defaults kills to 0 for an older snapshot and rejects an invalid one", () => {
    const base = JSON.parse(serialize(field()));
    const withKills = (kills: unknown) => {
      const snap = structuredClone(base);
      for (const e of snap.entities) {
        if (kills === undefined) delete e.kills;
        else e.kills = kills;
      }
      return JSON.stringify(snap);
    };
    // Old snapshot with no kills field loads, defaulting to 0.
    const loaded = restore(withKills(undefined));
    expect(loaded.entities.every((e) => e.kills === 0)).toBe(true);
    // A negative count could not have been produced.
    expect(() => restore(withKills(-1))).toThrow();
    expect(() => restore(withKills(1.5))).toThrow();
  });
});
