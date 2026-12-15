import { TILE, type Difficulty } from "@bac/shared";

/** Radius around headquarters considered home defense / staging territory. */
export const DEFENSE_RADIUS = 6500;

/** Radius around an enemy Harvester used to count nearby guards/defenses. */
export const HARVESTER_GUARD_RADIUS = 7 * TILE;

/** Distance from home headquarters beyond which an idle fighter is considered a field raider. */
export const FIELD_RAIDER_DISTANCE = 10 * TILE;

/** The Normal opponent keeps at most one Tank per this many combat units. */
export const FIGHTERS_PER_TANK = 4;

/** Combat squad size for Hard-mode Harvester/economy raids. */
export const RAID_SQUAD_SIZE = 6;

/** Maximum defensive towers (Turret + Sniper Tower) built near HQ in Hard mode. */
export const MAX_AI_TURRETS = 2;

/** Maximum mines Hard keeps on the enemy's route to its headquarters (of the four allowed). */
export const MAX_AI_MINES = 2;

/** Maximum defensive trenches Hard digs near its headquarters (of the eight allowed). */
export const MAX_AI_TRENCHES = 2;

/** Bulldozers Hard builds to clear a rock blocking its approach (one is enough). */
export const MAX_AI_BULLDOZERS = 1;

/** Maximum cross-map Artillery units Hard builds to break a turtling opponent. */
export const MAX_AI_ARTILLERY = 2;

export interface DifficultyProfile {
  /** Simulation ticks between AI decision cycles. */
  decisionInterval: number;
  /** Initial Harvester count reached before ramping combat production. */
  openingHarvesters: number;
  /** Target number of Harvesters to maintain in an ordinary match. */
  targetHarvesters: number;
  /** Expanded Harvester target when out-macroing a turtling opponent. */
  antiTurtleHarvesters: number;
  /** Maximum items kept in the HQ production queue. */
  maxQueue: number;
  /** Maintain at most one Tank per this many combat units. */
  fightersPerTank: number;
  /** Maintain at most one Medic per this many combat units (0 disables Medics). */
  fightersPerMedic: number;
  /** Maximum concurrent Medics to field. */
  maxMedics: number;
  /** Whether to research legal headquarters upgrades (Sentinel Weapons). */
  useResearch: boolean;
  /** Whether to repair damaged defensive towers. */
  useRepairs: boolean;
  /** Whether to adapt macro & build Artillery against a turtling opponent. */
  useAntiTurtleSiege: boolean;
  /** Whether to synchronize fast infantry/Medics with slower advancing Tanks. */
  syncTankAdvance: boolean;
  /** Whether to scramble home defenders when Red's Harvesters are attacked. */
  defendHarvesters: boolean;
  /** Maximum defensive towers built near headquarters (0 disables towers). */
  maxTurrets: number;
  /** Minimum combat units before placing a defensive tower. */
  minFightersForTurret: number;
  /** Earliest tick for periodic main-army assaults. */
  firstAttackTick: number;
  /** Tick interval between periodic main-army assaults. */
  attackIntervalTicks: number;
  /** Minimum fighters required for a periodic main-army assault. */
  minAttackForce: number;
  /** Squad size for dedicated Harvester/base raids (0 disables raids). */
  raidSquadSize: number;
  /** Mines kept on the enemy's route to headquarters (0 disables mines). */
  maxMines: number;
  /**
   * Minimum combat units before laying a mine. Hard waits for ten: with
   * fewer, sending a Sentinel out cost it matches against Normal in headless
   * trials, and with eight it no longer won the seed-2026 head-to-head in
   * difficulty.test.ts within its 8,000-tick limit (see #443).
   */
  minFightersForMines: number;
  /** Defensive trenches dug near the home headquarters (0 disables trenches). */
  maxTrenches: number;
  /** Minimum combat units before digging a defensive trench. */
  minFightersForTrenches: number;
  /** Bulldozers built to clear a rock blocking the approach (0 disables). */
  maxBulldozers: number;
  /** Whether it gathers and spends camouflage (#600). */
  useCamouflage: boolean;
}

export const DIFFICULTY_PROFILES: Readonly<
  Record<Difficulty, DifficultyProfile>
> = {
  easy: {
    decisionInterval: 40,
    openingHarvesters: 1,
    targetHarvesters: 1,
    antiTurtleHarvesters: 1,
    maxQueue: 1,
    fightersPerTank: 6,
    fightersPerMedic: 0,
    maxMedics: 0,
    useResearch: false,
    useRepairs: false,
    useAntiTurtleSiege: false,
    syncTankAdvance: false,
    defendHarvesters: false,
    maxTurrets: 0,
    minFightersForTurret: 0,
    firstAttackTick: 2400,
    attackIntervalTicks: 800,
    minAttackForce: 4,
    raidSquadSize: 0,
    maxMines: 0,
    minFightersForMines: 0,
    maxTrenches: 0,
    minFightersForTrenches: 0,
    maxBulldozers: 0,
    useCamouflage: false,
  },
  normal: {
    decisionInterval: 20,
    openingHarvesters: 2,
    targetHarvesters: 2,
    antiTurtleHarvesters: 2,
    maxQueue: 2,
    fightersPerTank: FIGHTERS_PER_TANK,
    fightersPerMedic: 0,
    maxMedics: 0,
    useResearch: false,
    useRepairs: false,
    useAntiTurtleSiege: false,
    syncTankAdvance: false,
    defendHarvesters: false,
    maxTurrets: 0,
    minFightersForTurret: 0,
    firstAttackTick: 1800,
    attackIntervalTicks: 600,
    minAttackForce: 4,
    raidSquadSize: 0,
    maxMines: 0,
    minFightersForMines: 0,
    maxTrenches: 0,
    minFightersForTrenches: 0,
    maxBulldozers: 0,
    useCamouflage: false,
  },
  hard: {
    decisionInterval: 10,
    openingHarvesters: 3,
    targetHarvesters: 3,
    antiTurtleHarvesters: 4,
    maxQueue: 2,
    fightersPerTank: 3,
    fightersPerMedic: 5,
    maxMedics: 2,
    useResearch: true,
    useRepairs: true,
    useAntiTurtleSiege: true,
    syncTankAdvance: true,
    defendHarvesters: true,
    maxTurrets: MAX_AI_TURRETS,
    minFightersForTurret: 5,
    firstAttackTick: 1700,
    attackIntervalTicks: 360,
    minAttackForce: 8,
    raidSquadSize: RAID_SQUAD_SIZE,
    maxMines: MAX_AI_MINES,
    minFightersForMines: 10,
    maxTrenches: MAX_AI_TRENCHES,
    minFightersForTrenches: 6,
    maxBulldozers: MAX_AI_BULLDOZERS,
    useCamouflage: true,
  },
};
