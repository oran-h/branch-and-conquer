import { describe, expect, it } from "vitest";
import {
  BUILD_RADIUS_TILES,
  DEFAULT_BATTLEFIELD,
  DEFINITIONS,
  UPGRADES,
  UPGRADE_KINDS,
  tileCenter,
} from "@bac/content";
import {
  canObserve,
  createGame,
  distance,
  hashState,
  headquarters,
  isExplored,
  researchComplete,
  restore,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
} from "@bac/simulation";
import type {
  Difficulty,
  Entity,
  GameCommand,
  GameState,
  PlayerId,
  UpgradeKind,
} from "@bac/shared";
import {
  assessEnemyTurtle,
  chooseNextUnit,
  chooseRaidTarget,
  chooseTurretSite,
  DIFFICULTY_PROFILES,
  type DifficultyProfile,
  MAX_AI_TURRETS,
  planArtilleryOrders,
  planBuildingRepairs,
  planHeadquartersProduction,
  planTurretBuild,
  RAID_SQUAD_SIZE,
  SkirmishOpponent,
  type TurtleAssessment,
} from "@bac/computer-ai";

function runOpponentTicks(
  state: GameState,
  ticks: number,
  opponent = new SkirmishOpponent(),
): GameCommand[] {
  const accepted: GameCommand[] = [];
  for (let i = 0; i < ticks && state.outcome === "playing"; i++) {
    for (const command of opponent.commands(state, 1)) {
      const res = submitCommand(state, command);
      expect(res.ok).toBe(true);
      accepted.push(command);
    }
    step(state);
  }
  return accepted;
}

function createWithDifficulty(seed: number, difficulty: Difficulty): GameState {
  return createGame(seed, DEFAULT_BATTLEFIELD, "skirmish", difficulty);
}

/**
 * Runs the headquarters production decision for one owner with a busy HQ (a
 * full production queue, so no unit is produced and the whole budget reaches
 * the research step) and an established economy/army, and returns the upgrades
 * it chose to research. `queuedResearch` adds pending research commands whose
 * reserved cost availableCredits already subtracts, so this exercises the
 * remaining-credit reservation deterministically.
 */
function hardResearchUpgrades(opts: {
  credits: number;
  owner?: PlayerId;
  profile?: DifficultyProfile;
  queuedResearch?: UpgradeKind[];
}): UpgradeKind[] {
  const {
    credits,
    owner = 1,
    profile = DIFFICULTY_PROFILES.hard,
    queuedResearch = [],
  } = opts;
  const state = createWithDifficulty(2026, "hard");
  const hq = headquarters(state, owner)!;
  while (hq.queue.length < profile.maxQueue)
    hq.queue.push({
      id: 900 + hq.queue.length,
      kind: "soldier",
      total: 100,
      remaining: 100,
      price: DEFINITIONS.soldier.cost,
      started: false,
    });
  const harvesters: Entity[] = [];
  for (let i = 0; i < 3; i++)
    harvesters.push(
      spawnEntity(state, "harvester", owner, tileCenter(5 + i, 10)),
    );
  const fighters: Entity[] = [];
  for (let i = 0; i < 6; i++)
    fighters.push(spawnEntity(state, "soldier", owner, tileCenter(5 + i, 12)));
  state.players[owner].credits = credits;
  for (const upgrade of queuedResearch)
    state.commands.push({
      type: "research",
      playerId: owner,
      tick: state.tick,
      headquartersId: hq.id,
      upgrade,
    });
  return planHeadquartersProduction(
    state,
    owner,
    hq,
    harvesters,
    fighters,
    [],
    credits,
    profile,
  )
    .commands.filter((c) => c.type === "research")
    .map((c) => c.upgrade);
}

