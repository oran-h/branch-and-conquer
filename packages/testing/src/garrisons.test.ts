import { describe, expect, it } from "vitest";
import {
  AIRSTRIKE_DAMAGE,
  airstrikeDrops,
  DEFINITIONS,
  GARRISON,
  tileCenter,
} from "@bac/content";
import { TILE, type PlayerId } from "@bac/shared";
import {
  createGame,
  createLaboratory,
  spawnEntity,
  step,
  submitCommand,
  observe,
  serialize,
  restore,
  hashState,
  countGarrisonOccupants,
  walkable,
} from "@bac/simulation";
import {
  damageGarrison,
  garrisonShotDamage,
} from "../../simulation/src/garrisons/damage";
import { explode } from "../../simulation/src/systems/splash";
import { resolveAirstrikes } from "../../simulation/src/systems/airstrikes";
import { fireShot } from "../../simulation/src/systems/combat";

function fixture(owner: PlayerId = 0, count = 3) {
  const state = createGame(632);
  state.entities = state.entities.filter(
    (unit) => unit.kind === "headquarters",
  );
  state.map.terrain.fill(0);
  // The terrain no longer has bridge tiles, so it has no bridge spans
  // either (#594); otherwise a snapshot of it is refused on restore.
  state.bridges = [];
  state.map.elevation!.fill(0);
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  const building = state.garrisons![0]!;
  const units = Array.from({ length: count }, (_, index) =>
    spawnEntity(state, "soldier", owner, tileCenter(29 + index, 5)),
  );
  const enter = () =>
    submitCommand(state, {
      type: "enter-garrison",
      playerId: owner,
      tick: state.tick,
      entityIds: units.map((unit) => unit.id),
      garrisonId: building.id,
    });
  return { state, building, units, enter };
}

