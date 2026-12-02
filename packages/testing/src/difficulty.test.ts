import { describe, expect, it } from "vitest";
import {
  BUILD_RADIUS_TILES,
  DEFAULT_BATTLEFIELD,
  DEFINITIONS,
  UPGRADES,
  tileCenter,
} from "@bac/content";
import {
  canObserve,
  createGame,
  distance,
  headquarters,
  isExplored,
  restore,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
} from "@bac/simulation";
import type { Difficulty, GameCommand, GameState, PlayerId } from "@bac/shared";
import {
  assessEnemyTurtle,
  chooseNextUnit,
  chooseRaidTarget,
  chooseTurretSite,
  DIFFICULTY_PROFILES,
  planArtilleryOrders,
  planBuildingRepairs,
  planTurretBuild,
  SkirmishOpponent,
} from "@bac/computer-ai";

function createWithDifficulty(seed: number, difficulty: Difficulty): GameState {
  return createGame(seed, DEFAULT_BATTLEFIELD, "skirmish", difficulty);
}

describe("opponent difficulty and snapshot persistence", () => {
  it("defaults new games to normal and rejects invalid difficulties", () => {
    expect(createGame().difficulty).toBe("normal");
    expect(createWithDifficulty(2026, "hard").difficulty).toBe("hard");
    for (const bad of ["easy", "medium", "", null, 123, {}]) {
      expect(() => createWithDifficulty(2026, bad as Difficulty)).toThrow();
    }
  });

  it("does not double-reserve turret cost on the build tick and does not stall when no legal site exists", () => {
    const state = createWithDifficulty(2026, "hard");
    const redHome = tileOf(headquarters(state, 1)!);
    // Satisfy Hard's turret prerequisites (3 harvesters, 9 fighters with Tanks
    // and Medics already balanced so next production is a Sentinel).
    spawnEntity(
      state,
      "harvester",
      1,
      tileCenter(redHome.tileX - 2, redHome.tileY - 2),
    );
    spawnEntity(
      state,
      "harvester",
      1,
      tileCenter(redHome.tileX - 2, redHome.tileY + 3),
    );
    for (let i = 0; i < 3; i++)
      spawnEntity(
        state,
        "tank",
        1,
        tileCenter(redHome.tileX - 4, redHome.tileY - 1 + i),
      );
    spawnEntity(
      state,
      "medic",
      1,
      tileCenter(redHome.tileX - 4, redHome.tileY + 2),
    );
    for (let i = 0; i < 2; i++)
      spawnEntity(
        state,
        "soldier",
        1,
        tileCenter(redHome.tileX - 4, redHome.tileY + 3 + i),
      );
    // Mark research already complete so surplus goes directly to unit + turret.
    state.players[1].upgrades["sentinel-weapons"] = 0;

    // Credits for 1 turret + 2 Sentinels (HQ starts empty, leaving a Sentinel
    // buffer after queuing): Hard orders BOTH unit production and turret build.
    state.players[1].credits =
      DEFINITIONS.turret.cost + 2 * DEFINITIONS.soldier.cost;
    const opponent = new SkirmishOpponent();
    const commands = opponent.commands(state, 1);
    expect(commands.some((c) => c.type === "build")).toBe(true);
    expect(commands.some((c) => c.type === "produce")).toBe(true);
    for (const command of commands) {
      expect(submitCommand(state, command).ok).toBe(true);
    }

    // Now block every tile in the build radius around Red HQ so siteCheck fails everywhere.
    const blocked = createWithDifficulty(2026, "hard");
    const blockedHq = headquarters(blocked, 1)!;
    const blockedEnemy = headquarters(blocked, 0)!;
    const home = tileOf(blockedHq);
    for (
      let y = home.tileY - BUILD_RADIUS_TILES;
      y <= home.tileY + BUILD_RADIUS_TILES;
      y++
    ) {
      for (
        let x = home.tileX - BUILD_RADIUS_TILES;
        x <= home.tileX + BUILD_RADIUS_TILES;
        x++
      ) {
        if (siteCheck(blocked, 1, "turret", x, y).ok) {
          blocked.map.terrain[y * blocked.map.width + x] = 1;
        }
      }
    }
    spawnEntity(
      blocked,
      "harvester",
      1,
      tileCenter(home.tileX - 2, home.tileY - 2),
    );
    spawnEntity(
      blocked,
      "harvester",
      1,
      tileCenter(home.tileX - 2, home.tileY + 3),
    );
    for (let i = 0; i < 3; i++)
      spawnEntity(
        blocked,
        "tank",
        1,
        tileCenter(home.tileX - 4, home.tileY - 1 + i),
      );
    spawnEntity(
      blocked,
      "medic",
      1,
      tileCenter(home.tileX - 4, home.tileY + 2),
    );
    for (let i = 0; i < 2; i++)
      spawnEntity(
        blocked,
        "soldier",
        1,
        tileCenter(home.tileX - 4, home.tileY + 3 + i),
      );
    blocked.players[1].upgrades["sentinel-weapons"] = 0;
    blocked.players[1].credits =
      DEFINITIONS.soldier.cost + UPGRADES["sentinel-weapons"].cost;

    expect(
      chooseTurretSite(blocked, 1, blockedHq, blockedEnemy, []),
    ).toBeUndefined();
    const harvesters = blocked.entities.filter(
      (e) => e.owner === 1 && e.kind === "harvester",
    );
    const fighters = blocked.entities.filter(
      (e) => e.owner === 1 && DEFINITIONS[e.kind].behavior === "combat",
    );
    const plan = planTurretBuild(
      blocked,
      1,
      blockedHq,
      blockedEnemy,
      harvesters,
      fighters,
      [],
      DIFFICULTY_PROFILES.hard,
      blocked.players[1].credits,
    );
    expect(plan.command).toBeUndefined();
    expect(plan.creditsLeft).toBe(blocked.players[1].credits);
    const blockedCmds = opponent.commands(blocked, 1);
    expect(blockedCmds.some((c) => c.type === "build")).toBe(false);
    expect(blockedCmds.some((c) => c.type === "produce")).toBe(true);
  });

  it("prefers an unguarded enemy harvester and pivots to headquarters once only one harvester remains", () => {
    const state = createWithDifficulty(2026, "hard");
    state.explored[1].fill(1);
    const redHq = headquarters(state, 1)!;
    const blueHq = headquarters(state, 0)!;
    const guarded = state.entities.find(
      (e) => e.owner === 0 && e.kind === "harvester",
    )!;
    const deposit = state.map.deposits.find((d) => d.id === 5)!;
    const exposed = spawnEntity(state, "harvester", 0, {
      x: deposit.x,
      y: deposit.y + 1000,
    });
    expect(chooseRaidTarget(state, 1, redHq, blueHq, blueHq)).toMatchObject({
      raidingHarvesters: true,
      target: { id: exposed.id },
    });
    // Directly stage the decision boundary, rather than replaying a whole raid.
    state.entities = state.entities.filter((e) => e.id !== guarded.id);
    expect(chooseRaidTarget(state, 1, redHq, blueHq, blueHq)).toMatchObject({
      raidingHarvesters: false,
      target: { id: blueHq.id },
    });
  });

  it("hard repairs damaged defensive towers using legal commands and costs", () => {
    const repairState = createWithDifficulty(2026, "hard");
    const redHome = tileOf(headquarters(repairState, 1)!);
    const damagedTurret = spawnEntity(
      repairState,
      "turret",
      1,
      tileCenter(redHome.tileX - 3, redHome.tileY + 2),
    );
    damagedTurret.construction = 0;
    damagedTurret.health = Math.floor(damagedTurret.maxHealth * 0.5);
    repairState.players[1].credits = 500;
    const repairPlan = planBuildingRepairs(
      repairState,
      1,
      [damagedTurret],
      repairState.players[1].credits,
    );
    expect(repairPlan.commands).toHaveLength(1);
    expect(repairPlan.commands[0]!.type).toBe("repair");
    expect(submitCommand(repairState, repairPlan.commands[0]!).ok).toBe(true);
  });

  it("hard detects enemy turtling behind towers, holds small waves, scales economy, and shells towers with Artillery", () => {
    const state = createWithDifficulty(2026, "hard");
    // Mark the map explored for Red so Red legitimately observes Blue's Turret.
    state.explored[1] = state.explored[1].map(() => 1);
    const redHq = headquarters(state, 1)!;
    const blueHq = headquarters(state, 0)!;
    const redHome = tileOf(redHq);
    const blueHome = tileOf(blueHq);
    const blueTurret = spawnEntity(
      state,
      "turret",
      0,
      tileCenter(blueHome.tileX + 4, blueHome.tileY - 1),
    );
    blueTurret.construction = 0;

    const turtle = assessEnemyTurtle(state, 1, blueHq);
    expect(turtle.enemyTurtling).toBe(true);
    expect(turtle.enemyTowers).toBe(1);

    // With 3 harvesters and 6 fighters against a turtler, Hard expands to a 4th Harvester.
    spawnEntity(
      state,
      "harvester",
      1,
      tileCenter(redHome.tileX - 2, redHome.tileY - 2),
    );
    spawnEntity(
      state,
      "harvester",
      1,
      tileCenter(redHome.tileX - 2, redHome.tileY + 3),
    );
    for (let i = 0; i < 3; i++)
      spawnEntity(
        state,
        "soldier",
        1,
        tileCenter(redHome.tileX - 4, redHome.tileY - 1 + i),
      );
    const harvesters = state.entities.filter(
      (e) => e.owner === 1 && e.kind === "harvester",
    );
    const fighters = state.entities.filter(
      (e) => e.owner === 1 && DEFINITIONS[e.kind].behavior === "combat",
    );
    expect(
      chooseNextUnit(
        redHq,
        harvesters,
        fighters,
        [],
        DIFFICULTY_PROFILES.hard,
        turtle,
      ),
    ).toBe("harvester");

    // Hard does not feed a small 6-unit wave into a turtling enemy at tick 1800.
    state.tick = 1800;
    const opponent = new SkirmishOpponent();
    const tick1800Cmds = opponent.commands(state, 1);
    expect(
      tick1800Cmds.some(
        (c) => c.type === "attack-move" && c.entityIds.length > 1,
      ),
    ).toBe(false);

    // Friendly Artillery targets Blue's defensive Turret at standoff range.
    const artillery = spawnEntity(
      state,
      "artillery",
      1,
      tileCenter(redHome.tileX - 3, redHome.tileY + 2),
    );
    const orders = planArtilleryOrders(
      state,
      { playerId: 1, tick: state.tick },
      redHq,
      [artillery],
    );
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      type: "attack",
      entityIds: [artillery.id],
      targetId: blueTurret.id,
    });
    expect(submitCommand(state, orders[0]!).ok).toBe(true);
  });

  it("hard artillery ignores observed aircraft and selects legal ground targets for both owners", () => {
    const owners: readonly PlayerId[] = [0, 1];
    for (const owner of owners) {
      const enemyOwner: PlayerId = owner === 0 ? 1 : 0;
      const forward = owner === 0 ? 1 : -1;
      const opponent = new SkirmishOpponent();

      // 1) Aircraft-only observed scene: idle and moving Artillery beside home
      // HQ with an observed enemy Aircraft two tiles away and no observed ground
      // enemies emits no Artillery attack and preserves existing orders.
      const airOnly = createWithDifficulty(2026, "hard");
      const ownHq = headquarters(airOnly, owner)!;
      const enemyHq = headquarters(airOnly, enemyOwner)!;
      const ownHome = tileOf(ownHq);
      const gun = spawnEntity(
        airOnly,
        "artillery",
        owner,
        tileCenter(ownHome.tileX + forward * 2, ownHome.tileY),
      );
      const aircraft = spawnEntity(
        airOnly,
        "aircraft",
        enemyOwner,
        tileCenter(ownHome.tileX + forward * 4, ownHome.tileY),
      );
      expect(canObserve(airOnly, owner, aircraft)).toBe(true);
      expect(canObserve(airOnly, owner, enemyHq)).toBe(false);
      expect(
        distance(gun, aircraft) <=
          DEFINITIONS.artillery.weapon!.range + DEFINITIONS.aircraft.radius,
      ).toBe(true);

      const idleCmds = opponent.commands(airOnly, owner);
      expect(
        idleCmds.some(
          (c) => c.type === "attack" && c.entityIds.includes(gun.id),
        ),
      ).toBe(false);
      for (const command of idleCmds) {
        expect(submitCommand(airOnly, command).ok).toBe(true);
      }
      step(airOnly);
      expect(gun.order.type).toBe("idle");

      // An existing order on Artillery is preserved when only Aircraft are observed.
      const moveDest = tileCenter(ownHome.tileX + forward * 3, ownHome.tileY);
      expect(
        submitCommand(airOnly, {
          type: "move",
          playerId: owner,
          tick: airOnly.tick,
          entityIds: [gun.id],
          destination: moveDest,
        }).ok,
      ).toBe(true);
      step(airOnly);
      expect(gun.order).toMatchObject({
        type: "move",
        destination: moveDest,
      });

      const movingCmds = opponent.commands(airOnly, owner);
      expect(
        movingCmds.some(
          (c) => c.type === "attack" && c.entityIds.includes(gun.id),
        ),
      ).toBe(false);
      for (const command of movingCmds) {
        expect(submitCommand(airOnly, command).ok).toBe(true);
      }
      step(airOnly);
      expect(gun.order).toMatchObject({
        type: "move",
        destination: moveDest,
      });

      // 2) Mixed scene: a nearby in-range enemy Aircraft must not displace a
      // distant legal ground target outside Artillery's immediate range.
      const mixed = createWithDifficulty(2026, "hard");
      const mixedHq = headquarters(mixed, owner)!;
      const mixedEnemyHq = headquarters(mixed, enemyOwner)!;
      const mixedHome = tileOf(mixedHq);
      const mixedEnemyHome = tileOf(mixedEnemyHq);
      const mixedGun = spawnEntity(
        mixed,
        "artillery",
        owner,
        tileCenter(mixedHome.tileX + forward * 2, mixedHome.tileY),
      );
      const nearAircraft = spawnEntity(
        mixed,
        "aircraft",
        enemyOwner,
        tileCenter(mixedHome.tileX + forward * 4, mixedHome.tileY),
      );
      const distantTurret = spawnEntity(
        mixed,
        "turret",
        enemyOwner,
        tileCenter(mixedEnemyHome.tileX - forward * 4, mixedEnemyHome.tileY),
      );
      distantTurret.construction = 0;
      const turretTile = tileOf(distantTurret);
      mixed.explored[owner][
        turretTile.tileY * mixed.map.width + turretTile.tileX
      ] = 1;

      expect(canObserve(mixed, owner, nearAircraft)).toBe(true);
      expect(canObserve(mixed, owner, distantTurret)).toBe(true);
      expect(
        distance(mixedGun, nearAircraft) <=
          DEFINITIONS.artillery.weapon!.range + DEFINITIONS.aircraft.radius,
      ).toBe(true);
      expect(
        distance(mixedGun, distantTurret) >
          DEFINITIONS.artillery.weapon!.range + DEFINITIONS.turret.radius,
      ).toBe(true);

      const mixedCmds = opponent.commands(mixed, owner);
      const artilleryAttacks = mixedCmds.filter(
        (c): c is Extract<GameCommand, { type: "attack" }> =>
          c.type === "attack" && c.entityIds.includes(mixedGun.id),
      );
      expect(artilleryAttacks).toHaveLength(1);
      expect(artilleryAttacks[0]!.targetId).toBe(distantTurret.id);
      for (const command of mixedCmds) {
        expect(submitCommand(mixed, command).ok).toBe(true);
      }
      step(mixed);
      expect(mixedGun.order).toMatchObject({
        type: "attack",
        targetId: distantTurret.id,
      });
    }
  });

  it("hard never acquires hidden information under fog of war", () => {
    const state = createWithDifficulty(2026, "hard");
    const hidden = restore(serialize(state));
    const blueHome = tileOf(headquarters(hidden, 0)!);
    const blueExpansion = hidden.map.deposits.find((d) => d.id === 5)!;
    // Add hidden enemy Turrets, Harvesters, and Tanks in Blue's unexplored base.
    const hiddenTurret = spawnEntity(
      hidden,
      "turret",
      0,
      tileCenter(blueHome.tileX + 4, blueHome.tileY - 1),
    );
    hiddenTurret.construction = 0;
    const hiddenHarvester = spawnEntity(hidden, "harvester", 0, {
      x: blueExpansion.x,
      y: blueExpansion.y + 1000,
    });
    const hiddenTank = spawnEntity(
      hidden,
      "tank",
      0,
      tileCenter(blueHome.tileX + 3, blueHome.tileY - 1),
    );
    expect(canObserve(hidden, 1, hiddenTurret)).toBe(false);
    expect(canObserve(hidden, 1, hiddenHarvester)).toBe(false);
    expect(canObserve(hidden, 1, hiddenTank)).toBe(false);
    const far = hidden.map.deposits.find((d) => d.id === 4)!;
    const farTile = tileOf(far);
    expect(isExplored(hidden, 1, farTile.tileX, farTile.tileY)).toBe(false);
    far.amount = 0;

    const ai = new SkirmishOpponent();
    for (let i = 0; i < 400; i += 10) {
      state.tick = hidden.tick = 400 + i;
      expect(ai.commands(hidden, 1)).toEqual(ai.commands(state, 1));
    }
  });

  it("defaults legacy snapshots without difficulty to normal and rejects invalid present difficulty values", () => {
    const normal = createWithDifficulty(77, "normal");
    const raw = JSON.parse(serialize(normal)) as Record<string, unknown>;
    delete raw.difficulty;
    expect(restore(JSON.stringify(raw))).toEqual(normal);
    const hard = createWithDifficulty(77, "hard");
    expect(restore(serialize(hard))).toEqual(hard);
    for (const bad of ["easy", "medium", "", null, 42, true, {}]) {
      const corrupt = JSON.parse(serialize(normal)) as Record<string, unknown>;
      corrupt.difficulty = bad;
      expect(() => restore(JSON.stringify(corrupt))).toThrow(
        "Invalid opponent difficulty in snapshot",
      );
    }
  });
});
