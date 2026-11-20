export { createGame } from "./create-game";
export { spawnEntity, headquarters, closestDeposit } from "./entities";
export { distance, other } from "./geometry";
export { submitCommand, validateCommand } from "./commands/validation";
export { sellCheck, sellRefund, sellSummary } from "./commands/sell";
export type { SellSummary } from "./commands/sell";
export {
  productionCheck,
  PRODUCTION_CREDIT_REASON,
  PRODUCTION_CAPACITY_REASON,
} from "./systems/production-queue";
export { productionRefund } from "./systems/production";
export { step } from "./step";
export { airstrikeAvailability } from "./systems/airstrikes";
export { MAX_WAYPOINTS } from "./orders";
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
export { shotDamage } from "./damage";
export { findPath, nearestWalkable, walkable } from "./pathfinding";
export {
  blockedByStructure,
  footprintCovers,
  isBuilding,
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
export {
  repairCheck,
  repairCooldownRemaining,
  repairPrice,
  repairStep,
} from "./buildings/repair";

export type { DamageObserver } from "./entities";
export { HARVESTER_UNSTICK_TICKS, passesThrough } from "./systems/movement";
