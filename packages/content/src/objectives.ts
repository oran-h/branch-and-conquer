import type {
  BuildingKind,
  EntityKind,
  ObjectiveBuildPrivilege,
  ObjectiveSpec,
} from "@bac/shared";
import { DEFINITIONS } from "./units";

/**
 * Strategic Objective Control rules. All rates are integer units per fixed tick
 * (20 TPS) so capture progress stays strictly deterministic.
 */
export interface ObjectiveRules {
  /** Progress required to fully capture a neutral objective (or drain an owned one). */
  captureMax: number;
  /** Progress per tick by number of eligible capturing infantry [0, 1, 2, 3+]. */
  captureRatesByCount: readonly [number, number, number, number];
  /** Ticks an abandoned partial capture holds before decaying/recovering. */
  decayGraceTicks: number;
  /** Progress decayed/recovered per tick after grace expires. */
  decayRate: number;
  /** Core terrain-clipped construction radius around each HQ (tiles). */
  hqBuildRadiusTiles: number;
  /** Classic expansion build radius around Refinery/Extractor/Port when objectives are disabled. */
  expansionAnchorRadiusTiles: number;
}

export const OBJECTIVE_RULES: ObjectiveRules = {
  captureMax: 2000,
  // 20 TPS: 1 inf = 10/tick (10.0s), 2 inf = 15/tick (6.67s), 3+ inf = 20/tick (5.0s cap).
  captureRatesByCount: [0, 10, 15, 20],
  decayGraceTicks: 30, // 1.5s
  decayRate: 5, // 0.5x base rate (20.0s full decay)
  hqBuildRadiusTiles: 8,
  expansionAnchorRadiusTiles: 5,
};

/**
 * Combat infantry are the sole capturing arm, keeping infantry essential across
 * all match phases and rewarding combined-arms escorts and transports.
 */
export const OBJECTIVE_CAPTURER_KINDS: ReadonlySet<EntityKind> = new Set([
  "soldier",
  "shielded-sentinel",
  "scout",
  "machine-gunner",
  "rpg-soldier",
  "grenadier",
  "cryo-trooper",
  "flame-trooper",
]);

/**
 * Ground combat vehicles and Medics can contest and defend objectives alongside
 * combat infantry, but cannot capture neutral or neutralize enemy objectives alone.
 */
export const OBJECTIVE_CONTESTER_KINDS: ReadonlySet<EntityKind> = new Set([
  ...OBJECTIVE_CAPTURER_KINDS,
  "medic",
  "attack-jeep",
  "flak-truck",
  "tank",
  "artillery",
]);

export function canCaptureObjective(kind: EntityKind): boolean {
  return OBJECTIVE_CAPTURER_KINDS.has(kind);
}

export function canContestObjective(kind: EntityKind): boolean {
  return OBJECTIVE_CONTESTER_KINDS.has(kind);
}

const DEFENSIVE_BUILDINGS: ReadonlySet<BuildingKind> = new Set([
  "turret",
  "sniper-tower",
  "iron-dome",
  "wall",
  "observation-tower",
]);

const FORWARD_BUILDINGS: ReadonlySet<BuildingKind> = new Set([
  ...DEFENSIVE_BUILDINGS,
  "repair-depot",
  "refinery",
  "crystal-extractor",
  "tunnel-entrance",
]);

const NAVAL_BUILDINGS: ReadonlySet<BuildingKind> = new Set([
  ...DEFENSIVE_BUILDINGS,
  "port",
]);

/** Whether an objective with `privilege` authorizes placing `kind`. */
export function objectiveAllowsBuilding(
  privilege: ObjectiveBuildPrivilege,
  kind: BuildingKind,
): boolean {
  if (privilege === "none") return false;
  if (privilege === "defensive") return DEFENSIVE_BUILDINGS.has(kind);
  if (privilege === "forward") return FORWARD_BUILDINGS.has(kind);
  return NAVAL_BUILDINGS.has(kind);
}

const positiveInt = (n: number) => Number.isSafeInteger(n) && n > 0;

/** Validates objective rule constants and eligibility sets at content load time. */
export function validateObjectiveRules(rules: ObjectiveRules): void {
  if (!positiveInt(rules.captureMax))
    throw new Error("Objective captureMax must be a positive integer");
  if (!positiveInt(rules.decayRate) || rules.decayRate > rules.captureMax)
    throw new Error(
      "Objective decayRate must be a positive integer <= captureMax",
    );
  if (!Number.isSafeInteger(rules.decayGraceTicks) || rules.decayGraceTicks < 0)
    throw new Error("Objective decayGraceTicks must be a non-negative integer");
  if (
    !positiveInt(rules.hqBuildRadiusTiles) ||
    !positiveInt(rules.expansionAnchorRadiusTiles)
  )
    throw new Error("Objective build radii must be positive integers");
  const [r0, r1, r2, r3] = rules.captureRatesByCount;
  if (r0 !== 0 || !positiveInt(r1) || r2 < r1 || r3 < r2)
    throw new Error("Objective captureRatesByCount must be non-decreasing");
  for (const kind of OBJECTIVE_CAPTURER_KINDS) {
    const def = DEFINITIONS[kind];
    if (
      def.category === "building" ||
      def.layer === "air" ||
      def.domain === "water"
    )
      throw new Error(`${kind} cannot be an objective capturer`);
    if (!OBJECTIVE_CONTESTER_KINDS.has(kind))
      throw new Error(`Capturer ${kind} must also be an objective contester`);
  }
  for (const kind of OBJECTIVE_CONTESTER_KINDS) {
    const def = DEFINITIONS[kind];
    if (
      def.category === "building" ||
      def.layer === "air" ||
      def.domain === "water"
    )
      throw new Error(`${kind} cannot be an objective contester`);
  }
}

/** Validates a battlefield's objective specs for unique IDs and in-bounds anchors. */
export function validateObjectiveSpecs(
  specs: readonly ObjectiveSpec[],
  width: number,
  height: number,
): void {
  const seen = new Set<string>();
  for (const spec of specs) {
    if (!spec.id || seen.has(spec.id))
      throw new Error(`Duplicate or empty objective id: ${spec.id}`);
    seen.add(spec.id);
    if (
      spec.tileX < 0 ||
      spec.tileY < 0 ||
      spec.tileX >= width ||
      spec.tileY >= height
    )
      throw new Error(`Objective ${spec.id} is out of map bounds`);
    if (!positiveInt(spec.captureRadiusTiles))
      throw new Error(`Objective ${spec.id} needs positive captureRadiusTiles`);
    if (
      !Number.isSafeInteger(spec.buildRadiusTiles) ||
      spec.buildRadiusTiles < 0
    )
      throw new Error(`Objective ${spec.id} has invalid buildRadiusTiles`);
  }
}