describe("strongpoint membership (#632)", () => {
  it.each([0, 1] as const)(
    "keeps identities, health, cooldown and population for owner %i",
    (owner) => {
      const { state, building, units, enter } = fixture(owner);
      units[0]!.health = 30;
      units[0]!.weapon!.nextAttack = 8;
      expect(enter()).toEqual({ ok: true });
      step(state);
      expect(building.occupants.map((unit) => unit.id)).toEqual(
        units.map((unit) => unit.id),
      );
      expect(building.occupants[0]).toBe(units[0]);
      expect(units[0]!.health).toBe(30);
      expect(units[0]!.weapon!.nextAttack).toBe(8);
      expect(countGarrisonOccupants(state, owner)).toBe(3);
      expect(state.entities.some((unit) => units.includes(unit))).toBe(false);
      expect(walkable(state, 30, 7)).toBe(false);
      state.territory!.owner.fill(1 - owner);
      step(state);
      expect(building.owner).toBe(owner);
      expect(
        submitCommand(state, {
          type: "exit-garrison",
          playerId: owner,
          tick: state.tick,
          garrisonId: building.id,
        }),
      ).toEqual({ ok: true });
      step(state);
      expect(building.owner).toBeNull();
      expect(building.occupants).toHaveLength(0);
      expect(
        state.entities.filter((unit) => units.includes(unit)),
      ).toHaveLength(3);
      expect(new Set(units.map((unit) => `${unit.x},${unit.y}`)).size).toBe(3);
    },
  );

  it("rechecks arrival ownership and seats when both sides race for an empty shell", () => {
    const { state, building, units, enter } = fixture();
    const enemy = spawnEntity(state, "soldier", 1, tileCenter(32, 7));
    expect(enter().ok).toBe(true);
    expect(
      submitCommand(state, {
        type: "enter-garrison",
        playerId: 1,
        tick: 0,
        entityIds: [enemy.id],
        garrisonId: building.id,
      }).ok,
    ).toBe(true);
    step(state);
    expect(building.owner).toBe(0);
    expect(building.occupants).toHaveLength(3);
    expect(state.entities).toContain(enemy);
    expect(enemy.order.type).toBe("idle");
    expect(building.occupants).toEqual(units);
  });

  it("rejects duplicate, mixed-owner, ineligible and excessive entry batches", () => {
    const { state, building, units } = fixture();
    const enemy = spawnEntity(state, "soldier", 1, tileCenter(32, 7));
    const tank = spawnEntity(state, "tank", 0, tileCenter(32, 9));
    const fourth = spawnEntity(state, "soldier", 0, tileCenter(28, 7));
    for (const ids of [
      [units[0]!.id, units[0]!.id],
      [units[0]!.id, enemy.id],
      [tank.id],
      [...units.map((unit) => unit.id), fourth.id],
    ])
      expect(
        submitCommand(state, {
          type: "enter-garrison",
          playerId: 0,
          tick: 0,
          entityIds: ids,
          garrisonId: building.id,
        }).ok,
      ).toBe(false);
    expect(state.commands).toHaveLength(0);
  });

  it("leaves blocked occupants inside and releases only legal adjacent slots", () => {
    const { state, building, enter } = fixture();
    enter();
    step(state);
    for (let y = 5; y <= 9; y++)
      for (let x = 28; x <= 32; x++)
        if (x === 28 || x === 32 || y === 5 || y === 9)
          state.map.terrain[y * state.map.width + x] = 1;
    const exit = () =>
      submitCommand(state, {
        type: "exit-garrison",
        playerId: 0,
        tick: state.tick,
        garrisonId: building.id,
      });
    exit();
    step(state);
    expect(building.exitBlocked).toBe(true);
    expect(building.occupants).toHaveLength(3);
    state.map.terrain[5 * state.map.width + 30] = 0;
    exit();
    step(state);
    expect(building.occupants).toHaveLength(2);
    expect(
      state.entities.find((unit) => unit.kind === "soldier"),
    ).toMatchObject(tileCenter(30, 5));
  });

  it("counts occupants when admitting and executing production", () => {
    const { state, building, enter } = fixture();
    enter();
    step(state);
    for (let i = 0; i < 57; i++)
      spawnEntity(state, "soldier", 0, tileCenter(10, 10));
    state.players[0].credits = 1000;
    const hq = state.entities.find(
      (unit) => unit.owner === 0 && unit.kind === "headquarters",
    )!;
    expect(
      submitCommand(state, {
        type: "produce",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq.id,
        kind: "soldier",
      }).ok,
    ).toBe(false);
    expect(building.occupants).toHaveLength(3);
    // Admission can succeed before another arrival fills the final population slot.
    const extra = state.entities.find((unit) => unit.kind === "soldier")!;
    state.entities = state.entities.filter((unit) => unit.id !== extra.id);
    expect(
      submitCommand(state, {
        type: "produce",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq.id,
        kind: "soldier",
      }).ok,
    ).toBe(true);
    state.entities.push(extra);
    const credits = state.players[0].credits;
    step(state);
    expect(hq.queue).toHaveLength(0);
    expect(state.players[0].credits).toBe(credits);
  });
});

