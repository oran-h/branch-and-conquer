import {
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { DEFINITIONS, hasWeapon } from "@bac/content";
import { canTarget, distance, isAirborne } from "@bac/simulation";
import {
  DEFENSE_RADIUS,
  FIELD_RAIDER_DISTANCE,
  HARVESTER_GUARD_RADIUS,
  type DifficultyProfile,
} from "./profiles";
import { planArtilleryOrders, type TurtleAssessment } from "./siege";

/** How far ahead of advancing Tanks faster Sentinels/Medics may range before regrouping. */
const TANK_PACE_LEAD = 4.5 * TILE;

export interface RaidTargetChoice {
  /** Destination for an attack-move raid (visible target or mirrored enemy start). */
  destination: Point;
  /** Visible target entity when the raid targets a spotted Harvester or HQ. */
  target?: Entity;
  raidingHarvesters: boolean;
  /** Number of visible enemy combat units or defensive towers near `target`. */
  guardCount: number;
  enemyHarvesters: Entity[];
}

/** Whether a combat unit is waiting near its home headquarters (idle or rallying). */
export function isHomeReady(entity: Entity, hq: Entity): boolean {
  if (distance(entity, hq) >= FIELD_RAIDER_DISTANCE) return false;
  if (entity.order.type === "idle") return true;
  return (
    entity.order.type === "attack-move" &&
    distance(entity.order.destination, hq) < FIELD_RAIDER_DISTANCE
  );
}

/** Finds a visible enemy threatening the AI's headquarters or any of its Harvesters. */
export function findHomeThreat(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  harvesters: readonly Entity[],
): Entity | undefined {
  const enemies = seen.entities.filter(
    (e) => e.owner !== playerId && e.health > 0,
  );
  const hqThreat = enemies
    .filter((e) => distance(e, hq) < DEFENSE_RADIUS)
    .sort((a, b) => distance(a, hq) - distance(b, hq) || a.id - b.id)[0];
  if (hqThreat) return hqThreat;

  for (const harvester of harvesters) {
    const raider = enemies
      .filter(
        (e) =>
          hasWeapon(e.kind) && distance(e, harvester) < HARVESTER_GUARD_RADIUS,
      )
      .sort(
        (a, b) =>
          distance(a, harvester) - distance(b, harvester) || a.id - b.id,
      )[0];
    if (raider) return raider;
  }
  return undefined;
}

/**
 * Picks the raid target from visible entities in `seen`:
 * - When more than one enemy Harvester is visible, prefers the least guarded
 *   Harvester (fewest nearby visible combat units or defensive towers), then closest to HQ.
 * - Otherwise targets the enemy HQ (or mirrored enemy start before HQ is explored).
 */
export function chooseRaidTarget(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  enemyPoint: Point,
  enemyHq?: Entity,
): RaidTargetChoice {
  const enemyHarvesters = seen.entities.filter(
    (e) => e.owner !== playerId && e.kind === "harvester" && e.health > 0,
  );
  if (enemyHarvesters.length <= 1) {
    return {
      destination: enemyHq ? { x: enemyHq.x, y: enemyHq.y } : enemyPoint,
      target: enemyHq,
      raidingHarvesters: false,
      guardCount: 0,
      enemyHarvesters,
    };
  }
  const enemyDefenders = seen.entities.filter(
    (e) =>
      e.owner !== playerId &&
      e.health > 0 &&
      (DEFINITIONS[e.kind].behavior === "combat" ||
        e.kind === "turret" ||
        e.kind === "sniper-tower"),
  );
  const guardsNear = (harvester: Entity): number =>
    enemyDefenders.filter(
      (d) => distance(d, harvester) <= HARVESTER_GUARD_RADIUS,
    ).length;

  enemyHarvesters.sort(
    (a, b) =>
      guardsNear(a) - guardsNear(b) ||
      distance(a, hq) - distance(b, hq) ||
      a.id - b.id,
  );
  const target = enemyHarvesters[0]!;
  return {
    destination: { x: target.x, y: target.y },
    target,
    raidingHarvesters: true,
    guardCount: guardsNear(target),
    enemyHarvesters,
  };
}

function raidCommands(
  base: { playerId: PlayerId; tick: number },
  units: readonly Entity[],
  choice: RaidTargetChoice,
): GameCommand[] {
  if (choice.raidingHarvesters && choice.guardCount === 0 && choice.target) {
    const attackers = units.filter((u) => canTarget(u, choice.target!));
    const escorts = units.filter((u) => !canTarget(u, choice.target!));
    const commands: GameCommand[] = [];
    if (attackers.length) {
      commands.push({
        ...base,
        type: "attack",
        entityIds: attackers.map((u) => u.id),
        targetId: choice.target.id,
      });
    }
    if (escorts.length) {
      commands.push({
        ...base,
        type: "attack-move",
        entityIds: escorts.map((u) => u.id),
        destination: { x: choice.destination.x, y: choice.destination.y },
      });
    }
    return commands;
  }
  return [
    {
      ...base,
      type: "attack-move",
      entityIds: units.map((u) => u.id),
      destination: { x: choice.destination.x, y: choice.destination.y },
    },
  ];
}

/**
 * Keeps faster Sentinels and Medics synchronized with slower advancing Tanks
 * during a cross-map push so Tanks reach the enemy frontline first to soak
 * fire while Medics heal them and Sentinels fire from behind.
 */
function planTankPaceOrders(
  seen: Readonly<GameState>,
  base: { playerId: PlayerId; tick: number },
  hq: Entity,
  enemyPoint: Point,
  fighters: readonly Entity[],
  skipIds: ReadonlySet<number>,
): GameCommand[] {
  const advancingTanks = fighters.filter(
    (e) =>
      e.kind === "tank" &&
      e.order.type === "attack-move" &&
      distance(e, hq) >= DEFENSE_RADIUS &&
      distance(e.order.destination, enemyPoint) < 4 * TILE,
  );
  if (advancingTanks.length === 0) return [];

  const leadTank = advancingTanks.sort(
    (a, b) => distance(a, enemyPoint) - distance(b, enemyPoint) || a.id - b.id,
  )[0]!;
  const tankDistToEnemy = distance(leadTank, enemyPoint);
  if (tankDistToEnemy < 6 * TILE) return [];

  const enemies = seen.entities.filter(
    (e) => e.owner !== base.playerId && e.health > 0,
  );
  const tooFarAhead: number[] = [];
  const resumed: number[] = [];

  for (const unit of fighters) {
    if (skipIds.has(unit.id) || unit.kind === "tank") continue;
    if (unit.order.type !== "attack-move") continue;
    const nearEnemy = enemies.some(
      (e) =>
        distance(unit, e) <=
        (DEFINITIONS[unit.kind].weapon?.range ?? 0) +
          2 * TILE +
          DEFINITIONS[e.kind].radius,
    );
    if (nearEnemy) continue;

    const unitDistToEnemy = distance(unit, enemyPoint);
    const headingToEnemy =
      distance(unit.order.destination, enemyPoint) < 4 * TILE;
    if (headingToEnemy && unitDistToEnemy + TANK_PACE_LEAD < tankDistToEnemy) {
      tooFarAhead.push(unit.id);
    } else if (
      !headingToEnemy &&
      distance(unit, hq) >= DEFENSE_RADIUS &&
      distance(unit, leadTank) <= 3 * TILE
    ) {
      resumed.push(unit.id);
    }
  }

  const commands: GameCommand[] = [];
  if (tooFarAhead.length) {
    commands.push({
      ...base,
      type: "attack-move",
      entityIds: tooFarAhead,
      destination: { x: leadTank.x, y: leadTank.y },
    });
  }
  if (resumed.length) {
    commands.push({
      ...base,
      type: "attack-move",
      entityIds: resumed,
      destination: { x: enemyPoint.x, y: enemyPoint.y },
    });
  }
  return commands;
}

export interface HardCombatPlan {
  commands: GameCommand[];
  /** Unit IDs that received combat/raid orders on this tick. */
  orderedIds: Set<number>;
}

/**
 * Plans Hard-mode home/Harvester defense, surgical raids, Artillery bombardment,
 * and anti-turtle siege pushes using only `seen` (observed state under fog of war).
 */
export function planHardCombatOrders(
  seen: Readonly<GameState>,
  base: { playerId: PlayerId; tick: number },
  hq: Entity,
  enemyPoint: Point,
  enemyHq: Entity | undefined,
  fighters: readonly Entity[],
  threat: Entity | undefined,
  attackTick: boolean,
  profile: DifficultyProfile,
  turtle?: TurtleAssessment,
): HardCombatPlan {
  const result: GameCommand[] = [];
  const artilleryUnits = fighters.filter((e) => e.kind === "artillery");
  const mobileFighters = fighters.filter((e) => e.kind !== "artillery");

  // Keep Artillery safely at home bombarding spotted enemy towers, Medics, Tanks, and HQ.
  if (artilleryUnits.length > 0) {
    result.push(...planArtilleryOrders(seen, base, hq, artilleryUnits));
  }

  const orderedIds = new Set<number>();
  const choice = chooseRaidTarget(seen, base.playerId, hq, enemyPoint, enemyHq);
  const { raidingHarvesters, enemyHarvesters } = choice;

  const idleHome = mobileFighters.filter((e) => isHomeReady(e, hq));
  const idleField = mobileFighters.filter(
    (e) => e.order.type === "idle" && distance(e, hq) >= FIELD_RAIDER_DISTANCE,
  );
  const retargetedRaiders = mobileFighters.filter((e) => {
    if (e.order.type !== "attack") return false;
    const targetId = e.order.targetId;
    return raidingHarvesters
      ? enemyHq !== undefined && targetId === enemyHq.id
      : enemyHarvesters.some((h) => h.id === targetId);
  });

  if (threat && idleHome.length) {
    if (isAirborne(threat)) {
      const aaDefenders = idleHome.filter((u) => canTarget(u, threat));
      const needsOrder = aaDefenders.filter(
        (u) => u.order.type !== "attack" || u.order.targetId !== threat.id,
      );
      if (needsOrder.length) {
        result.push({
          ...base,
          type: "attack",
          entityIds: needsOrder.map((e) => e.id),
          targetId: threat.id,
        });
      }
      for (const unit of aaDefenders) orderedIds.add(unit.id);
    } else {
      const groundCapable = idleHome.filter((u) => canTarget(u, threat));
      const defenders = groundCapable.filter(
        (u) =>
          u.order.type === "idle" ||
          (u.order.type === "attack-move" &&
            distance(u.order.destination, threat) > 1500),
      );
      if (defenders.length) {
        result.push({
          ...base,
          type: "attack-move",
          entityIds: defenders.map((e) => e.id),
          destination: { x: threat.x, y: threat.y },
        });
      }
      for (const unit of groundCapable) orderedIds.add(unit.id);
    }
    const fieldRaiders = [...idleField, ...retargetedRaiders];
    if (fieldRaiders.length) {
      result.push(...raidCommands(base, fieldRaiders, choice));
      for (const unit of fieldRaiders) orderedIds.add(unit.id);
    }
  } else {
    const antiTurtle = Boolean(
      profile.useAntiTurtleSiege && turtle?.enemyTurtling,
    );
    // Surgical 6-unit raids target spotted unguarded enemy Harvesters without
    // trickling small squads into a full defending army at the enemy HQ.
    const shouldLaunchRaid = raidingHarvesters && choice.guardCount === 0;
    const newSquad =
      !threat && shouldLaunchRaid && idleHome.length >= profile.raidSquadSize
        ? idleHome.slice(0, profile.raidSquadSize)
        : [];
    const raiders = [...newSquad, ...idleField, ...retargetedRaiders];
    if (raiders.length) {
      result.push(...raidCommands(base, raiders, choice));
      for (const unit of raiders) orderedIds.add(unit.id);
    }

    if (attackTick) {
      const baseAttackers = mobileFighters.filter((e) => {
        if (orderedIds.has(e.id)) return false;
        const order = e.order;
        if (
          raidingHarvesters &&
          order.type === "attack" &&
          enemyHarvesters.some((h) => h.id === order.targetId)
        ) {
          orderedIds.add(e.id);
          return false;
        }
        return true;
      });

      // Against a turtling opponent behind defensive towers, do not feed small
      // waves into their Turrets + Medics: hold forces to guard Artillery and
      // only commit when Red has a decisive Tank-heavy siege advantage.
      let requiredForce = profile.minAttackForce;
      if (antiTurtle && turtle) {
        const breachNeed = Math.max(
          14,
          turtle.enemyHomeDefenders + turtle.enemyTowers * 3,
        );
        requiredForce = artilleryUnits.length > 0 ? breachNeed + 4 : breachNeed;
      }

      if (baseAttackers.length >= requiredForce) {
        result.push({
          ...base,
          type: "attack-move",
          entityIds: baseAttackers.map((e) => e.id),
          destination: { x: enemyPoint.x, y: enemyPoint.y },
        });
        for (const unit of baseAttackers) orderedIds.add(unit.id);
      }
    }
  }

  if (profile.syncTankAdvance) {
    result.push(
      ...planTankPaceOrders(
        seen,
        base,
        hq,
        enemyPoint,
        mobileFighters,
        orderedIds,
      ),
    );
  }

  return { commands: result, orderedIds };
}
