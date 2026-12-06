import type { TargetRule } from "./targets";
import { TILE, type EntityKind, type UnitDefinition } from "@bac/shared";
import { ARMOR_CLASSES, DAMAGE_PERCENT, WEAPON_CLASSES } from "./damage";
import { HARVEST_AMOUNT } from "./rules";
import type { SplashProfile } from "./splash";

/** A blast needs a positive whole radius and a weapon to fire it. */
export function validateSplash(
  definitions: Record<EntityKind, UnitDefinition>,
  splash: Partial<Record<EntityKind, SplashProfile>>,
): void {
  for (const [kind, profile] of Object.entries(splash)) {
    const radius = profile?.radius;
    if (typeof radius !== "number" || !Number.isInteger(radius) || radius <= 0)
      throw new Error(`Invalid ${kind} splash: expected a positive integer`);
    if (!(kind in definitions) || !definitions[kind as EntityKind].weapon)
      throw new Error(`Invalid ${kind} splash: the kind has no weapon`);
  }
}

/** The farthest a point can be from the centre of the tile it stands on. */
const HALF_TILE_DIAGONAL = Math.ceil((TILE * Math.SQRT2) / 2);

export function validateDefinitions(
  definitions: Record<EntityKind, UnitDefinition>,
  table: typeof DAMAGE_PERCENT = DAMAGE_PERCENT,
): void {
  // A target is observed when the tile it stands on is explored, and a
  // weapon reaches a target's edge. A unit can stand anywhere on its tile, up
  // to half a tile's diagonal from the tile's centre, so sight of at least
  // range + the largest unit radius + that half diagonal always covers it.
  const largestUnit = Math.max(
    0,
    ...Object.values(definitions)
      .filter((d) => d.category === "unit")
      .map((d) => d.radius),
  );
  validateDamageTable(table);
  for (const [kind, definition] of Object.entries(definitions)) {
    for (const key of [
      "health",
      "cost",
      "buildTicks",
      "radius",
      "vision",
      "shield",
    ] as const) {
      const value = definition[key];
      if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < 0 ||
        !Number.isInteger(value)
      ) {
        throw new Error(
          `Invalid ${kind}.${key}: expected a nonnegative integer`,
        );
      }
    }
    if (
      !definition.name ||
      !definition.description ||
      definition.health <= 0 ||
      definition.radius <= 0 ||
      !["unit", "building"].includes(definition.category) ||
      ![
        "combat",
        "scout",
        "harvest",
        "stationary",
        "defense",
        "beacon",
        "clear",
        "bridge",
        "intercept",
        "transport",
        "extract",
        "capture",
        "infiltrate",
      ].includes(definition.behavior)
    )
      throw new Error(`Invalid ${kind} definition`);
    const { movement, weapon } = definition;
    if (
      (definition.category === "unit" &&
        (!movement ||
          !positiveInteger(movement.speed) ||
          definition.buildTicks <= 0)) ||
      (definition.category === "building" && movement !== undefined)
    )
      throw new Error(`Invalid ${kind} movement/production`);
    if (
      definition.behavior === "scout" &&
      (definition.category !== "unit" || weapon !== undefined)
    )
      throw new Error(`Invalid ${kind} scout`);
    if (
      definition.behavior === "defense" &&
      (definition.category !== "building" ||
        !weapon ||
        definition.buildTicks <= 0)
    )
      throw new Error(`Invalid ${kind} defense`);
    if (
      definition.behavior === "beacon" &&
      (definition.category !== "building" ||
        weapon !== undefined ||
        definition.buildTicks <= 0)
    )
      throw new Error(`Invalid ${kind} beacon`);
    if (
      (definition.behavior === "combat" && !weapon) ||
      (weapon !== undefined &&
        (!weapon ||
          !(WEAPON_CLASSES as readonly unknown[]).includes(weapon.class) ||
          !positiveInteger(weapon.damage) ||
          !positiveInteger(weapon.cooldown) ||
          !positiveInteger(weapon.range)))
    )
      throw new Error(`Invalid ${kind} weapon`);
    if (
      weapon?.burst &&
      (!positiveInteger(weapon.burst.shots) ||
        weapon.burst.shots < 2 ||
        !positiveInteger(weapon.burst.interval))
    )
      throw new Error(`Invalid ${kind} weapon burst`);
    if (!(ARMOR_CLASSES as readonly unknown[]).includes(definition.armor))
      throw new Error(`Invalid ${kind}.armor: expected a known armor class`);
    const layers = ["ground", "air"];
    if (definition.layer !== undefined && !layers.includes(definition.layer))
      throw new Error(`Invalid ${kind}.layer`);
    if (definition.layer === "air" && definition.category !== "unit")
      throw new Error(`Invalid ${kind} layer: only units can fly`);
    if (
      definition.targets !== undefined &&
      (!Array.isArray(definition.targets) ||
        new Set(definition.targets).size !== definition.targets.length ||
        definition.targets.some((layer) => !layers.includes(layer)) ||
        (weapon && definition.targets.length === 0))
    )
      throw new Error(`Invalid ${kind}.targets`);
    // Optional rules of the Attack Helicopter (#328): each value a positive
    // integer, a splash share at most 100%, and only on a weapon.
    const { splash, crash } = definition;
    if (
      splash !== undefined &&
      (!weapon ||
        !positiveInteger(splash.percent) ||
        splash.percent > 100 ||
        !positiveInteger(splash.tileRadius) ||
        !positiveInteger(splash.maxTargets))
    )
      throw new Error(`Invalid ${kind}.splash`);
    if (
      crash !== undefined &&
      (definition.category !== "unit" ||
        !positiveInteger(crash.ticks) ||
        !positiveInteger(crash.damage) ||
        !positiveInteger(crash.tileRadius))
    )
      throw new Error(`Invalid ${kind}.crash`);
    const air = definition.airDamagePercent;
    if (
      air !== undefined &&
      (!positiveInteger(air) ||
        air > 100 ||
        !weapon ||
        !(definition.targets ?? layers).includes("air"))
    )
      throw new Error(`Invalid ${kind}.airDamagePercent`);
    if (
      definition.prioritizesAirThreats !== undefined &&
      (typeof definition.prioritizesAirThreats !== "boolean" ||
        !weapon ||
        !(definition.targets ?? layers).includes("air"))
    )
      throw new Error(`Invalid ${kind}.prioritizesAirThreats`);
    // The UAV's rules (#589): only a flyer flies high, only an air-capable
    // weapon reaches it, and a munitions load is a positive whole count.
    if (
      definition.highAltitude !== undefined &&
      (typeof definition.highAltitude !== "boolean" ||
        definition.layer !== "air")
    )
      throw new Error(`Invalid ${kind}.highAltitude`);
    if (
      definition.reachesHighAltitude !== undefined &&
      (typeof definition.reachesHighAltitude !== "boolean" ||
        !weapon ||
        !(definition.targets ?? layers).includes("air"))
    )
      throw new Error(`Invalid ${kind}.reachesHighAltitude`);
    // Directional armor (#633): whole positive percentages, on a mobile
    // ground unit, since its chassis heading comes from its movement.
    if (
      definition.directionalArmor !== undefined &&
      (definition.category !== "unit" ||
        definition.movement === undefined ||
        definition.layer === "air" ||
        !positiveInteger(definition.directionalArmor.front) ||
        !positiveInteger(definition.directionalArmor.side) ||
        !positiveInteger(definition.directionalArmor.rear))
    )
      throw new Error(`Invalid ${kind}.directionalArmor`);
    // The Engineer (#142) and the Thief (#830): only an unarmed ground
    // unit captures buildings or infiltrates them.
    if (
      (definition.behavior === "capture" ||
        definition.behavior === "infiltrate") &&
      (definition.category !== "unit" ||
        weapon ||
        definition.layer === "air" ||
        definition.movement === undefined)
    )
      throw new Error(`Invalid ${kind}.behavior`);
    // Ground transports are unarmed. Surface combat ships may carry a
    // landing party; capacity remains an explicit positive whole count.
    if (
      definition.behavior === "transport" &&
      definition.transport === undefined
    )
      throw new Error(`Invalid ${kind}.transport`);
    if (
      definition.transport !== undefined &&
      (definition.category !== "unit" ||
        (definition.behavior !== "transport" &&
          !(
            definition.behavior === "combat" && definition.domain === "water"
          )) ||
        (weapon !== undefined &&
          !(
            definition.behavior === "combat" && definition.domain === "water"
          )) ||
        definition.layer === "air" ||
        !positiveInteger(definition.transport.capacity))
    )
      throw new Error(`Invalid ${kind}.transport`);
    // A pin (#423): only a weapon that hits ground units can pin, for whole
    // positive tick counts.
    if (
      definition.pin !== undefined &&
      (definition.category !== "unit" ||
        definition.weapon === undefined ||
        definition.weapon.damage <= 0 ||
        !(definition.targets ?? layers).includes("ground") ||
        !positiveInteger(definition.pin.ticks) ||
        !positiveInteger(definition.pin.immunityTicks))
    )
      throw new Error(`Invalid ${kind}.pin`);
    // A construction sight (#351) only on a building, shorter than its
    // finished sight.
    if (
      definition.constructionVision !== undefined &&
      (definition.category !== "building" ||
        !positiveInteger(definition.constructionVision) ||
        definition.constructionVision >= definition.vision)
    )
      throw new Error(`Invalid ${kind}.constructionVision`);
    // A Crystal Extractor's rules (#350): only an extractor mines by
    // itself, a whole load at whole intervals, from a building.
    if (
      (definition.behavior === "extract") !==
      (definition.extractor !== undefined)
    )
      throw new Error(`Invalid ${kind}.extractor`);
    if (
      definition.extractor !== undefined &&
      (definition.category !== "building" ||
        weapon !== undefined ||
        !positiveInteger(definition.extractor.amount) ||
        !positiveInteger(definition.extractor.intervalTicks) ||
        !positiveInteger(definition.extractor.rangeTiles))
    )
      throw new Error(`Invalid ${kind}.extractor`);
    const load = definition.munitions;
    if (
      load !== undefined &&
      (definition.category !== "unit" ||
        !weapon ||
        !positiveInteger(load.load) ||
        !positiveInteger(load.rearmTicks))
    )
      throw new Error(`Invalid ${kind}.munitions`);
    if (
      definition.evadesAirstrikes !== undefined &&
      typeof definition.evadesAirstrikes !== "boolean"
    )
      throw new Error(`Invalid ${kind}.evadesAirstrikes`);
    if (definition.vision < 1)
      throw new Error(`Invalid ${kind}.vision: expected a positive sight`);
    const sight = (weapon?.range ?? 0) + largestUnit + HALF_TILE_DIAGONAL;
    if (
      definition.needsSpotter !== undefined &&
      (typeof definition.needsSpotter !== "boolean" || !weapon)
    )
      throw new Error(`Invalid ${kind}.needsSpotter`);
    if (weapon && !definition.needsSpotter && definition.vision < sight)
      throw new Error(
        `Invalid ${kind}.vision: must see any unit its weapon can reach`,
      );
    validateCargo(kind, definition);
    if (
      definition.setupTicks !== undefined &&
      (!Number.isSafeInteger(definition.setupTicks) ||
        definition.setupTicks < 1 ||
        !weapon)
    )
      throw new Error(
        `Invalid ${kind}.setupTicks: expected a positive integer on a weapon`,
      );
  }
}

