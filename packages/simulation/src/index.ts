export { createGame } from "./create-game";
export { spawnEntity, headquarters, closestDeposit } from "./entities";
export { distance, other } from "./geometry";
export { submitCommand, validateCommand } from "./commands/validation";
export { sellCheck, sellRefund, sellSummary } from "./commands/sell";
export type { SellSummary } from "./commands/sell";
export { productionRefund } from "./systems/production";
export { step } from "./step";
export { autoTargetable, orderTargetCheck } from "./target-rules";
export { survivedAllWaves } from "./systems/survival";
export { canTarget, isAirborne, layerOf } from "./targeting";
export { airstrikeAvailability } from "./systems/airstrikes";
export {
  droneAvailability,
  droneBlastCanHit,
  dronesReady,
} from "./systems/drones";
export {
  resolveSupplyDrops,
  restoreSupplyDrop,
  supplyDropContest,
  supplyDropPhase,
} from "./systems/supply-drops";
export type {
  SupplyDropContest,
  SupplyDropPhase,
} from "./systems/supply-drops";
export { supplyDropSite } from "./supply-drop-site";
export { MAX_WAYPOINTS } from "./orders";
export {
  baseBlastAvailability,
  baseBlastProgress,
  chargingBaseBlasts,
} from "./systems/base-blast";
export { serialize, restore, hashState } from "./serialization";
export { isExplored, revealVision, seesTile } from "./systems/vision";
export { siegeStatus, spotted } from "./systems/siege";
export {
  canObserve,
  HIDDEN_SOURCE,
  observe,
  pointExplored,
} from "./observation";
export {
  researchCheck,
  researchComplete,
  researchRemaining,
  weaponDamage,
} from "./research";
export { scanActive, scanCheck, scanQueued, scanRemaining } from "./scan";
export { shotDamage } from "./damage";
export {
  canStand,
  findPath,
  findPathToNearest,
  navigable,
  nearestWalkable,
  walkable,
} from "./pathfinding";
export { isClearableTile } from "./systems/clearing";
export {
  blockedByStructure,
  footprintCovers,
  isBuilding,
  isGroundUnit,
  isUnit,
  occupiesTile,
  tileOf,
} from "./buildings/occupancy";
export {
  buildCooldownRemaining,
  buildReadiness,
  footprintTiles,
  placementCheck,
  inBuildArea,
  siteCheck,
  underConstruction,
} from "./buildings/placement";
export { reachableWater } from "./buildings/water-body";
export {
  repairCheck,
  repairCooldownRemaining,
  repairPrice,
  repairStep,
} from "./buildings/repair";
export {
  canTraverseElevation,
  controlledVantagePoints,
  effectiveAttackDamage,
  effectiveAttackRange,
  elevationAdjustedSpeed,
  entityElevation,
  hasVantageBonus,
  isVantageTile,
  maxEffectiveRange,
  tileElevation,
  vantageOwner,
} from "./topography";

export type { DamageObserver } from "./entities";
export { HARVESTER_UNSTICK_TICKS, passesThrough } from "./systems/movement";