describe("strongpoint combat and privacy", () => {
  it.each([0, 1] as const)(
    "scattered missiles use their actual impact row and preserve snapshots for owner %i",
    (owner) => {
      const { state, building, units, enter } = fixture();
      enter();
      step(state);
      const hq = state.entities.find(
        (unit) => unit.owner === owner && unit.kind === "headquarters",
      )!;
      state.players[owner].credits = 1000;
      expect(
        submitCommand(state, {
          type: "scattered-airstrike",
          playerId: owner,
          tick: state.tick,
          headquartersId: hq.id,
          targets: [
            { tileX: 30, tileY: 7 },
            { tileX: 30, tileY: 11 },
            { tileX: 31, tileY: 13 },
          ],
        }).ok,
      ).toBe(true);
      step(state);
      const strike = state.airstrikes[0]!;
      expect(strike.tileY).toBe(10); // Flight row misses the shell entirely.
      state.tick =
        strike.startTick +
        airstrikeDrops(strike, state.map.width)[0]!.impactAge -
        1;
      const continued = restore(serialize(state));
      resolveAirstrikes(state);
      resolveAirstrikes(continued);
      expect(building.health).toBe(GARRISON.health - AIRSTRIKE_DAMAGE);
      expect(units.every((unit) => unit.health === unit.maxHealth)).toBe(true);
      expect(hashState(continued)).toBe(hashState(state));
    },
  );

  it("an airstrike missile hits the multi-tile shell once, leaving occupants protected", () => {
    const { state, building, units, enter } = fixture();
    enter();
    step(state);
    const hq = state.entities.find(
      (unit) => unit.owner === 1 && unit.kind === "headquarters",
    )!;
    const strike = {
      owner: 1 as const,
      headquartersId: hq.id,
      tileX: 30,
      tileY: 7,
      startTick: state.tick,
    };
    state.airstrikes.push(strike);
    state.tick =
      strike.startTick +
      airstrikeDrops(strike, state.map.width)[0]!.impactAge -
      1;
    resolveAirstrikes(state);
    expect(building.health).toBe(GARRISON.health - AIRSTRIKE_DAMAGE);
    expect(units.every((unit) => unit.health === unit.maxHealth)).toBe(true);
  });

  it("a helicopter secondary blast includes the shell once and never hidden Sentinels", () => {
    const { state, building, units, enter } = fixture();
    enter();
    step(state);
    const helicopter = spawnEntity(state, "aircraft", 1, tileCenter(28, 7));
    const target = spawnEntity(state, "tank", 0, tileCenter(30, 9));
    const splash = DEFINITIONS.aircraft.splash!;
    expect(splash).toBeDefined();
    const damage = Math.max(
      1,
      Math.floor(
        (garrisonShotDamage(state, helicopter, building) * splash.percent +
          50) /
          100,
      ),
    );
    fireShot(state, helicopter, target);
    expect(building.health).toBe(GARRISON.health - damage);
    expect(units.every((unit) => unit.health === unit.maxHealth)).toBe(true);
  });
  it.each([0, 1] as const)(
    "fires with occupant weapons but takes one shell hit per blast (owner %i)",
    (owner) => {
      const { state, building, units, enter } = fixture(owner);
      enter();
      step(state);
      const enemy = spawnEntity(
        state,
        "grenadier",
        (1 - owner) as PlayerId,
        tileCenter(27, 7),
      );
      const damage = garrisonShotDamage(state, enemy, building);
      explode(state, enemy, building, 2 * TILE);
      expect(building.health).toBe(GARRISON.health - damage);
      expect(
        units.every((unit) => unit.health === DEFINITIONS.soldier.health),
      ).toBe(true);
      const before = enemy.health;
      step(state);
      expect(enemy.health).toBeLessThan(before);
      const seen = observe(state, (1 - owner) as PlayerId);
      expect(seen.garrisons![0]!.occupants).toHaveLength(0);
      expect(
        seen.entities.some((unit) =>
          units.some((inside) => inside.id === unit.id),
        ),
      ).toBe(false);
      expect(
        seen.events.some((event) =>
          units.some((inside) => inside.id === event.entityId),
        ),
      ).toBe(false);
      expect(observe(state, owner).garrisons![0]!.occupants).toHaveLength(3);
    },
  );

  it("kills remaining occupants exactly once when blocked inside a collapsed shell", () => {
    const { state, building, enter } = fixture();
    enter();
    step(state);
    const before = state.players[0].lost;
    damageGarrison(state, building, GARRISON.health);
    damageGarrison(state, building, GARRISON.health);
    step(state);
    expect(state.players[0].lost).toBe(before + 3);
    expect(building.health).toBe(0);
    expect(building.owner).toBeNull();
    expect(building.occupants).toHaveLength(0);
    expect(walkable(state, 30, 7)).toBe(true);
  });

  it("keeps UAV ammunition and Artillery spotting rules on explicit shell attacks", () => {
    const { state, building, enter } = fixture();
    enter();
    step(state);
    const artillery = spawnEntity(state, "artillery", 1, tileCenter(15, 7));
    expect(
      submitCommand(state, {
        type: "attack-garrison",
        playerId: 1,
        tick: state.tick,
        entityIds: [artillery.id],
        garrisonId: building.id,
      }).ok,
    ).toBe(true);
    step(state);
    expect(building.health).toBe(GARRISON.health);
    const uav = spawnEntity(state, "uav", 1, tileCenter(27, 7));
    const ammo = uav.uav!.munitions;
    expect(
      submitCommand(state, {
        type: "attack-garrison",
        playerId: 1,
        tick: state.tick,
        entityIds: [uav.id],
        garrisonId: building.id,
      }).ok,
    ).toBe(true);
    step(state);
    expect(uav.uav!.munitions).toBe(ammo - 1);
    expect(building.health).toBeLessThan(GARRISON.health);
  });
});

