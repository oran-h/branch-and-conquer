import { describe, expect, it } from "vitest";
import {
  IRON_CURTAIN_TICKS,
  PONTOON_BUILD_TICKS,
  PONTOON_HEALTH,
  TERRAIN_OPEN,
  TERRAIN_WATER,
  tileCenter,
} from "@bac/content";
import {
  canStand,
  createGame,
  headquarters,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import {
  attackPontoon,
  damagePontoon,
  nearestEnemyPontoon,
} from "../../simulation/src/systems/pontoons";
import { applyDamage } from "../../simulation/src/entities";
import { OWNERS } from "./iron-curtain-helpers";

function setupRiverWithPontoon() {
  const state = createGame(66);
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  for (let y = 12; y <= 24; y++) {
    for (let x = 12; x <= 24; x++) {
      const idx = y * state.map.width + x;
      state.map.terrain[idx] =
        x >= 18 && x <= 19 ? TERRAIN_WATER : TERRAIN_OPEN;
      if (state.map.elevation) state.map.elevation[idx] = 0;
    }
  }
  state.pontoons = [
    {
      id: 1,
      owner: 0,
      tiles: [
        { tileX: 18, tileY: 18 },
        { tileX: 19, tileY: 18 },
      ],
      nearBank: { tileX: 17, tileY: 18 },
      farBank: { tileX: 20, tileY: 18 },
      status: "active",
      progress: PONTOON_BUILD_TICKS,
      buildTicks: PONTOON_BUILD_TICKS,
      health: PONTOON_HEALTH,
      maxHealth: PONTOON_HEALTH,
      builderId: 99,
    },
  ];
  state.pontoonVersion = 1;
  return state;
}

describe("Pontoon destruction, naval counterplay, and collapse casualties (#684)", () => {
  it("respects ground targeting and setup readiness before firing at a pontoon", () => {
    for (const owner of [0, 1] as const) {
      const state = setupRiverWithPontoon();
      state.pontoons = [{ ...state.pontoons![0]!, owner: owner === 0 ? 1 : 0 }];
      state.explored[owner].fill(1);
      const flak = spawnEntity(state, "flak-truck", owner, tileCenter(17, 18));
      expect(nearestEnemyPontoon(state, flak, 5000)).toBeUndefined();
      expect(flak.weapon!.nextAttack).toBeLessThanOrEqual(state.tick);
      const gunner = spawnEntity(
        state,
        "machine-gunner",
        owner,
        tileCenter(17, 18),
      );
      const target = nearestEnemyPontoon(state, gunner, 3400);
      expect(target).toBeDefined();
      const health = state.pontoons![0]!.health;
      gunner.movedAt = state.tick;
      expect(attackPontoon(state, gunner, target!)).toBe(true);
      expect(state.pontoons![0]!.health).toBe(health);
      state.tick += 30;
      expect(attackPontoon(state, gunner, target!)).toBe(true);
      expect(state.pontoons![0]!.health).toBeLessThan(health);
    }
  });

  it("does not let infantry-only Flame Troopers acquire or damage a pontoon", () => {
    for (const owner of [0, 1] as const) {
      const state = setupRiverWithPontoon();
      state.pontoons = [{ ...state.pontoons![0]!, owner: owner === 0 ? 1 : 0 }];
      const flame = spawnEntity(
        state,
        "flame-trooper",
        owner,
        tileCenter(17, 18),
      );
      const pontoon = state.pontoons[0]!;
      const target = { pontoon, point: tileCenter(18, 18) };
      const health = pontoon.health;
      const reload = flame.weapon!.nextAttack;

      expect(nearestEnemyPontoon(state, flame, 1800)).toBeUndefined();
      expect(attackPontoon(state, flame, target)).toBe(false);
      expect(pontoon.health).toBe(health);
      expect(flame.weapon!.nextAttack).toBe(reload);
    }
  });

  it("holds artillery fire until an allied spotter sees the bridge for either army", () => {
    for (const owner of [0, 1] as const) {
      const state = setupRiverWithPontoon();
      state.pontoons = [{ ...state.pontoons![0]!, owner: owner === 0 ? 1 : 0 }];
      state.explored[owner].fill(1);
      const gun = spawnEntity(state, "artillery", owner, tileCenter(12, 18));
      const target = nearestEnemyPontoon(state, gun, 32000);
      expect(target).toBeDefined();
      const health = state.pontoons![0]!.health;
      expect(attackPontoon(state, gun, target!)).toBe(true);
      expect(state.pontoons![0]!.health).toBe(health);
      spawnEntity(state, "soldier", owner, tileCenter(17, 18));
      expect(attackPontoon(state, gun, target!)).toBe(true);
      expect(state.pontoons![0]!.health).toBeLessThan(health);
    }
  });

  it("destroys enemy pontoon via Gunboat fire, sinks units on the span, and reopens waterway", () => {
    const state = setupRiverWithPontoon();
    const onSpan = spawnEntity(state, "soldier", 0, tileCenter(18, 18));
    const onBank = spawnEntity(state, "soldier", 0, tileCenter(12, 18));
    const boat = spawnEntity(state, "gunboat", 1, tileCenter(18, 16));

    expect(canStand(state, "water", 18, 18)).toBe(false);
    // Reduce pontoon health so a single Gunboat + collapse test finishes cleanly
    state.pontoons![0]!.health = 60;
    for (let t = 0; t < 250 && state.pontoons!.length > 0; t++) step(state);

    expect(state.pontoons).toHaveLength(0);
    expect(state.pontoonVersion).toBe(2);
    expect(onSpan.health).toBeLessThanOrEqual(0);
    expect(onBank.health).toBeGreaterThan(0);
    expect(canStand(state, "water", 18, 18)).toBe(true);
    expect(state.events.some((e) => e.type === "pontoon-destroyed")).toBe(true);
    expect(boat.health).toBeGreaterThan(0);
  });

  it("sinks a shielded occupant while leaving bank survivors intact", () => {
    const state = setupRiverWithPontoon();
    const shielded = spawnEntity(
      state,
      "shielded-sentinel",
      0,
      tileCenter(19, 18),
    );
    const onBank = spawnEntity(state, "soldier", 0, tileCenter(20, 18));
    shielded.shield = 100;
    damagePontoon(state, state.pontoons![0]!, PONTOON_HEALTH);
    expect(state.pontoons).toHaveLength(0);
    expect(shielded.health).toBeLessThanOrEqual(0);
    expect(onBank.health).toBeGreaterThan(0);
  });

  it("sinks Iron-Curtained and unprotected occupants on collapse for either army", () => {
    for (const owner of OWNERS) {
      const state = createGame(66);
      state.explored[0].fill(1);
      state.explored[1].fill(1);
      state.players[owner].credits = 2000;
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      for (let y = 12; y <= 24; y++) {
        for (let x = 12; x <= 24; x++) {
          const idx = y * state.map.width + x;
          state.map.terrain[idx] =
            x >= 18 && x <= 22 ? TERRAIN_WATER : TERRAIN_OPEN;
          if (state.map.elevation) state.map.elevation[idx] = 0;
        }
      }
      state.pontoons = [
        {
          id: 1,
          owner,
          tiles: [
            { tileX: 18, tileY: 18 },
            { tileX: 19, tileY: 18 },
            { tileX: 20, tileY: 18 },
            { tileX: 21, tileY: 18 },
            { tileX: 22, tileY: 18 },
          ],
          nearBank: { tileX: 17, tileY: 18 },
          farBank: { tileX: 23, tileY: 18 },
          status: "active",
          progress: PONTOON_BUILD_TICKS,
          buildTicks: PONTOON_BUILD_TICKS,
          health: PONTOON_HEALTH,
          maxHealth: PONTOON_HEALTH,
          builderId: 99,
        },
      ];
      state.pontoonVersion = 1;

      const protectedUnit = spawnEntity(
        state,
        "soldier",
        owner,
        tileCenter(20, 18),
      );
      const exposed = spawnEntity(state, "soldier", owner, tileCenter(19, 18));
      const flyer = spawnEntity(state, "aircraft", owner, tileCenter(21, 18));
      const boat = spawnEntity(state, "gunboat", owner, tileCenter(22, 16));
      expect(
        submitCommand(state, {
          type: "iron-curtain",
          playerId: owner,
          tick: state.tick,
          headquartersId: headquarters(state, owner)!.id,
          tileX: 20,
          tileY: 18,
        }).ok,
      ).toBe(true);
      step(state);
      expect(protectedUnit.ironCurtain).toBe(true);

      // Ordinary weapon hits still bounce while the curtain is up.
      const beforeWeapon = protectedUnit.health;
      applyDamage(protectedUnit, 40);
      expect(protectedUnit.health).toBe(beforeWeapon);
      expect(protectedUnit.ironCurtain).toBe(true);

      expect(canStand(state, "ground", 20, 18)).toBe(true);
      damagePontoon(state, state.pontoons![0]!, PONTOON_HEALTH);
      expect(state.pontoons).toHaveLength(0);
      expect(canStand(state, "ground", 20, 18)).toBe(false);
      expect(protectedUnit.health).toBeLessThanOrEqual(0);
      expect(exposed.health).toBeLessThanOrEqual(0);
      expect(flyer.health).toBeGreaterThan(0);
      expect(boat.health).toBeGreaterThan(0);

      // After the curtain duration, nothing remains stranded on open water.
      for (let i = 0; i < IRON_CURTAIN_TICKS + 5; i++) step(state);
      expect(protectedUnit.health).toBeLessThanOrEqual(0);
      expect(canStand(state, "ground", 20, 18)).toBe(false);
    }
  });

  it("damages and destroys pontoons caught in an airstrike", () => {
    const state = setupRiverWithPontoon();
    const hq1 = state.entities.find((e) => e.owner === 1)!;
    state.players[1].credits = 2000;
    expect(
      submitCommand(state, {
        type: "airstrike",
        playerId: 1,
        tick: state.tick,
        headquartersId: hq1.id,
        tileX: 18,
        tileY: 18,
      }).ok,
    ).toBe(true);
    for (
      let t = 0;
      t < 350 && state.pontoons![0]!.health === PONTOON_HEALTH;
      t++
    )
      step(state);
    expect(state.pontoons![0]!.health).toBeLessThan(PONTOON_HEALTH);
    // Wait for airstrike cooldown/flight to finish, then launch second airstrike
    for (let t = 0; t < 350 && state.airstrikes.length > 0; t++) step(state);
    state.pontoons![0]!.health = 80;
    expect(
      submitCommand(state, {
        type: "airstrike",
        playerId: 1,
        tick: state.tick,
        headquartersId: hq1.id,
        tileX: 18,
        tileY: 18,
      }).ok,
    ).toBe(true);
    for (let t = 0; t < 350 && state.pontoons!.length > 0; t++) step(state);
    expect(state.pontoons).toHaveLength(0);
  });
});