describe("opponent difficulty and snapshot persistence", () => {
  it("defaults new games to normal and rejects invalid difficulties", () => {
    expect(createGame().difficulty).toBe("normal");
    expect(createWithDifficulty(2026, "hard").difficulty).toBe("hard");
    for (const bad of ["easy", "medium", "", null, 123, {}]) {
      expect(() => createWithDifficulty(2026, bad as Difficulty)).toThrow();
    }
  });

  it("keeps normal difficulty unchanged with zero turrets, no research, and no early raids", () => {
    const state = createWithDifficulty(2026, "normal");
    const opponent = new SkirmishOpponent();
    spawnEntity(state, "harvester", 0, tileCenter(7, 10));
    for (let i = 0; i < 1780; i++) {
      for (const command of opponent.commands(state, 1)) {
        expect(command.type).not.toBe("build");
        expect(command.type).not.toBe("attack");
        expect(command.type).not.toBe("research");
        expect(command.type).not.toBe("airstrike");
        expect(command.type).not.toBe("repair");
        expect(submitCommand(state, command).ok).toBe(true);
      }
      step(state);
    }
    expect(
      state.entities.filter((e) => e.owner === 1 && e.kind === "turret"),
    ).toHaveLength(0);
    expect(
      state.entities.filter((e) => e.owner === 1 && e.kind === "harvester")
        .length,
    ).toBeLessThanOrEqual(2);
  });

  it("hard difficulty builds a 3-harvester combined-arms army, researches upgrades, places legal turrets, and pressures earlier than normal", () => {
    const normal = createWithDifficulty(2026, "normal");
    const hard = createWithDifficulty(2026, "hard");
    const normalCmds = runOpponentTicks(normal, 2400);
    const hardCmds = runOpponentTicks(hard, 2400);

    const redTurrets = hard.entities.filter(
      (e) => e.owner === 1 && e.kind === "turret",
    );
    expect(redTurrets.length).toBeGreaterThanOrEqual(1);
    expect(redTurrets.length).toBeLessThanOrEqual(MAX_AI_TURRETS);
    expect(
      hard.entities.filter((e) => e.owner === 1 && e.kind === "harvester")
        .length,
    ).toBe(3);
    expect(
      hardCmds.some((c) => c.type === "produce" && c.kind === "medic"),
    ).toBe(true);
    expect(
      hardCmds.some((c) => c.type === "produce" && c.kind === "tank"),
    ).toBe(true);
    expect(
      hardCmds.some(
        (c) => c.type === "research" && c.upgrade === "sentinel-weapons",
      ),
    ).toBe(true);

    const blueBase = headquarters(normal, 0)!;
    const isBasePush = (c: GameCommand) =>
      c.type === "attack-move" &&
      c.entityIds.length > 3 &&
      Math.hypot(c.destination.x - blueBase.x, c.destination.y - blueBase.y) <
        6000;
    const firstNormalPush = normalCmds.find(isBasePush)?.tick;
    const firstHardPush = hardCmds.find(isBasePush)?.tick;
    expect(firstHardPush).toBeDefined();
    expect(firstNormalPush).toBeDefined();
    expect(firstHardPush!).toBeLessThan(firstNormalPush!);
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
    // Mark all research already complete so surplus goes directly to unit + turret.
    for (const upgrade of UPGRADE_KINDS) state.players[1].upgrades[upgrade] = 0;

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
    // Explore the battlefield for Red so Red observes Blue's Harvesters legally under fog of war.
    state.explored[1] = state.explored[1].map(() => 1);
    const redHq = headquarters(state, 1)!;
    const blueHq = headquarters(state, 0)!;
    // Place an extra blue harvester in the open (far from blue's starting Sentinels).
    const guardedHarvester = state.entities.find(
      (e) => e.owner === 0 && e.kind === "harvester",
    )!;
    const blueExpansion = state.map.deposits.find((d) => d.id === 5)!;
    const exposedHarvester = spawnEntity(state, "harvester", 0, {
      x: blueExpansion.x,
      y: blueExpansion.y + 1000,
    });
    // Blue's 3 starting Sentinels are near guardedHarvester, leaving exposedHarvester unguarded.
    const choice = chooseRaidTarget(state, 1, redHq, blueHq, blueHq);
    expect(choice.raidingHarvesters).toBe(true);
    expect(choice.target?.id).toBe(exposedHarvester.id);

    // Run until Hard launches a 6-fighter raid targeting the exposed harvester.
    const opponent = new SkirmishOpponent();
    let sawExposedRaid = false;
    let soldExtra = false;
    let sawBasePivot = false;

    for (let i = 0; i < 2400 && state.outcome === "playing"; i++) {
      // Once the raid on the exposed harvester starts, legally sell the guarded
      // harvester beside Blue's HQ so Blue drops to 1 harvester and raiders pivot to HQ.
      if (sawExposedRaid && !soldExtra) {
        const res = submitCommand(state, {
          type: "sell",
          playerId: 0,
          tick: state.tick,
          entityIds: [guardedHarvester.id],
        });
        expect(res.ok).toBe(true);
        soldExtra = true;
      }

      for (const command of opponent.commands(state, 1)) {
        expect(submitCommand(state, command).ok).toBe(true);
        if (
          command.type === "attack" &&
          command.targetId === exposedHarvester.id &&
          command.entityIds.length === RAID_SQUAD_SIZE
        ) {
          sawExposedRaid = true;
        }
        if (
          soldExtra &&
          ((command.type === "attack" && command.targetId === blueHq.id) ||
            (command.type === "attack-move" &&
              command.destination.x === blueHq.x &&
              command.destination.y === blueHq.y))
        ) {
          sawBasePivot = true;
        }
      }
      step(state);
    }

    expect(sawExposedRaid).toBe(true);
    expect(soldExtra).toBe(true);
    expect(sawBasePivot).toBe(true);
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
          DEFINITIONS.artillery.range + DEFINITIONS.aircraft.radius,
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
          DEFINITIONS.artillery.range + DEFINITIONS.aircraft.radius,
      ).toBe(true);
      expect(
        distance(mixedGun, distantTurret) >
          DEFINITIONS.artillery.range + DEFINITIONS.turret.radius,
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

  it("hard decisively defeats normal head-to-head using the same legal commands and costs", () => {
    const state = createWithDifficulty(2026, "normal");
    const opponent = new SkirmishOpponent();
    for (let i = 0; i < 8000 && state.outcome === "playing"; i++) {
      state.difficulty = "normal";
      for (const command of opponent.commands(state, 0))
        expect(submitCommand(state, command).ok).toBe(true);
      state.difficulty = "hard";
      for (const command of opponent.commands(state, 1))
        expect(submitCommand(state, command).ok).toBe(true);
      step(state);
    }
    expect(state.outcome).toBe("red");
  });

  it("persists hard difficulty through snapshot restore with identical command streams and state hashes", () => {
    const original = createWithDifficulty(77, "hard");
    const opponentBefore = new SkirmishOpponent();
    runOpponentTicks(original, 900, opponentBefore);

    const snapshot = serialize(original);
    const restored = restore(snapshot);
    expect(restored.difficulty).toBe("hard");

    // Continue both with brand-new stateless opponent instances.
    const originalAfter = runOpponentTicks(
      original,
      1500,
      new SkirmishOpponent(),
    );
    const restoredAfter = runOpponentTicks(
      restored,
      1500,
      new SkirmishOpponent(),
    );

    expect(restoredAfter).toEqual(originalAfter);
    expect(hashState(restored)).toBe(hashState(original));
    expect(
      restored.entities.filter((e) => e.owner === 1 && e.kind === "turret")
        .length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      restored.entities.filter((e) => e.owner === 1 && e.kind === "harvester")
        .length,
    ).toBe(3);
  });

  it("defaults legacy snapshots without difficulty to normal and rejects invalid present difficulty values", () => {
    const normal = createWithDifficulty(77, "normal");
    runOpponentTicks(normal, 600, new SkirmishOpponent());

    const raw = JSON.parse(serialize(normal)) as Record<string, unknown>;
    delete raw.difficulty;
    const restored = restore(JSON.stringify(raw));
    expect(restored.difficulty).toBe("normal");

    const originalAfter = runOpponentTicks(
      normal,
      1200,
      new SkirmishOpponent(),
    );
    const restoredAfter = runOpponentTicks(
      restored,
      1200,
      new SkirmishOpponent(),
    );
    expect(restoredAfter).toEqual(originalAfter);
    // Deep equality verifies identical state regardless of legacy JSON key insertion order.
    expect(restored).toEqual(normal);
    expect(
      restored.entities.filter((e) => e.owner === 1 && e.kind === "turret"),
    ).toHaveLength(0);

    for (const bad of ["easy", "medium", "", null, 42, true, {}]) {
      const corrupt = JSON.parse(serialize(normal)) as Record<string, unknown>;
      corrupt.difficulty = bad;
      expect(() => restore(JSON.stringify(corrupt))).toThrow(
        "Invalid opponent difficulty in snapshot",
      );
    }
  });

  it("hard researches every available upgrade, not only Sentinel Weapons, from surplus", () => {
    const hard = createWithDifficulty(2026, "hard");
    const cmds = runOpponentTicks(hard, 3000);
    const researched = cmds.filter((c) => c.type === "research");

    // It now researches both existing upgrades, not only Sentinel Weapons.
    expect(researched.some((c) => c.upgrade === "sentinel-weapons")).toBe(true);
    expect(researched.some((c) => c.upgrade === "production-efficiency")).toBe(
      true,
    );
    expect(researchComplete(hard, 1, "sentinel-weapons")).toBe(true);
    expect(researchComplete(hard, 1, "production-efficiency")).toBe(true);

    // Surplus-only: production is never starved, so the opponent still fields
    // its full economy and a combat army alongside the research spend.
    const red = hard.entities.filter((e) => e.owner === 1 && e.health > 0);
    expect(
      red.filter((e) => e.kind === "harvester").length,
    ).toBeGreaterThanOrEqual(3);
    expect(
      red.filter((e) => DEFINITIONS[e.kind].behavior === "combat").length,
    ).toBeGreaterThanOrEqual(6);
  });

  describe("hard research decision controls", () => {
    const SENTINEL = UPGRADES["sentinel-weapons"].cost;
    const EFFICIENCY = UPGRADES["production-efficiency"].cost;

    it("skips research just below the surplus threshold and buys exactly at it, for both owners", () => {
      for (const owner of [0, 1] as const) {
        expect(hardResearchUpgrades({ credits: SENTINEL - 1, owner })).toEqual(
          [],
        );
        expect(hardResearchUpgrades({ credits: SENTINEL, owner })).toEqual([
          "sentinel-weapons",
        ]);
      }
    });

    it("reserves a queued research so it never double-spends and advances to the next upgrade", () => {
      // Sentinel Weapons already underway: with only its cost free, the reserved
      // credits leave nothing for another upgrade.
      expect(
        hardResearchUpgrades({
          credits: SENTINEL,
          queuedResearch: ["sentinel-weapons"],
        }),
      ).toEqual([]);
      // One credit short of the combined reservation still buys nothing.
      expect(
        hardResearchUpgrades({
          credits: SENTINEL + EFFICIENCY - 1,
          queuedResearch: ["sentinel-weapons"],
        }),
      ).toEqual([]);
      // Enough to cover the reserved Sentinel Weapons and the next upgrade: it
      // buys Production Efficiency and never re-buys Sentinel Weapons.
      expect(
        hardResearchUpgrades({
          credits: SENTINEL + EFFICIENCY,
          queuedResearch: ["sentinel-weapons"],
        }),
      ).toEqual(["production-efficiency"]);
    });

    it("never researches on Normal, even with ample credits", () => {
      expect(
        hardResearchUpgrades({
          credits: 10000,
          profile: DIFFICULTY_PROFILES.normal,
        }),
      ).toEqual([]);
    });

    it("starts research from Artillery savings, not only post-production surplus", () => {
      // Hard's anti-turtle macro saves for a 2,500-credit Artillery, and the
      // research decision shares the `kind === "artillery"` branch, so a
      // one-time upgrade still starts while the HQ saves for it (reported by
      // shiraboodaei1 on #491). The saved credits are a bounded cost that does
      // not stop ordinary unit production.
      const owner: PlayerId = 1;
      const state = createWithDifficulty(2026, "hard");
      const hq = headquarters(state, owner)!;
      // Sentinel Weapons already researched, so Production Efficiency is next.
      state.players[owner].upgrades["sentinel-weapons"] = 0;
      const harvesters: Entity[] = [];
      for (let i = 0; i < DIFFICULTY_PROFILES.hard.antiTurtleHarvesters; i++)
        harvesters.push(
          spawnEntity(state, "harvester", owner, tileCenter(5 + i, 10)),
        );
      const fighters: Entity[] = [];
      for (let i = 0; i < 18; i++)
        fighters.push(
          spawnEntity(state, "soldier", owner, tileCenter(5 + i, 12)),
        );
      const turret = spawnEntity(state, "turret", owner, tileCenter(4, 8));
      turret.construction = 0;
      const turtle: TurtleAssessment = {
        enemyTowers: 2,
        enemyHomeDefenders: 5,
        enemyTurtling: true,
      };
      // In the Artillery saving band: too little for the 2,500 unit, so no unit
      // is produced and hqBusy is false; research runs only via the Artillery branch.
      const credits = UPGRADES["production-efficiency"].cost;
      state.players[owner].credits = credits;
      expect(
        chooseNextUnit(
          hq,
          harvesters,
          fighters,
          [turret],
          DIFFICULTY_PROFILES.hard,
          turtle,
          false,
          credits,
        ),
      ).toBe("artillery");
      const plan = planHeadquartersProduction(
        state,
        owner,
        hq,
        harvesters,
        fighters,
        [turret],
        credits,
        DIFFICULTY_PROFILES.hard,
        turtle,
      );
      expect(plan.commands.some((c) => c.type === "produce")).toBe(false);
      expect(
        plan.commands
          .filter((c) => c.type === "research")
          .map((c) => c.upgrade),
      ).toEqual(["production-efficiency"]);
    });
  });
});
