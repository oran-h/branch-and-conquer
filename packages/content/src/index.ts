import { DEFINITIONS } from "./units";
import { validateDefinitions, validateTargetRules } from "./validation";
import { TARGET_RULES } from "./targets";
import { TERRITORY, validateTerritory } from "./territory";
import { OBJECTIVE_RULES, validateObjectiveRules } from "./objectives";
import { REPAIR_STATIONS, validateRepairStations } from "./repair-stations";
import { createBattlefield } from "./maps/verdant-divide";
import { BATTLEFIELDS } from "./maps";
import {
  SUPPLY_SITES,
  validateSupplyCentre,
  validateSupplySites,
} from "./maps/supply-sites";
validateDefinitions(DEFINITIONS);
validateTargetRules(DEFINITIONS, TARGET_RULES);
validateTerritory(TERRITORY);
validateObjectiveRules(OBJECTIVE_RULES);
validateRepairStations(DEFINITIONS, REPAIR_STATIONS);
for (const [id, sites] of Object.entries(SUPPLY_SITES)) {
  const map = BATTLEFIELDS[id as keyof typeof BATTLEFIELDS].create();
  validateSupplySites(map, sites.region, sites.headquarters);
  validateSupplyCentre(sites.region, sites.centre);
}
export { DEFINITIONS };
export * from "./naval";
export {
  ANTI_TANK_DRONE_IMPACT_FRACTION,
  DRONE_INFANTRY_IMPACT,
  isDroneTarget,
  isInfantry,
} from "./units/anti-tank-drone";
export {
  UNIT_KINDS,
  canAttack,
  canMove,
  cargoCapacity,
  domainOf,
  hasWeapon,
  isHarvester,
  isUnitKind,
  producerKindOf,
} from "./units";
export { THIEF_STEAL_CAP, THIEF_STEAL_PERCENT, thiefTake } from "./units/thief";
export { validateDefinitions, validateTargetRules };
export { tileCenter } from "./coordinates";
export { createBattlefield };
export {
  createRandomBattlefield,
  RANDOM_MAP_VERSION,
  verifyRandomBattlefield,
} from "./maps/random-map";
export {
  TERRAIN_OPEN,
  TERRAIN_ROCK,
  TERRAIN_WATER,
  TERRAIN_BRIDGE,
  TERRAIN_FOREST,
} from "./maps/terrain";
export { COPPER_MESA } from "./maps/copper-spring";
export { BATTLEFIELDS, DEFAULT_BATTLEFIELD, isBattlefieldId } from "./maps";
export { createAlpineSpring } from "./maps/alpine-spring";
export * from "./maps/supply-sites";
export * from "./objectives";
export {
  TERRAIN_RAMP,
  ELEVATION_VALLEY,
  ELEVATION_PLAIN,
  ELEVATION_HIGH_GROUND,
} from "@bac/shared";
export * from "./rules";
export { harvestPrice } from "./harvester-price";
export * from "./airstrikes";
export * from "./storm";
export * from "./smoke";
export * from "./iron-curtain";
export * from "./weather";
export * from "./crippled";
export * from "./scan";
export * from "./base-blast";
export * from "./drones";
export * from "./recon";
export * from "./buildings";
export * from "./healing";
export * from "./pontoons";
export * from "./repair-stations";
export * from "./tunnels";
export * from "./targets";
export * from "./rally-categories";
export * from "./scatter";
export * from "./upgrades";
export * from "./combat-stim";
export * from "./unit-upgrades";
export * from "./damage";
export * from "./survival";
export * from "./laboratory";
export * from "./supply-drops";
export * from "./ambush";
export * from "./openings";
export * from "./territory";
export * from "./garrisons";

export {
  FREEZE_TICKS,
  FREEZE_IMMUNITY_TICKS,
  FREEZE_COOLDOWN_TICKS,
  FREEZE_FLIGHT_TICKS,
  FREEZE_RANGE,
} from "./units/cryo-trooper";

export {
  FLAME_HALF_ANGLE,
  FLAME_BURN_TICKS,
  FLAME_BURN_INTERVAL,
  FLAME_BURN_DAMAGE,
} from "./units/flame-trooper";
export { REPAIR_DEPOT } from "./units/repair-depot";
