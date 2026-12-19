import {
  DEFAULT_DIFFICULTY,
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type OpponentStrategy,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { DEFINITIONS, domainOf, isHarvester } from "@bac/content";
import {
  depositOpenTo,
  distance,
  dronesReady,
  headquarters,
  isAirborne,
  isExplored,
  observe,
  other,
  availableCredits,
  commandCost,
  productionPrice,
  protectedTunnel,
  vantageOwner,
  walkable,
} from "@bac/simulation";
import {
  desiredFlakCount,
  homeAirThreat,
  observedAirThreats,
  planAirDefense,
} from "./anti-air";
import { droneTarget, FIRST_DRONE_TICK } from "./drone-target";
import { FIRST_PRESSURE, firstPressureTick } from "./first-pressure";
import { reconCommands } from "./recon-route";
import { DIFFICULTY_PROFILES } from "./profiles";
import { planHeadquartersProduction } from "./production";
import { findHomeThreat, planHardCombatOrders } from "./raids";
import { assessEnemyTurtle } from "./siege";
import { planBuildingRepairs, planTurretBuild } from "./turrets";
import { planMines } from "./mines";
import { planTrenches } from "./trenches";
import { planBulldozer } from "./bulldozer";
import {
  camouflageGathererIds,
  planCamouflageGathering,
  planCamouflageSpending,
} from "./camouflage";
export { camouflageGathererIds } from "./camouflage";
import { tunnelAssault } from "./tunnel-routes";

export { droneTarget, FIRST_DRONE_TICK } from "./drone-target";
export {
  FIRST_RECON_TICK,
  RECON_RESERVE,
  plannedBudget,
  reconCommands,
  reconRoute,
} from "./recon-route";
import {
  pendingSupplyDropSquad,
  retainedSupplyDropSquad,
  supplyDropCommands,
} from "./supply-drops";
import { withGarrisonPlan } from "./garrisons";
import { navyPlan } from "./navy";
import { frontierPlan } from "./frontier";
import { objectiveCommands } from "./objectives";
export { objectiveCommands };
import { planWatchtower } from "./watchtower";
import { planExtractor } from "./extractor";
import { planPontoons } from "./pontoons";
import { planDepotVisits, planRepairDepot } from "./repair-depot";
import {
  planDefense,
  desiredDogCount,
  desiredTankCount,
  enemyCombatants,
  scoutedApproach,
  threatenedAsset,
} from "./adaptation";
import {
  baseBlastRetreat,
  FIRST_WAVE_TICK,
  regroupAfterBlast,
  siegeBlast,
  WAVE_EVERY,
} from "./base-blast-tactics";
import { ironCurtainTactic } from "./iron-curtain";

export {
  baseBlastRetreat,
  REACTION_TICKS,
  regroupAfterBlast,
  siegeBlast,
} from "./base-blast-tactics";

export { DIFFICULTIES, type Difficulty } from "@bac/shared";
export {
  DEFENSE_RADIUS,
  DIFFICULTY_PROFILES,
  FIELD_RAIDER_DISTANCE,
  FIGHTERS_PER_TANK,
  HARVESTER_GUARD_RADIUS,
  MAX_AI_ARTILLERY,
  MAX_AI_BULLDOZERS,
  MAX_AI_MINES,
  MAX_AI_TRENCHES,
  MAX_AI_TURRETS,
  RAID_SQUAD_SIZE,
  type DifficultyProfile,
} from "./profiles";
export {
  desiredFlakCount,
  homeAirThreat,
  observedAirThreats,
  planAirDefense,
} from "./anti-air";
export { desiredDogCount } from "./adaptation";
export {
  CURTAIN_ENGAGED_FIGHTERS,
  CURTAIN_HQ_HEALTH_SHARE,
  CURTAIN_RECENT_TICKS,
  ironCurtainTactic,
} from "./iron-curtain";
export { WATCHTOWER_FROM_TICK, planWatchtower } from "./watchtower";
export { EXTRACTOR_FROM_TICK, planExtractor } from "./extractor";
export { findPontoonSite, planPontoons } from "./pontoons";
export {
  DEPOT_CALM_TICKS,
  DEPOT_DANGER_RADIUS,
  DEPOT_HEALTH_SHARE,
  REPAIR_DEPOT_FROM_TICK,
  planDepotVisits,
  planRepairDepot,
} from "./repair-depot";
export { chooseNextUnit, planHeadquartersProduction } from "./production";
export {
  FIRST_PRESSURE,
  firstPressureOffset,
  firstPressureTick,
  FIRST_PRESSURE_OFFSETS,
} from "./first-pressure";
export { chooseRaidTarget, findHomeThreat, isHomeReady } from "./raids";
export {
  assessEnemyTurtle,
  planArtilleryOrders,
  type TurtleAssessment,
} from "./siege";
export {
  chooseTurretSite,
  planBuildingRepairs,
  planTurretBuild,
} from "./turrets";
export { firingPosition, shipOrders } from "./navy";
export {
  CAMOUFLAGE_APPROACH,
  CAMOUFLAGE_HOME_TILES,
  CAMOUFLAGE_TARGET_STOCK,
  MIN_FIGHTERS_FOR_CAMOUFLAGE,
  camouflageSpot,
  planCamouflageGathering,
  planCamouflageSpending,
} from "./camouflage";
export {
  MINE_RING_TILES,
  MINE_SPACING_TILES,
  mineSites,
  planMines,
  type MinePlan,
} from "./mines";
export {
  TRENCH_RING_TILES,
  TRENCH_SPACING_TILES,
  trenchSites,
  planTrenches,
  type TrenchPlan,
} from "./trenches";
export {
  BULLDOZER_IMPROVEMENT_TILES,
  BULLDOZER_CORRIDOR_TILES,
  clearTarget,
  planBulldozer,
  type BulldozerPlan,
} from "./bulldozer";
import { desiredHelicopterCount, enemyFlyers, helicopterCommands } from "./air";

/**
 * The opposing start: the map is point-symmetric, so it mirrors this
 * player's headquarters. Like a human player, the opponent knows the map's
 * layout but not what stands on unexplored ground.
 */
/**
 * Adds the Repair Depot plans (#747) after every other plan of this decision,
 * at every difficulty: one depot once the army has vehicles, then damaged
 * vehicles sent there between fights. Last, so a vehicle it picks is not
 * sent elsewhere by an earlier order in the same tick.
 */
function withRepairDepotPlan(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  commands: GameCommand[],
): GameCommand[] {
  const enemy = headquarters(seen, other(playerId)) ?? mirroredStart(seen, hq);
  const credits =
    availableCredits(seen, playerId) -
    commands.reduce(
      (spent, command) => spent + commandCost(seen, command, playerId),
      0,
    );
  return [
    ...commands,
    ...planRepairDepot(
      seen,
      playerId,
      hq,
      enemy,
      credits,
      commands.some((c) => c.type === "build"),
    ),
    ...planDepotVisits(seen, playerId, hq),
  ];
}

function mirroredStart(state: Readonly<GameState>, hq: Point): Point {
  return {
    x: state.map.width * TILE - hq.x,
    y: state.map.height * TILE - hq.y,
  };
}

const STEPS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const;

/**
 * The unexplored tile the scout can reach in the fewest steps, if any:
 * a breadth-first search over walkable ground in a fixed direction order,
 * turned half a turn for red so mirrored scouts search mirrored ground
 * (#343).
 * Ground the scout cannot walk to (an enclosed pocket) is never chosen, so
 * scouting ends once everything reachable has been seen.
 */
function nearestUnexplored(
  state: Readonly<GameState>,
  playerId: PlayerId,
  from: Point,
): Point | undefined {
  const { width, height } = state.map;
  const start = Math.floor(from.y / TILE) * width + Math.floor(from.x / TILE);
  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let read = 0,
    write = 1;
  queue[0] = start;
  seen[start] = 1;
  while (read < write) {
    const current = queue[read++]!;
    const x = current % width,
      y = Math.floor(current / width);
    if (!isExplored(state, playerId, x, y))
      return { x: x * TILE + TILE / 2, y: y * TILE + TILE / 2 };
    for (const [sx, sy] of STEPS) {
      const dx = playerId === 0 ? sx : -sx,
        dy = playerId === 0 ? sy : -sy;
      const nx = x + dx,
        ny = y + dy,
        next = ny * width + nx;
      if (!walkable(state, nx, ny) || seen[next]) continue;
      seen[next] = 1;
      queue[write++] = next;
    }
  }
  return undefined;
}

function findEarlyApproach(
  seen: GameState,
  playerId: PlayerId,
  scout: Entity,
  home: Entity,
  enemyBase: Entity,
  fighters: readonly Entity[],
  enemies: readonly Entity[],
): Point | undefined {
  const force = fighters
    .filter((fighter) => fighter.id !== scout.id)
    .sort((a, b) => distance(a, home) - distance(b, home) || a.id - b.id)[0];
  return (
    force && scoutedApproach(seen, playerId, scout, force, enemyBase, enemies)
  );
}

/**
 * A strike drone (#159) at every difficulty, through the same command and
 * stock as the player, aimed only from what this player observes
 * (drone-target.ts).
 */
function droneCommands(
  seen: GameState,
  playerId: PlayerId,
  hq: Entity,
  base: { playerId: PlayerId; tick: number },
): GameCommand[] {
  if (seen.tick < FIRST_DRONE_TICK || dronesReady(seen, playerId) <= 0)
    return [];
  const target = droneTarget(seen, playerId);
  return target
    ? [{ ...base, type: "launch-drone", headquartersId: hq.id, ...target }]
    : [];
}

/**
 * Normal-difficulty opponent: preserves the exact baseline skirmish behavior
 * (economy, navy, local defense, adaptive tanks, vantage probes, supply drops,
 * scouting, and periodic assaults).
 */
function normalCommands(
  state: Readonly<GameState>,
  seen: GameState,
  playerId: PlayerId,
  hq: Entity,
): GameCommand[] {
  const enemyBase = headquarters(seen, other(playerId));
  const enemy = enemyBase ?? mirroredStart(seen, hq);
  const enemies = enemyCombatants(seen.entities, playerId);
  const result: GameCommand[] = [];
  const base = { playerId, tick: state.tick };
  const units = seen.entities.filter(
    (e) => e.owner === playerId && e.health > 0,
  );
  const harvesters = units.filter((e) => isHarvester(e.kind));
  // Ships fight on the water, so they are not part of the ground army.
  const fighters = units.filter(
    (e) =>
      !e.tunnel &&
      e.order.type !== "enter-tunnel" &&
      DEFINITIONS[e.kind].behavior === "combat" &&
      domainOf(e.kind) === "ground",
  );
  const navy = navyPlan(seen, playerId, hq, units, fighters.length, enemy);
  const queued = (kind: string) =>
    hq.queue.filter((p) => p.kind === kind).length;
  const airThreats = observedAirThreats(seen, playerId);
  const airThreat = homeAirThreat(hq, harvesters, airThreats);
  const flaks =
    fighters.filter((e) => e.kind === "flak-truck").length +
    queued("flak-truck");
  const needFlak = flaks < desiredFlakCount(fighters.length, airThreats.length);
  const tanks =
    fighters.filter((e) => e.kind === "tank").length + queued("tank");
  const dogs =
    fighters.filter((e) => e.kind === "attack-dog").length +
    queued("attack-dog");
  // Once the economy runs, every fourth fighter is a tank; the opponent
  // saves credits for it instead of buying Sentinels in the meantime. Two
  // harvesters' income barely covers nonstop Sentinel production, so
  // buying Sentinels while saving would never reach a tank's cost; the
  // pause in reinforcements is the price of the tank (see tank.test.ts).
  const helicopters = fighters.filter((e) => e.kind === "aircraft");
  // Helicopters (#328) and Flak Trucks (#429): when enemy air units are
  // observed, prioritize Flak Trucks to defend the base and escort the army,
  // and also build helicopters once the army is large or to contest the air.
  const wantsHelicopter =
    helicopters.length + queued("aircraft") <
    desiredHelicopterCount(fighters.length, enemies, state.tick);
  const flyersSeen = enemyFlyers(enemies).length > 0;
  const kind =
    airThreat && needFlak && harvesters.length + queued("harvester") >= 1
      ? "flak-truck"
      : harvesters.length + queued("harvester") < 2
        ? "harvester"
        : needFlak
          ? "flak-truck"
          : wantsHelicopter && flyersSeen
            ? "aircraft"
            : tanks < desiredTankCount(fighters.length, enemies)
              ? "tank"
              : wantsHelicopter
                ? "aircraft"
                : // Dogs (#423) take some of the Sentinels' places.
                  dogs < desiredDogCount(fighters.length, enemies)
                  ? "attack-dog"
                  : "soldier";
  // While it saves for a port or its first ship, ground units wait (a
  // Harvester or urgent anti-air Flak Truck never does); a helicopter is an HQ
  // unit, so it waits too.
  if (
    hq.queue.length < 2 &&
    (kind === "harvester" || kind === "flak-truck" || !navy.saving) &&
    seen.players[playerId].credits >= productionPrice(seen, playerId, kind)
  )
    result.push({ ...base, type: "produce", headquartersId: hq.id, kind });
  result.push(...navy.commands);
  // Territory (#365): a forward Turret on its own connected ground. The Port
  // comes first: no Turret while saving for one or in the tick it is ordered
  // (one construction at a time).
  const portFirst =
    navy.saving || navy.commands.some((c) => c.type === "build");
  const remainingCredits =
    availableCredits(seen, playerId) -
    result.reduce(
      (spent, command) => spent + commandCost(seen, command, playerId),
      0,
    );
  result.push(
    ...frontierPlan(
      seen,
      playerId,
      hq,
      units,
      fighters.length,
      portFirst,
      remainingCredits,
    ),
  );
  // One Observation Tower (#351) toward the enemy once the economy runs,
  // never alongside another construction ordered this tick or a Port.
  result.push(
    ...planWatchtower(
      seen,
      playerId,
      hq,
      enemy,
      harvesters.length,
      fighters.length,
      remainingCredits,
      portFirst || result.some((c) => c.type === "build"),
    ),
  );
  // One Crystal Extractor (#350) once the economy runs, never alongside
  // another construction ordered this tick or a Port being saved for.
  result.push(
    ...planExtractor(
      seen,
      playerId,
      hq,
      harvesters.length,
      fighters.length,
      remainingCredits,
      portFirst || result.some((c) => c.type === "build"),
    ),
  );
  const groundEnemies = enemies.filter((e) => !isAirborne(e));
  const groundFighters = fighters.filter((e) => e.kind !== "flak-truck");
  const threat = threatenedAsset(hq, harvesters, groundEnemies);
  const defense =
    threat && planDefense(threat, groundFighters, playerId, state.tick);
  if (defense) result.push(...defense.commands);
  const air = helicopterCommands(
    seen,
    playerId,
    helicopters,
    !!threat,
    state.tick,
  );
  result.push(...air.commands);
  const airDefense =
    airThreat &&
    planAirDefense(
      seen,
      airThreat,
      fighters.filter((unit) => !air.busy.includes(unit)),
      playerId,
      state.tick,
    );
  if (airDefense) result.push(...airDefense.commands);
  const busyGuards = new Set<number>([
    ...(defense?.guards.map((g) => g.id) ?? []),
    ...(airDefense?.guards.map((g) => g.id) ?? []),
    ...air.busy.map((h) => h.id),
  ]);
  const scout = fighters.find((e) => e.kind === "soldier");
  const pressure =
    !threat &&
    scout &&
    enemyBase &&
    fighters.length >= 5 &&
    state.tick >= firstPressureTick(state, playerId, FIRST_PRESSURE) &&
    state.tick < FIRST_WAVE_TICK &&
    state.tick % 200 === 0
      ? findEarlyApproach(
          seen,
          playerId,
          scout,
          hq,
          enemyBase,
          fighters,
          enemies,
        )
      : undefined;
  // Guards hold their post, and helicopters on a hunt or a raid keep their
  // orders.
  const attackers = busyGuards.size
    ? fighters.filter((unit) => !busyGuards.has(unit.id))
    : fighters;
  const idle = attackers.filter((unit) => unit.order.type === "idle");
  const normalAssault =
    state.tick >= FIRST_WAVE_TICK &&
    state.tick % WAVE_EVERY === 0 &&
    attackers.length >= 4;
  const destination = pressure ?? (normalAssault ? enemy : undefined);
  if (destination)
    result.push(...tunnelAssault(seen, playerId, attackers, destination));
  else if (!threat && seen.objectives?.length) {
    result.push(...objectiveCommands(seen, playerId, hq, idle, base));
  } else if (
    !threat &&
    state.tick >= 600 &&
    state.tick % 300 === 0 &&
    idle.length >= 2
  ) {
    const responder = idle.find(
      (unit) =>
        unit.id !== fighters.find((fighter) => fighter.kind === "soldier")?.id,
    );
    const targetVantage = (state.map.vantagePoints ?? [])
      .filter(
        (vp) =>
          vantageOwner(seen, vp) !== playerId && distance(vp, hq) <= 22000,
      )
      .sort((a, b) => distance(a, hq) - distance(b, hq))[0];
    if (targetVantage && responder)
      result.push({
        ...base,
        type: "attack-move",
        entityIds: [responder.id],
        destination: { x: targetVantage.x, y: targetVantage.y },
      });
  }
  // The oldest Sentinel keeps scouting until the next defensive or offensive plan.
  const target =
    !threat &&
    !destination &&
    fighters.length >= 2 &&
    scout?.order.type === "idle"
      ? nearestUnexplored(seen, playerId, scout)
      : undefined;
  if (scout && target)
    result.push({
      ...base,
      type: "attack-move",
      entityIds: [scout.id],
      destination: target,
    });
  result.push(...droneCommands(seen, playerId, hq, base));
  result.push(...reconCommands(seen, playerId, hq, enemy, base, result));
  if (!threat && !airThreat)
    result.push(...supplyDropCommands(seen, playerId, attackers));
  for (const harvester of harvesters.filter((e) => e.order.type === "idle")) {
    // Territory (#365): only deposits it may harvest, as for the player.
    const deposit = seen.map.deposits
      .filter((d) => d.amount > 0 && depositOpenTo(seen, playerId, d))
      .sort((a, b) => distance(a, harvester) - distance(b, harvester))[0];
    if (deposit)
      result.push({
        ...base,
        type: "harvest",
        entityIds: [harvester.id],
        depositId: deposit.id,
      });
  }
  return result;
}

/**
 * Economy first, local defense, scouting, then increasingly frequent
 * attacks. No hidden income, and every difficulty decides solely from what
 * its own units have explored (`observe`), the same information the player has.
 */
export class SkirmishOpponent implements OpponentStrategy {
  commands(state: Readonly<GameState>, playerId: PlayerId = 1): GameCommand[] {
    if (state.outcome !== "playing") return [];
    // A Base Blast it has noticed is charging (an enemy one, or its own):
    // only get out of its zone, checked every tick, until it has gone off.
    // This and the blast rules below apply at every difficulty.
    if (state.baseBlasts.length) {
      const retreat = baseBlastRetreat(observe(state, playerId), playerId);
      if (retreat) return retreat;
    }
    const difficulty = state.difficulty ?? DEFAULT_DIFFICULTY;
    const profile = DIFFICULTY_PROFILES[difficulty];
    if (state.tick % profile.decisionInterval !== 0) return [];
    const observation = observe(state, playerId);
    // Surface plans cannot interrupt underground travel or target its occupants.
    const seen = {
      ...observation,
      entities: observation.entities.filter(
        (e) =>
          !e.tunnel && (e.owner === playerId || !protectedTunnel(state, e)),
      ),
    };
    const hq = headquarters(seen, playerId);
    if (!hq) return [];
    const result: GameCommand[] = [];
    // Its own Base Blast when its base is under siege.
    const blast = siegeBlast(seen, playerId);
    if (blast) result.push(blast);
    // Its Iron Curtain (#810) to save its headquarters or a big fight.
    const curtain = ironCurtainTactic(seen, playerId);
    if (curtain) result.push(curtain);
    // After an enemy blast, fighters go home until the next attack wave.
    result.push(...regroupAfterBlast(seen, playerId));
    if (difficulty === "normal")
      return withGarrisonPlan(
        seen,
        playerId,
        withRepairDepotPlan(seen, playerId, hq, [
          ...result,
          ...normalCommands(state, seen, playerId, hq),
        ]),
      );

    const enemyHq = headquarters(seen, other(playerId));
    const enemy: Point = enemyHq ?? mirroredStart(seen, hq);

    const base = { playerId, tick: seen.tick };
    const units = seen.entities.filter(
      (e) => e.owner === playerId && e.health > 0,
    );
    const harvesters = units.filter((e) => isHarvester(e.kind));
    const fighters = units.filter(
      (e) =>
        e.order.type !== "enter-tunnel" &&
        DEFINITIONS[e.kind].behavior === "combat" &&
        domainOf(e.kind) === "ground",
    );
    const towers = units.filter(
      (e) => e.kind === "turret" || e.kind === "sniper-tower",
    );

    const airThreats = observedAirThreats(seen, playerId);
    const threat = findHomeThreat(seen, playerId, hq, harvesters);
    const turtle = profile.useAntiTurtleSiege
      ? assessEnemyTurtle(seen, playerId, enemy)
      : undefined;

    // The tactics above (an Iron Curtain costs credits) are already in this
    // decision, so production and every planner after it, which spend from
    // what production leaves, see only the credits left after them (#914).
    const creditsAfterTactics =
      seen.players[playerId].credits -
      result.reduce(
        (spent, command) => spent + commandCost(seen, command, playerId),
        0,
      );
    const productionPlan = planHeadquartersProduction(
      seen,
      playerId,
      hq,
      harvesters,
      fighters,
      towers,
      creditsAfterTactics,
      profile,
      turtle,
      Boolean(threat),
      airThreats.length,
    );
    result.push(...productionPlan.commands);
    let surplus = productionPlan.creditsLeft;

    if (profile.useRepairs) {
      const repairPlan = planBuildingRepairs(seen, playerId, towers, surplus);
      result.push(...repairPlan.commands);
      surplus = repairPlan.creditsLeft;
    }

    const turretPlan = planTurretBuild(
      seen,
      playerId,
      hq,
      enemy,
      harvesters,
      fighters,
      towers,
      profile,
      surplus,
      Boolean(threat),
      airThreats.length,
    );
    if (turretPlan.command) result.push(turretPlan.command);
    surplus = turretPlan.creditsLeft;

    // Observation Tower (#351) and Crystal Extractor (#350) from surplus,
    // never alongside another construction ordered this tick (Hard only).
    if (difficulty === "hard") {
      const watchtower = planWatchtower(
        seen,
        playerId,
        hq,
        enemy,
        harvesters.length,
        fighters.length,
        surplus,
        result.some((c) => c.type === "build"),
      );
      if (watchtower.length) {
        result.push(...watchtower);
        surplus = Math.max(
          0,
          surplus -
            watchtower.reduce(
              (spent, command) => spent + commandCost(seen, command, playerId),
              0,
            ),
        );
      }
      const extractor = planExtractor(
        seen,
        playerId,
        hq,
        harvesters.length,
        fighters.length,
        surplus,
        result.some((c) => c.type === "build"),
      );
      if (extractor.length) {
        result.push(...extractor);
        surplus = Math.max(
          0,
          surplus -
            extractor.reduce(
              (spent, command) => spent + commandCost(seen, command, playerId),
              0,
            ),
        );
      }
    }

    // Moving the first pressure also sets the phase of the later waves; only
    // this first tick is seeded, no other Hard decision consults the seed.
    const firstPressure = firstPressureTick(
      state,
      playerId,
      profile.firstAttackTick,
    );
    const attackTick =
      seen.tick >= firstPressure &&
      (seen.tick - firstPressure) % profile.attackIntervalTicks === 0;

    // Preserve existing crate duty across decisions, including idle holders.
    // Urgent defense may reclaim them; orders already planned still win.
    const busy = new Set<number>();
    const pendingCrateIds = pendingSupplyDropSquad(seen, playerId, fighters);
    for (const command of [...seen.commands, ...result])
      if ("entityIds" in command)
        for (const id of command.entityIds) busy.add(id);
      else if (command.type === "place-mine") busy.add(command.sentinelId);
    const airThreat = homeAirThreat(hq, harvesters, airThreats);
    const crateDefense = Boolean(threat || airThreat);
    const crateSquad = crateDefense
      ? new Set<number>()
      : retainedSupplyDropSquad(seen, fighters, busy, pendingCrateIds);
    const helicopters = units.filter((e) => e.kind === "aircraft");
    const air = helicopterCommands(
      seen,
      playerId,
      helicopters,
      Boolean(threat),
      seen.tick,
    );
    result.push(...air.commands);
    for (const unit of air.busy) busy.add(unit.id);
    const airDefense =
      airThreat &&
      planAirDefense(
        seen,
        airThreat,
        fighters.filter((unit) => !busy.has(unit.id)),
        playerId,
        seen.tick,
      );
    if (airDefense) {
      result.push(...airDefense.commands);
      for (const guard of airDefense.guards) busy.add(guard.id);
    }
    const combatPlan = planHardCombatOrders(
      seen,
      base,
      hq,
      enemy,
      enemyHq,
      fighters.filter((e) => !crateSquad.has(e.id) && !busy.has(e.id)),
      threat,
      attackTick,
      profile,
      turtle,
    );
    for (const command of combatPlan.commands) {
      if (attackTick && !threat && command.type === "attack-move")
        result.push(
          ...tunnelAssault(
            seen,
            playerId,
            fighters.filter((e) => command.entityIds.includes(e.id)),
            command.destination,
          ),
        );
      else result.push(command);
    }
    for (const id of crateSquad) busy.add(id);
    for (const id of combatPlan.orderedIds) busy.add(id);
    for (const command of result)
      if ("entityIds" in command)
        for (const id of command.entityIds) busy.add(id);
    if (!crateDefense) {
      const crateCommands = supplyDropCommands(
        seen,
        playerId,
        fighters.filter((e) => !busy.has(e.id) || crateSquad.has(e.id)),
        pendingCrateIds,
      );
      result.push(...crateCommands);
      for (const command of crateCommands)
        if ("entityIds" in command)
          for (const id of command.entityIds) {
            busy.add(id);
            crateSquad.add(id);
          }
    }
    const scout = fighters.find((e) => e.kind === "soldier");
    const scoutBusy = Boolean(scout && busy.has(scout.id));

    // The longest-serving Sentinel scouts while reachable unexplored ground
    // remains, taking a new destination whenever it is idle.
    const scoutTarget =
      !threat &&
      !scoutBusy &&
      fighters.length >= 2 &&
      scout?.order.type === "idle"
        ? nearestUnexplored(seen, playerId, scout)
        : undefined;
    if (scout && scoutTarget) {
      result.push({
        ...base,
        type: "attack-move",
        entityIds: [scout.id],
        destination: scoutTarget,
      });
    }

    if (scout && scoutTarget) busy.add(scout.id);
    const minePlan = planMines(
      seen,
      playerId,
      hq,
      enemy,
      fighters,
      busy,
      profile,
      surplus,
      Boolean(threat),
    );
    result.push(...minePlan.commands);
    // Anything that spends after the mines sees what they left.
    surplus = minePlan.creditsLeft;

    // A Sentinel the mine plan just set to lay or sent to a site, or an idle
    // home Sentinel currently gathering camouflage (#600), is reserved so the
    // trench plan does not steal it or issue a competing order.
    for (const command of minePlan.commands) {
      if (command.type === "place-mine") busy.add(command.sentinelId);
      else if (command.type === "move")
        for (const id of command.entityIds) busy.add(id);
    }
    const trenchBusy = new Set(busy);
    if (profile.useCamouflage)
      for (const id of camouflageGathererIds(seen, playerId, hq, fighters))
        trenchBusy.add(id);

    const trenchPlan = planTrenches(
      seen,
      playerId,
      hq,
      enemy,
      fighters,
      trenchBusy,
      profile,
      surplus,
      Boolean(threat),
    );
    result.push(...trenchPlan.commands);
    // Anything that spends after the trenches sees what they left.
    surplus = trenchPlan.creditsLeft;

    const bulldozerPlan = planBulldozer(
      seen,
      playerId,
      hq,
      enemy,
      fighters,
      profile,
      surplus,
      Boolean(threat),
    );
    result.push(...bulldozerPlan.commands);
    // Anything that spends after the Bulldozer sees what it left.
    surplus = bulldozerPlan.creditsLeft;

    // Camouflage (#600): a charge for attackers about to meet the enemy,
    // and one idle Sentinel that no command so far this decision has
    // ordered gathering more, so the gatherer never gets competing orders.
    if (profile.useCamouflage) {
      result.push(
        ...planCamouflageSpending(seen, playerId, hq, fighters, threat, result),
      );
      const ordered = new Set(busy);
      for (const command of result)
        if ("entityIds" in command)
          for (const id of command.entityIds) ordered.add(id);
        else if (command.type === "place-mine" || command.type === "dig-trench")
          ordered.add(command.sentinelId);
      result.push(
        ...planCamouflageGathering(
          seen,
          playerId,
          hq,
          fighters,
          ordered,
          Boolean(threat),
        ),
      );
    }

    const spreadHarvesters =
      profile.targetHarvesters > 2 || profile.antiTurtleHarvesters > 2;
    const assignedPerDeposit = new Map<number, number>();
    if (spreadHarvesters) {
      for (const harvester of harvesters) {
        if (
          harvester.order.type === "harvest" &&
          harvester.order.depositId !== null
        ) {
          const id = harvester.order.depositId;
          assignedPerDeposit.set(id, (assignedPerDeposit.get(id) ?? 0) + 1);
        }
      }
    }
    for (const harvester of harvesters.filter((e) => e.order.type === "idle")) {
      // Territory (#365): only deposits it may harvest, as for the player,
      // so it never sends an order the rules refuse.
      const available = seen.map.deposits.filter(
        (d) => d.amount > 0 && depositOpenTo(seen, playerId, d),
      );
      const deposit = spreadHarvesters
        ? available.sort(
            (a, b) =>
              Number((assignedPerDeposit.get(a.id) ?? 0) >= 2) -
                Number((assignedPerDeposit.get(b.id) ?? 0) >= 2) ||
              distance(a, harvester) - distance(b, harvester),
          )[0]
        : available.sort(
            (a, b) => distance(a, harvester) - distance(b, harvester),
          )[0];
      if (deposit) {
        assignedPerDeposit.set(
          deposit.id,
          (assignedPerDeposit.get(deposit.id) ?? 0) + 1,
        );
        result.push({
          ...base,
          type: "harvest",
          entityIds: [harvester.id],
          depositId: deposit.id,
        });
      }
    }
    if (difficulty === "easy") return result;
    result.push(...droneCommands(seen, playerId, hq, base));
    result.push(...reconCommands(seen, playerId, hq, enemy, base, result));
    const idleEscorts = fighters.filter(
      (f) => f.order.type === "idle" && !busy.has(f.id),
    );
    result.push(
      ...planPontoons(seen, playerId, hq, enemy, surplus, idleEscorts),
    );
    return withGarrisonPlan(
      seen,
      playerId,
      withRepairDepotPlan(seen, playerId, hq, result),
      crateSquad,
    );
  }
}
export { SurvivalOpponent } from "./survival";
export { LaboratoryPolicy, playLaboratory } from "./laboratory";
export * from "./tutorial";
export { NavalOpponent } from "./naval";
export * from "./air";
