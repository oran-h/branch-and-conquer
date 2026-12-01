import { TILE, type EntityKind } from "@bac/shared";
import { DEFINITIONS } from "./units";

/** How much one entity pushes the border, and over how many tiles around it. */
export interface TerritoryPresence {
  weight: number;
  radiusTiles: number;
}

/**
 * Rules for the territory border (#365). Every number is a first guess to be
 * tuned with the corridor experiment (`pnpm experiment:territory`).
 */
export interface TerritoryRules {
  /** Territory is updated on ticks that are a multiple of this. */
  updateIntervalTicks: number;
  /** Each player starts owning the tiles within this distance of its HQ. */
  startRadiusTiles: number;
  /** Tiles within this distance of an HQ never change owner. */
  coreRadiusTiles: number;
  /** Capture progress added per update on the midline. */
  baseRate: number;
  /** Capture progress added per update at least, deep in enemy ground. */
  minRate: number;
  /** Progress removed per update when no stronger challenger is present. */
  decayRate: number;
  /** Progress that turns a neutral tile. */
  neutralThreshold: number;
  /** Progress that turns an enemy tile. */
  enemyThreshold: number;
  /**
   * 0..100: how much capture speed depends on the tile's relative distance
   * to both headquarters. 0 ignores distance; 100 doubles the speed next to
   * your own HQ and brings it to `minRate` next to the enemy's.
   */
  distanceStrength: number;
  /**
   * Whether a Harvester may not harvest a deposit on enemy territory. Always
   * true in play; experiments switch it off to measure its effect (#365).
   */
  restrictEnemyDeposits: boolean;
  /** Kinds that push the border. Flyers, ships and work units never do. */
  presence: Partial<Record<EntityKind, TerritoryPresence>>;
}

const INFANTRY: TerritoryPresence = { weight: 1, radiusTiles: 3 };
const VEHICLE: TerritoryPresence = { weight: 2, radiusTiles: 3 };
const DEFENSE: TerritoryPresence = { weight: 4, radiusTiles: 2 };

export const TERRITORY: TerritoryRules = {
  updateIntervalTicks: 10,
  startRadiusTiles: 8,
  coreRadiusTiles: 4,
  baseRate: 100,
  minRate: 10,
  decayRate: 200,
  neutralThreshold: 200,
  enemyThreshold: 800,
  distanceStrength: 100,
  restrictEnemyDeposits: true,
  presence: {
    soldier: INFANTRY,
    scout: INFANTRY,
    "shielded-sentinel": INFANTRY,
    grenadier: INFANTRY,
    "cryo-trooper": INFANTRY,
    "flame-trooper": INFANTRY,
    "rpg-soldier": INFANTRY,
    "attack-dog": INFANTRY,
    // A foot soldier like the rest, though unarmed (#142).
    engineer: INFANTRY,
    // Unarmed too, and on foot (#830).
    thief: INFANTRY,
    medic: INFANTRY,
    "machine-gunner": INFANTRY,
    tank: VEHICLE,
    "attack-jeep": VEHICLE,
    artillery: VEHICLE,
    "flak-truck": VEHICLE,
    headquarters: { weight: 4, radiusTiles: 3 },
    turret: DEFENSE,
    "iron-dome": DEFENSE,
    "sniper-tower": DEFENSE,
    port: DEFENSE,
    refinery: DEFENSE,
    "observation-tower": DEFENSE,
    "repair-depot": DEFENSE,
    "crystal-extractor": DEFENSE,
    // A passive segment has a weaker, shorter presence than a defense.
    wall: { weight: 1, radiusTiles: 1 },
    "tunnel-entrance": DEFENSE,
    "storm-beacon": DEFENSE,
  },
};

const positive = (n: number) => Number.isSafeInteger(n) && n > 0;

/**
 * Work units never push the border: Harvesters, the Bulldozer (#267) and
 * the Troop Transport (#392) do not fight, so they cannot take ground for
 * free.
 */
export const WORKER_BEHAVIORS: readonly string[] = [
  "harvest",
  "clear",
  "bridge",
  "transport",
];

/** Throws when the rules are inconsistent or let a flyer, ship or harvester count. */
export function validateTerritory(rules: TerritoryRules): void {
  const counts = [
    rules.updateIntervalTicks,
    rules.startRadiusTiles,
    rules.coreRadiusTiles,
    rules.baseRate,
    rules.minRate,
    rules.decayRate,
    rules.neutralThreshold,
    rules.enemyThreshold,
  ];
  if (!counts.every(positive))
    throw new Error("Territory rules need positive whole numbers");
  if (
    !Number.isSafeInteger(rules.distanceStrength) ||
    rules.distanceStrength < 0 ||
    rules.distanceStrength > 100
  )
    throw new Error("Territory distanceStrength must be 0..100");
  if (typeof rules.restrictEnemyDeposits !== "boolean")
    throw new Error("Territory restrictEnemyDeposits must be true or false");
  if (rules.coreRadiusTiles >= rules.startRadiusTiles)
    throw new Error("The territory core must lie inside the start radius");
  if (rules.neutralThreshold > rules.enemyThreshold)
    throw new Error(
      "A neutral tile cannot be harder to take than an enemy one",
    );
  if (rules.minRate > rules.baseRate)
    throw new Error("Territory minRate cannot exceed baseRate");
  for (const [kind, presence] of Object.entries(rules.presence)) {
    const definition = DEFINITIONS[kind as EntityKind];
    if (
      definition.layer === "air" ||
      definition.domain === "water" ||
      WORKER_BEHAVIORS.includes(definition.behavior)
    )
      throw new Error(`${kind} cannot push the territory border`);
    if (
      !presence ||
      !positive(presence.weight) ||
      !positive(presence.radiusTiles)
    )
      throw new Error(`Invalid territory presence for ${kind}`);
    // Presence must stay within the piece's own sight, so every tile a player
    // takes is one it sees: territory then reveals nothing hidden (#365).
    if (presence.radiusTiles * TILE > definition.vision)
      throw new Error(`${kind} would push the border beyond its sight`);
  }
}