describe("strongpoint persistence", () => {
  it("replays an approach and entry command deterministically from a fresh match", () => {
    const first = fixture(),
      second = fixture();
    for (const fixture of [first, second]) {
      for (const unit of fixture.units) unit.y = 2500;
      expect(fixture.enter().ok).toBe(true);
    }
    for (let i = 0; i < 200; i++) {
      step(first.state);
      step(second.state);
    }
    expect(first.building.occupants).toHaveLength(3);
    expect(hashState(first.state)).toBe(hashState(second.state));
  });
  it("continues occupied combat and subsequent exit identically after restore", () => {
    const { state, building, enter } = fixture();
    enter();
    step(state);
    spawnEntity(state, "tank", 1, tileCenter(25, 7));
    const copy = restore(serialize(state));
    for (let i = 0; i < 20; i++) {
      step(state);
      step(copy);
    }
    expect(hashState(copy)).toBe(hashState(state));
    for (const s of [state, copy])
      submitCommand(s, {
        type: "exit-garrison",
        playerId: 0,
        tick: s.tick,
        garrisonId: building.id,
      });
    step(state);
    step(copy);
    expect(hashState(copy)).toBe(hashState(state));
  });

  it("restores a legacy occupant's reload and rejects its queued route", () => {
    const { state, building, enter } = fixture(0, 1);
    expect(enter().ok).toBe(true);
    step(state);
    const occupant = building.occupants[0]!;
    occupant.weapon!.nextAttack = state.tick + 8;
    const snapshot = JSON.parse(serialize(state)) as typeof state;
    const parked = snapshot.garrisons![0]!.occupants[0]!;
    const route = parked.movement!;
    Object.assign(parked, route, parked.weapon);
    delete parked.movement;
    delete parked.weapon;
    const migrated = restore(serialize(snapshot));
    expect(migrated).toEqual(state);

    route.path.push(tileCenter(25, 7));
    expect(() => restore(serialize(snapshot))).toThrow("strongpoint");
    occupant.movement!.path.push(tileCenter(25, 7));
    expect(() => restore(serialize(state))).toThrow("strongpoint");
  });

  it("rejects duplicate identity, mixed ownership, dead occupants and forged shells", () => {
    const { state, enter } = fixture();
    enter();
    step(state);
    const cases = [
      (s: typeof state) => {
        s.garrisons![0]!.occupants[1]!.id = s.garrisons![0]!.occupants[0]!.id;
      },
      (s: typeof state) => {
        s.entities.push(s.garrisons![0]!.occupants[0]!);
      },
      (s: typeof state) => {
        s.garrisons![0]!.occupants[0]!.owner = 1;
      },
      (s: typeof state) => {
        s.garrisons![0]!.occupants[0]!.health = 0;
      },
      (s: typeof state) => {
        s.garrisons![0]!.health = 0;
      },
      (s: typeof state) => {
        s.garrisons![0]!.x++;
      },
    ];
    for (const mutate of cases) {
      const copy = JSON.parse(serialize(state)) as typeof state;
      mutate(copy);
      expect(() => restore(serialize(copy))).toThrow("strongpoint");
    }
  });

  it("keeps the laboratory arena shelter-free and refuses injected structures", () => {
    const state = createLaboratory({ squads: [["soldier"], ["soldier"]] });
    expect(state.garrisons).toEqual([]);
    expect(hashState(restore(serialize(state)))).toBe(hashState(state));
    for (const type of [
      "enter-garrison",
      "attack-garrison",
      "exit-garrison",
    ] as const) {
      expect(
        submitCommand(state, {
          type,
          playerId: 0,
          tick: state.tick,
          garrisonId: 1,
          entityIds: [state.entities[0]!.id],
        }).ok,
      ).toBe(false);
    }
    state.garrisons = createGame().garrisons;
    expect(() => restore(serialize(state))).toThrow("strongpoint");
  });

  it("leaves legacy saves shelter-free and other modes/maps unchanged", () => {
    const legacy = createGame();
    delete legacy.garrisons;
    expect(restore(serialize(legacy)).garrisons).toBeUndefined();
    expect(createGame(1, "copper-spring").garrisons).toEqual([]);
    expect(createGame(1, "verdant-divide", "survival").garrisons).toEqual([]);
  });
});
