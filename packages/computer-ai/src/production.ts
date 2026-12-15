import type {
  Entity,
  GameCommand,
  GameState,
  PlayerId,
  UnitKind,
} from "@bac/shared";
import { DEFINITIONS, UPGRADES, UPGRADE_KINDS } from "@bac/content";
import {
  availableCredits,
  productionPrice,
  researchCheck,
} from "@bac/simulation";
import { desiredFlakCount } from "./anti-air";
import { MAX_AI_ARTILLERY, type DifficultyProfile } from "./profiles";
import type { TurtleAssessment } from "./siege";

export interface ProductionPlan {
  commands: GameCommand[];
  /** Credits still free for optional spending (towers, repairs) without stalling HQ savings. */
  creditsLeft: number;
}

/**
 * Chooses the next unit to produce at HQ using only legal costs and visible state.
 * Normal keeps the exact `harvester -> tank -> soldier` rule.
 * Hard builds a combined-arms army (Tanks, Medics, upgraded Sentinels) and,
 * when the opponent turtles behind towers, expands to 4 Harvesters and builds
 * cross-map Artillery once its home defense army is established.
 */
export function chooseNextUnit(
  hq: Entity,
  harvesters: readonly Entity[],
  fighters: readonly Entity[],
  towers: readonly Entity[],
  profile: DifficultyProfile,
  turtle?: TurtleAssessment,
  underSiege = false,
  creditsLeft = 0,
  observedAirCount = 0,
): UnitKind {
  const queued = (kind: UnitKind) =>
    hq.queue.filter((p) => p.kind === kind).length;
  const totalOf = (kind: UnitKind) =>
    fighters.filter((e) => e.kind === kind).length + queued(kind);

  const harvesterCount = harvesters.length + queued("harvester");
  const mobileFighters = fighters.filter((e) => e.kind !== "artillery");
  const flakCount = totalOf("flak-truck");
  const wantFlak =
    observedAirCount > 0 &&
    flakCount < desiredFlakCount(mobileFighters.length, observedAirCount);

  // Under an active air raid, build at least one Flak Truck before queueing
  // extra Harvesters so base economy is not wiped out undefended.
  if (wantFlak && underSiege && harvesterCount >= 1) {
    return "flak-truck";
  }

  if (harvesterCount < profile.openingHarvesters) {
    return "harvester";
  }

  if (wantFlak) {
    return "flak-truck";
  }

  const antiTurtle = Boolean(
    profile.useAntiTurtleSiege && turtle?.enemyTurtling,
  );

  // Against a turtling opponent, out-expand to 4 Harvesters once the opening
  // army is out so Red can comfortably fund both Tanks/Medics and Artillery.
  if (
    antiTurtle &&
    harvesterCount < profile.antiTurtleHarvesters &&
    mobileFighters.length >= 6
  ) {
    return "harvester";
  }

  // Once Red already fields a dominant standing army (>= 18 mobile fighters)
  // OR naturally accumulates 2,500 surplus credits against a turtling opponent,
  // build cross-map Artillery without ever stalling early/mid-game army growth.
  const artilleryCount = totalOf("artillery");
  if (
    antiTurtle &&
    !underSiege &&
    harvesters.length >= profile.antiTurtleHarvesters &&
    towers.length >= 1 &&
    artilleryCount < MAX_AI_ARTILLERY &&
    (mobileFighters.length >= 18 + artilleryCount * 4 ||
      creditsLeft >= DEFINITIONS.artillery.cost)
  ) {
    return "artillery";
  }

  if (profile.fightersPerMedic > 0 && mobileFighters.length >= 4) {
    const medics = totalOf("medic");
    const maxMedics = antiTurtle ? profile.maxMedics + 1 : profile.maxMedics;
    const desiredMedics = Math.min(
      maxMedics,
      Math.floor(mobileFighters.length / profile.fightersPerMedic),
    );
    if (medics < desiredMedics) return "medic";
  }

  // Against defensive towers, Tanks (heavy armor: 50% rifle damage taken,
  // 60 cannon damage dealt) crush Turrets far better than Sentinels.
  const tankRatio = antiTurtle
    ? Math.max(2, profile.fightersPerTank - 1)
    : profile.fightersPerTank;
  const tanks = totalOf("tank");
  if (tanks < Math.floor(mobileFighters.length / tankRatio)) {
    return "tank";
  }

  return "soldier";
}

/**
 * Plans legal HQ unit production and (on Hard) research of every available
 * upgrade. Keeps HQ producing nonstop, starts research early, and protects
 * expensive unit savings (Tank / Harvester / Artillery) from optional spending.
 */
export function planHeadquartersProduction(
  state: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  harvesters: readonly Entity[],
  fighters: readonly Entity[],
  towers: readonly Entity[],
  creditsLeft: number,
  profile: DifficultyProfile,
  turtle?: TurtleAssessment,
  underSiege = false,
  observedAirCount = 0,
): ProductionPlan {
  const commands: GameCommand[] = [];
  const base = { playerId, tick: state.tick };
  // Reserve pending command costs up front: a new unit and a new research this
  // decision both spend from one coherent remainder, so their combined cost
  // never exceeds the bank (which would silently drop the later command at
  // submission). creditsLeft is the caller's view of the bank; availableCredits
  // subtracts what earlier pending commands already reserve.
  let remaining = Math.min(creditsLeft, availableCredits(state, playerId));

  const kind = chooseNextUnit(
    hq,
    harvesters,
    fighters,
    towers,
    profile,
    turtle,
    underSiege,
    remaining,
    observedAirCount,
  );
  // A harvest unit beyond the base count costs more (#278).
  const needCost = productionPrice(state, playerId, kind);
  let queuedUnit = false;
  if (hq.queue.length < profile.maxQueue && remaining >= needCost) {
    commands.push({
      ...base,
      type: "produce",
      headquartersId: hq.id,
      kind,
    });
    remaining -= needCost;
    queuedUnit = true;
  }

  // On Hard, start research once the economy and army are established. Every
  // available upgrade is considered in UPGRADE_KINDS order (Sentinel Weapons
  // first), so upgrades added later are researched with no further change here;
  // researchCheck enforces eligibility. At most one upgrade starts per decision
  // cycle. It spends the post-production remainder; like the original Sentinel
  // Weapons rule, it may also start while the HQ is saving for Artillery
  // (kind === "artillery"), a bounded one-time cost that does not stop ordinary
  // unit production.
  const hqBusy = hq.queue.length > 0 || queuedUnit;
  if (
    profile.useResearch &&
    (hqBusy || kind === "artillery") &&
    harvesters.length >= profile.openingHarvesters &&
    fighters.length >= 6
  ) {
    for (const upgrade of UPGRADE_KINDS) {
      if (
        remaining >= UPGRADES[upgrade].cost &&
        researchCheck(state, playerId, hq.id, upgrade).ok
      ) {
        commands.push({
          ...base,
          type: "research",
          headquartersId: hq.id,
          upgrade,
        });
        remaining -= UPGRADES[upgrade].cost;
        break;
      }
    }
  }

  // Protect savings when HQ is saving for an expensive unit (Tank, Harvester,
  // or Artillery) so optional purchases do not reset the bank.
  const savingForUnit =
    !queuedUnit && hq.queue.length < profile.maxQueue && remaining < needCost;
  const spendableSurplus = savingForUnit ? 0 : remaining;

  return { commands, creditsLeft: spendableSurplus };
}