/** Target rules need a weapon, a reason, and automatic targets the unit may also be ordered to attack. */
export function validateTargetRules(
  definitions: Record<EntityKind, UnitDefinition>,
  rules: Partial<Record<EntityKind, TargetRule>>,
): void {
  for (const [kind, rule] of Object.entries(rules)) {
    if (!rule) continue;
    if (!(kind in definitions) || !definitions[kind as EntityKind].weapon)
      throw new Error(`Invalid ${kind} target rule: the kind has no weapon`);
    if (
      !rule.reason ||
      !rule.ordered.length ||
      rule.automatic.some((target) => !rule.ordered.includes(target))
    )
      throw new Error(`Invalid ${kind} target rule`);
  }
}

/** Every weapon and armor pair needs a positive integer percentage. */
function validateDamageTable(table: typeof DAMAGE_PERCENT): void {
  for (const weapon of WEAPON_CLASSES)
    for (const armor of ARMOR_CLASSES) {
      const percent: unknown = table[weapon]?.[armor];
      if (
        typeof percent !== "number" ||
        !Number.isSafeInteger(percent) ||
        percent <= 0
      )
        throw new Error(
          `Invalid damage percent for ${weapon} against ${armor}: expected a positive integer`,
        );
    }
}

function positiveInteger(value: unknown): boolean {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/**
 * Only a harvesting unit carries cargo, in whole loads of HARVEST_AMOUNT, so
 * a full Harvester always holds exactly its capacity.
 */
function validateCargo(kind: string, definition: UnitDefinition): void {
  const capacity = definition.cargoCapacity;
  if (capacity === undefined) return;
  if (definition.behavior !== "harvest")
    throw new Error(
      `Invalid ${kind}.cargoCapacity: only harvesters carry cargo`,
    );
  if (
    !Number.isSafeInteger(capacity) ||
    capacity <= 0 ||
    capacity % HARVEST_AMOUNT !== 0
  )
    throw new Error(
      `Invalid ${kind}.cargoCapacity: expected a positive multiple of ${HARVEST_AMOUNT}`,
    );
}
