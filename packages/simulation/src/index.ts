export {
  objectiveBuildTiles,
  objectiveCaptureTiles,
  objectiveDepositOpenTo,
  objectiveForVantage,
  objectivePhase,
  objectivesEnabled,
  startObjectives,
  terrainClippedTiles,
  updateObjectives,
} from "./systems/objectives";
export { authorizedBuildTiles } from "./buildings/authorization";
export { transferBuilding } from "./systems/capture";
export { ambushCheck, canAmbush } from "./systems/ambush";
export { createGame } from "./create-game";
export {
  canHoldPosition,
  spawnEntity,
  headquarters,
  closestDeposit,
} from "./entities";
export { distance, other, playerSlot } from "./geometry";
export { submitCommand, validateCommand } from "./commands/validation";
export {
  isStimmed,
  stimPrice,
  stimTargets,
  weaponCooldown,
} from "./systems/combat-stim";
export {
  computeLineDeploymentSlots,
  LINE_GROUND_GAP,
  type LineSlotAssignment,
  type LineSlotStatus,
} from "./commands/line-deployment";
export { availableCredits, commandCost } from "./commands/available-credits";
export { sellCheck, sellRefund, sellSummary } from "./commands/sell";
export type { SellSummary } from "./commands/sell";
export {
  productionCheck,
  PRODUCTION_CREDIT_REASON,
  PRODUCTION_CAPACITY_REASON,
} from "./systems/production-queue";
export {
  productionRefund,
  productionDuration,
  productionHasStarted,
} from "./systems/production";
export { harvestUnits, productionPrice } from "./production-price";
export { carriedCreditValue } from "./systems/harvesting";
export {
  relocateEntity,
  spatialIndexFor,
  verifyActiveSpatialIndex,
  withSpatialIndex,
} from "./spatial-index";
export { step } from "./step";
export { IDLE_ASSIST_RADIUS, IDLE_GUARD_LEASH } from "./systems/combat";
export {
  CABLE_CAR_CAPACITY,
  canRideCableCar,
  countCableCarPassengers,
} from "./systems/cable-car";
export { countTransportPassengers } from "./systems/passengers";
export {
  canEnterRepairDepot,
  countRepairDepotOccupants,
  repairDepotAmount,
  repairDepotOf,
} from "./systems/repair-depot";
export { autoTargetable, orderTargetCheck } from "./target-rules";
export { survivedAllWaves } from "./systems/survival";
export {
  createLaboratory,
  LABORATORY_COMMANDS,
  laboratoryResult,
  validateLaboratorySetup,
} from "./laboratory";
export type { LaboratoryResult, LaboratorySide } from "./laboratory";
export {
  createSandbox,
  isSandboxOpponentSetting,
  SANDBOX_CREDITS,
  SANDBOX_OPPONENT_SETTINGS,
  sandboxOpponentActive,
  sandboxOpponentSetting,
} from "./sandbox";
export type { SandboxOptions } from "./sandbox";
export {
  canTarget,
  isAirborne,
  layerOf,
  targetLayerRefusal,
} from "./targeting";
export {
  airstrikeAvailability,
  validScatteredTargets,
} from "./systems/airstrikes";
export {
  stormAvailability,
  stormBeacons,
  stormClocks,
  stormTiles,
} from "./systems/storms";
export {
  camouflageAvailable,
  isCamouflaged,
  isSentinel,
} from "./systems/camouflage";
export { canScatter } from "./systems/scatter";
export {
  activePontoonAt,
  anyPontoonAt,
  playerPontoonCount,
  resolvePontoonCrossing,
  validatePontoonSite,
} from "./systems/pontoons";
export {
  canEnterTrench,
  hasTrench,
  isEntrenched,
  isInfantry,
  trenchReadiness,
  validateTrench,
  validateFillTrench,
} from "./systems/trenches";
export {
  droneAvailability,
  droneBlastCanHit,
  dronesReady,
} from "./systems/drones";
export { reconAvailability, reconSees, validRoute } from "./systems/recon";
export {
  resolveSupplyDrops,
  restoreSupplyDrop,
  supplyDropContest,
  supplyDropKind,
  supplyDropPhase,
} from "./systems/supply-drops";
export type {
  SupplyDropContest,
  SupplyDropKind,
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
export {
  isExplored,
  isVisible,
  revealVision,
  seesTile,
  sightOf,
  visionOf,
} from "./systems/vision";
export {
  captureRate,
  connectedTerritory,
  depositKnownOpenTo,
  depositOpenTo,
  isCoreTile,
  isOwnable,
  startTerritory,
  territoryOwner,
  updateTerritory,
} from "./systems/territory";
export { captureBuildings, isCapturable } from "./systems/capture";
export { siegeStatus, spotted } from "./systems/siege";
export { besideRefinery } from "./systems/infiltration";
export {
  canObserve,
  HIDDEN_SOURCE,
  observe,
  pointExplored,
  pointVisible,
} from "./observation";
export {
  researchCheck,
  researchComplete,
  researchRemaining,
  weaponDamage,
} from "./research";
export { scanActive, scanCheck, scanQueued, scanRemaining } from "./scan";
export { armorArc, shotDamage, type ArmorArc } from "./damage";
export {
  unitUpgradeBonus,
  unitUpgradeCheck,
  unitUpgradeComplete,
  unitUpgradeRemaining,
  unitUpgradeSummary,
  type UnitUpgradeSummary,
} from "./commands/unit-upgrade";
export {
  canStand,
  findPath,
  findPathTo,
  findPathToNearest,
  findRoute,
  findRouteTo,
  mirroredFor,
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
  inVantageBuildRadius,
  isVantageTile,
  maxEffectiveRange,
  tileElevation,
  vantageOwner,
} from "./topography";

export type { DamageObserver } from "./entities";
export { sameBattlefield, battleDistance, tunnelEligible } from "./layers";
export {
  tunnelQuote,
  tunnelReadiness,
  tunnelForEntrance,
  tunnelRefund,
} from "./tunnels/construction";
export { validateTunnelEntry, tunnelOpen } from "./tunnels/transit";
export { protectedTunnel } from "./tunnels/protection";
export { constructionTotal } from "./buildings/construction";
export {
  CROWD_ARRIVAL_DISTANCE,
  HARVESTER_UNSTICK_TICKS,
  move,
  passesThrough,
} from "./systems/movement";
export { isSetUp } from "./systems/combat";
export { FLYER_SPACING } from "./systems/flight";
export { canUnload } from "./systems/passengers";
export {
  garrisonAt,
  garrisonOf,
  countGarrisonOccupants,
} from "./garrisons/state";
export { validateGarrisonEntry, validateGarrisonExit } from "./garrisons/entry";
export { canAttackGarrison } from "./garrisons/combat";

export { extractorClaim, extractorField } from "./systems/extraction";
export {
  smokeActive,
  smokeAvailability,
  validateSmokeScreen,
} from "./systems/smoke";
export { inSmoke, smokeBlocks, smokeBlocksPoint } from "./systems/smoke";
export {
  ironCurtainActive,
  ironCurtainAvailability,
  ironCurtainCovers,
  ironCurtainTicksLeft,
  validateIronCurtain,
} from "./systems/iron-curtain";
