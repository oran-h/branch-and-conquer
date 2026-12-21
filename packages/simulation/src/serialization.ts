import { RETURN_TO_POST_MAX_TICKS } from "./systems/combat";
import { restoreFreezeShots } from "./systems/freeze-shot";
import { FLAME_BURN_TICKS, OBJECTIVE_RULES } from "@bac/content";
import { validScatteredTargets } from "./systems/airstrikes";
import {
  DEFAULT_DIFFICULTY,
  ELEVATION_VALLEY,
  ELEVATION_PLAIN,
  ELEVATION_HIGH_GROUND,
  TERRAIN_SPARSE_FOREST,
  TERRAIN_MUD,
  TILE,
  isDifficulty,
  isOpeningKind,
  isSniperTargetPriority,
  type Entity,
  type GameState,
  type Point,
} from "@bac/shared";
import { storedTrenchSiteCheck } from "./systems/trenches";
import { camouflageStateValid } from "./systems/camouflage";
import { uavStateValid } from "./systems/uav";
import { scoutNavigationValid } from "./systems/scout";
import { MAX_WAYPOINTS } from "./orders";
import { revealVision, unexplored } from "./systems/vision";
import {
  depositMemory,
  rememberObjectives,
  rememberTerritory,
} from "./systems/sight-memory";
import { startTerritory } from "./systems/territory";
import {
  BASE_PRICE_HARVESTERS,
  CAMOUFLAGE_STOCK_LIMIT,
  DEFINITIONS,
  airstrikeDuration,
  HARVESTER_PRICE_STEP,
  STORM_CHARGE_TICKS,
  SMOKE_SCREEN_COOLDOWN_TICKS,
  IRON_CURTAIN_COOLDOWN_TICKS,
  STORM_WARNING_TICKS,
  crystalCreditValue,
  isBattlefieldId,
  isDepositTier,
  isHarvester,
  isUnitKind,
  availableInMode,
  producerSupports,
  MINE_LIMIT,
  POPULATION_LIMIT,
  TERRITORY,
  TRENCH_LIMIT,
} from "@bac/content";
import { restoreTunnels } from "./tunnels/snapshots";
import { restoreFortification } from "./systems/fortification";
import { restoreResearch } from "./research";
import { restoreUnitUpgrades } from "./commands/unit-upgrade";
import { restoreCableCar } from "./systems/cable-car";
import { restoreTransports } from "./systems/passengers";
import { repairBayOccupants, restoreRepairBays } from "./systems/repair-depot";
import { ironCurtainActive } from "./systems/iron-curtain";
import { restoreRallyOverrides } from "./commands/rally";
import { restorePins } from "./systems/pin";
import { restoreGarrisons } from "./garrisons/snapshots";
import { garrisonOccupants } from "./garrisons/state";
import { restoreExtractorClaims } from "./systems/extraction";
import { restoreBaseBlasts } from "./systems/base-blast";
import { restoreDrones } from "./systems/drones";
import { restoreAmbushes } from "./systems/ambush";
import { restorePontoons } from "./systems/pontoons-snapshot";
import { restoreScan } from "./scan";
import { restoreNaval } from "./naval";
import { restoreRecons } from "./systems/recon";
import { restoreSurvival } from "./systems/survival";
import { restoreLaboratory } from "./laboratory";
import { restoreSandbox } from "./sandbox";
import { restoreSupplyDrop } from "./systems/supply-drops";
import { restoreWrecks } from "./systems/crashes";
import { inVantageBuildRadius } from "./topography";

export function serialize(state: GameState): string {
  return JSON.stringify(state);
}

const validProductionId = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/** Migrate wholly legacy queues and reject IDs that could alias another item. */
function restoreProductionIds(state: GameState): void {
  const legacy = !Object.hasOwn(state, "nextProductionId");
  const invalid = () => new Error("Invalid production identity in snapshot");
  if (legacy) state.nextProductionId = 1;
  else if (!validProductionId(state.nextProductionId)) throw invalid();

  const seen = new Set<number>();
  for (const entity of state.entities) {
    if (!Array.isArray(entity.queue)) throw invalid();
    for (const item of entity.queue) {
      if (!item || typeof item !== "object") throw invalid();
      if (
        Object.hasOwn(item, "started") &&
        (typeof item.started !== "boolean" ||
          (!item.started && item.remaining !== item.total))
      )
        throw new Error("Invalid production start state in snapshot");
      if (legacy) {
        if (Object.hasOwn(item, "id")) throw invalid();
        item.id = state.nextProductionId++;
      } else if (
        !validProductionId(item.id) ||
        item.id >= state.nextProductionId ||
        seen.has(item.id)
      )
        throw invalid();
      seen.add(item.id);
    }
  }

  for (const command of state.commands) {
    if (command?.type !== "cancel" || !Object.hasOwn(command, "productionId"))
      continue;
    // Cancellations can legitimately refer to an already completed item, but
    // must never refer to an ID that could be assigned to a future item.
    const id = command.productionId;
    if (legacy || !validProductionId(id) || id >= state.nextProductionId)
      throw invalid();
  }
}

const safeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value);

/** Remembered buildings and crystal amounts are well-formed (#358). */
function validMemory(state: GameState): boolean {
  const pairs = (value: unknown) =>
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((list) => Array.isArray(list));
  if (!pairs(state.rememberedBuildings) || !pairs(state.rememberedDeposits))
    return false;
  return (
    state.rememberedBuildings.every((list, viewer) =>
      list.every(
        (b) =>
          !!b &&
          safeInteger(b.id) &&
          safeInteger(b.x) &&
          safeInteger(b.y) &&
          (b.owner === 0 || b.owner === 1) &&
          b.owner !== viewer &&
          Object.hasOwn(DEFINITIONS, b.kind) &&
          DEFINITIONS[b.kind].category === "building",
      ),
    ) &&
    state.rememberedDeposits.every((list) =>
      list.every(
        (d) =>
          !!d && safeInteger(d.id) && safeInteger(d.amount) && d.amount >= 0,
      ),
    )
  );
}

function isWorldPoint(point: unknown, map: GameState["map"]): point is Point {
  if (typeof point !== "object" || point === null || Array.isArray(point))
    return false;
  const { x, y } = point as Partial<Point>;
  return (
    typeof x === "number" &&
    Number.isSafeInteger(x) &&
    x >= 0 &&
    x < map.width * TILE &&
    typeof y === "number" &&
    Number.isSafeInteger(y) &&
    y >= 0 &&
    y < map.height * TILE
  );
}

/** Older snapshots stored movement and weapon fields on every entity. */
function restoreCapabilities(entity: Entity, map: GameState["map"]): void {
  const stored = entity as Entity & {
    path?: Point[];
    pathGoal?: string;
    blockedTicks?: number;
    nextAttack?: number;
  };
  const definition = DEFINITIONS[entity.kind];

  if (
    definition.movement &&
    !Object.hasOwn(entity, "movement") &&
    stored.path !== undefined &&
    stored.pathGoal !== undefined &&
    stored.blockedTicks !== undefined
  )
    entity.movement = {
      path: stored.path,
      pathGoal: stored.pathGoal,
      blockedTicks: stored.blockedTicks,
    };
  if (
    definition.weapon &&
    !Object.hasOwn(entity, "weapon") &&
    stored.nextAttack !== undefined
  )
    entity.weapon = { nextAttack: stored.nextAttack };

  if (
    definition.movement
      ? !entity.movement ||
        !Array.isArray(entity.movement.path) ||
        typeof entity.movement.pathGoal !== "string" ||
        !Number.isSafeInteger(entity.movement.blockedTicks) ||
        entity.movement.blockedTicks < 0
      : entity.movement !== undefined
  )
    throw new Error(
      `Invalid movement state for entity ${entity.id} (${entity.kind})`,
    );
  if (entity.movement) {
    const index = entity.movement.path.findIndex(
      (point) => !isWorldPoint(point, map),
    );
    if (index !== -1)
      throw new Error(
        `Invalid movement state for entity ${entity.id} (${entity.kind}): path[${index}] must be an integer point inside the map`,
      );
  }
  if (
    definition.weapon
      ? !entity.weapon ||
        !Number.isSafeInteger(entity.weapon.nextAttack) ||
        entity.weapon.nextAttack < 0
      : entity.weapon !== undefined
  )
    throw new Error(
      `Invalid weapon state for entity ${entity.id} (${entity.kind}): unexpected weapon or invalid reload tick`,
    );

  const burstShotsFired = entity.weapon?.burstShotsFired;
  if (
    burstShotsFired !== undefined &&
    (!definition.weapon?.burst ||
      !Number.isSafeInteger(burstShotsFired) ||
      burstShotsFired < 1 ||
      burstShotsFired >= definition.weapon.burst.shots)
  )
    throw new Error(
      `Invalid burst state for entity ${entity.id} (${entity.kind})`,
    );

  delete stored.path;
  delete stored.pathGoal;
  delete stored.blockedTicks;
  delete stored.nextAttack;
}

/**
 * Salvage piles (#136) are the only deposits a match adds to its map. A pile
 * must be marked exactly `true`, hold a positive whole amount, lie on the map
 * and carry an id that the entity counter has already issued and that no other
 * deposit uses, so a harvest order can never mean two deposits and a later
 * `nextId++` can never issue the same id again. Crystal fields are unchanged.
 */
function restoreSalvagePiles(state: GameState): void {
  const deposits: unknown = state.map.deposits;
  if (!Array.isArray(deposits)) throw new Error("Invalid salvage pile");
  for (const deposit of state.map.deposits) {
    if (!deposit || typeof deposit !== "object")
      throw new Error("Invalid salvage pile");
    if (!Object.hasOwn(deposit, "salvage")) continue;
    if (
      deposit.salvage !== true ||
      !Number.isSafeInteger(deposit.amount) ||
      deposit.amount <= 0 ||
      !Number.isSafeInteger(state.nextId) ||
      !Number.isSafeInteger(deposit.id) ||
      deposit.id <= 0 ||
      deposit.id >= state.nextId ||
      state.map.deposits.filter((d) => d.id === deposit.id).length !== 1 ||
      !Number.isFinite(deposit.x) ||
      !Number.isFinite(deposit.y) ||
      deposit.x < 0 ||
      deposit.y < 0 ||
      deposit.x >= state.map.width * TILE ||
      deposit.y >= state.map.height * TILE
    )
      throw new Error("Invalid salvage pile");
  }
}

/**
 * Snapshots made before #278 store no price: every item was charged its base
 * cost then. A present price must be one the rules could have charged.
 */
function restoreProductionPrices(state: GameState): void {
  const items = state.entities.flatMap((entity) => entity.queue);
  const priced = items.filter((item) => Object.hasOwn(item, "price")).length;
  const invalid = () => new Error("Invalid production price in snapshot");
  if (priced > 0 && priced < items.length) throw invalid();
  for (const item of items) {
    if (!isUnitKind(item.kind))
      throw new Error("Invalid production kind in snapshot");
    const cost = DEFINITIONS[item.kind].cost;
    if (priced === 0) {
      item.price = cost;
      continue;
    }
    const surcharge = item.price - cost;
    if (
      !Number.isSafeInteger(item.price) ||
      surcharge < 0 ||
      (isHarvester(item.kind)
        ? surcharge % HARVESTER_PRICE_STEP !== 0 ||
          // At most POPULATION_LIMIT - 1 harvest units exist before an order.
          surcharge / HARVESTER_PRICE_STEP >
            POPULATION_LIMIT - BASE_PRICE_HARVESTERS
        : surcharge !== 0)
    )
      throw invalid();
  }
}

const MAX_SNAPSHOT_CHARS = 3_000_000;
const MAX_SNAPSHOT_ENTITIES = 2_000;

export function restore(snapshot: string): GameState {
  if (typeof snapshot !== "string" || snapshot.length > MAX_SNAPSHOT_CHARS)
    throw new Error("Unsupported or invalid snapshot");
  const state = JSON.parse(snapshot) as GameState;
  if (
    !state ||
    typeof state !== "object" ||
    state.version !== 1 ||
    !Array.isArray(state.players) ||
    state.players.length !== 2 ||
    !Array.isArray(state.entities) ||
    state.entities.length > MAX_SNAPSHOT_ENTITIES ||
    !Array.isArray(state.commands) ||
    !Number.isSafeInteger(state.tick) ||
    state.tick < 0 ||
    !state.map ||
    typeof state.map !== "object" ||
    !Number.isSafeInteger(state.map.width) ||
    state.map.width <= 0 ||
    !Number.isSafeInteger(state.map.height) ||
    state.map.height <= 0 ||
    !Array.isArray(state.map.terrain) ||
    state.map.terrain.length !== state.map.width * state.map.height ||
    !state.map.terrain.every(
      (tile) => Number.isSafeInteger(tile) && tile >= 0 && tile <= TERRAIN_MUD,
    ) ||
    !Array.isArray(state.map.deposits)
  )
    throw new Error("Unsupported or invalid snapshot");
  // A queued target may have disappeared since submission. Check only the
  // priority here and let command execution handle the current tower state.
  for (const command of state.commands) {
    if (
      !command ||
      typeof command !== "object" ||
      (command.playerId !== 0 && command.playerId !== 1) ||
      (command.type === "sniper-priority" &&
        !isSniperTargetPriority(command.priority))
    )
      throw new Error("Unsupported or invalid snapshot");
  }
  if (Object.hasOwn(state.map, "id") && !isBattlefieldId(state.map.id))
    throw new Error("Invalid battlefield in snapshot");
  if (
    Object.hasOwn(state.map, "generatorVersion") &&
    (!Number.isSafeInteger(state.map.generatorVersion) ||
      (state.map.generatorVersion as number) < 1)
  )
    throw new Error("Invalid map generator version in snapshot");
  for (const deposit of state.map.deposits) {
    if (
      deposit &&
      typeof deposit === "object" &&
      Object.hasOwn(deposit, "tier") &&
      deposit.tier !== undefined &&
      !isDepositTier(deposit.tier)
    )
      throw new Error("Invalid deposit tier in snapshot");
    if (
      deposit &&
      typeof deposit === "object" &&
      Object.hasOwn(deposit, "creditValue") &&
      deposit.creditValue !== undefined &&
      (!Number.isSafeInteger(deposit.creditValue) ||
        deposit.creditValue < deposit.amount ||
        deposit.creditValue > crystalCreditValue(deposit.amount, "rich"))
    )
      throw new Error("Invalid salvage credit value in snapshot");
  }
  // Version 1 snapshots made before opponent difficulty existed default to Normal.
  // A present value must be a valid difficulty; anything else is corrupt.
  if (!Object.hasOwn(state, "difficulty"))
    state.difficulty = DEFAULT_DIFFICULTY;
  else if (!isDifficulty(state.difficulty))
    throw new Error("Invalid opponent difficulty in snapshot");
  // Live sight (#358) is present only when chosen; older snapshots have none.
  if (Object.hasOwn(state, "liveSight") && state.liveSight !== true)
    throw new Error("Invalid sight rule in snapshot");
  // The earlier 40×28 terrain prototype used 4 for slow forest and 5 for mud.
  if (
    state.map.id === undefined &&
    state.map.width === 40 &&
    state.map.height === 28
  )
    state.map.terrain = state.map.terrain.map((tile) =>
      tile === 4 ? TERRAIN_SPARSE_FOREST : tile === 5 ? TERRAIN_MUD : tile,
    );
  // Version 1 snapshots made before mine placement have no mine list.
  if (!Object.hasOwn(state, "mines")) state.mines = [];
  if (!Array.isArray(state.mines)) throw new Error("Invalid mine list");
  const mineCounts = [0, 0];
  const mineTiles = [new Set<number>(), new Set<number>()];
  for (const mine of state.mines) {
    if (
      !mine ||
      typeof mine !== "object" ||
      (mine.owner !== 0 && mine.owner !== 1) ||
      !Number.isSafeInteger(mine.tileX) ||
      !Number.isSafeInteger(mine.tileY) ||
      mine.tileX < 0 ||
      mine.tileY < 0 ||
      mine.tileX >= state.map.width ||
      mine.tileY >= state.map.height
    )
      throw new Error("Invalid mine list");
    const key = mine.tileY * state.map.width + mine.tileX;
    if (mineTiles[mine.owner]!.has(key)) throw new Error("Invalid mine list");
    mineTiles[mine.owner]!.add(key);
    mineCounts[mine.owner]!++;
    if (mineCounts[mine.owner]! > MINE_LIMIT)
      throw new Error("Invalid mine list");
  }
  if (!Object.hasOwn(state, "trenches")) state.trenches = [];
  if (!Array.isArray(state.trenches)) throw new Error("Invalid trench list");
  const trenchCounts = [0, 0];
  const trenchTiles = new Set<number>();
  for (const trench of state.trenches) {
    if (
      !trench ||
      typeof trench !== "object" ||
      (trench.owner !== 0 && trench.owner !== 1) ||
      !Number.isSafeInteger(trench.tileX) ||
      !Number.isSafeInteger(trench.tileY) ||
      trench.tileX < 0 ||
      trench.tileY < 0 ||
      trench.tileX >= state.map.width ||
      trench.tileY >= state.map.height
    )
      throw new Error("Invalid trench list");
    const key = trench.tileY * state.map.width + trench.tileX;
    if (trenchTiles.has(key)) throw new Error("Invalid trench list");
    trenchTiles.add(key);
    trenchCounts[trench.owner]!++;
    if (trenchCounts[trench.owner]! > TRENCH_LIMIT)
      throw new Error("Invalid trench list");
  }
  if (!Object.hasOwn(state, "airstrikes")) state.airstrikes = [];
  if (!Array.isArray(state.airstrikes))
    throw new Error("Invalid pending airstrikes");
  // Version 1 snapshots made before Storm Beacons have no storm list.
  if (!Object.hasOwn(state, "storms")) state.storms = [];
  if (
    !Array.isArray(state.storms) ||
    !state.storms.every(
      (s) =>
        s &&
        (s.owner === 0 || s.owner === 1) &&
        Number.isSafeInteger(s.beaconId) &&
        Number.isSafeInteger(s.tileX) &&
        s.tileX >= 0 &&
        s.tileX < state.map.width &&
        Number.isSafeInteger(s.tileY) &&
        s.tileY >= 0 &&
        s.tileY < state.map.height &&
        Number.isSafeInteger(s.impactTick) &&
        s.impactTick >= state.tick &&
        s.impactTick <= state.tick + STORM_WARNING_TICKS,
    )
  )
    throw new Error("Invalid pending storms");
  // Snapshots made before Smoke Screens (#630) have no list.
  if (!Object.hasOwn(state, "smokeScreens")) state.smokeScreens = [];
  if (
    !Array.isArray(state.smokeScreens) ||
    !state.smokeScreens.every(
      (s) =>
        s &&
        (s.owner === 0 || s.owner === 1) &&
        Number.isSafeInteger(s.tileX) &&
        s.tileX >= 0 &&
        s.tileX < state.map.width &&
        Number.isSafeInteger(s.tileY) &&
        s.tileY >= 0 &&
        s.tileY < state.map.height &&
        Number.isSafeInteger(s.startTick) &&
        // Laid by a command, so never before the match began.
        s.startTick >= 0 &&
        s.startTick <= state.tick &&
        // An entry whose cooldown ends on this tick leaves at its start.
        s.startTick + SMOKE_SCREEN_COOLDOWN_TICKS >= state.tick,
    ) ||
    // One per side at most: its cooldown outlasts its cloud.
    [0, 1].some(
      (owner) => state.smokeScreens.filter((s) => s.owner === owner).length > 1,
    )
  )
    throw new Error("Invalid smoke screens");
  if (!Object.hasOwn(state, "ironCurtains")) state.ironCurtains = [];
  if (
    !Array.isArray(state.ironCurtains) ||
    !state.ironCurtains.every(
      (c) =>
        c &&
        (c.owner === 0 || c.owner === 1) &&
        Number.isSafeInteger(c.tileX) &&
        c.tileX >= 0 &&
        c.tileX < state.map.width &&
        Number.isSafeInteger(c.tileY) &&
        c.tileY >= 0 &&
        c.tileY < state.map.height &&
        Number.isSafeInteger(c.startTick) &&
        // Cast by a command, so never before the match began.
        c.startTick >= 0 &&
        c.startTick <= state.tick &&
        // An entry whose cooldown ends on this tick leaves at its start.
        c.startTick + IRON_CURTAIN_COOLDOWN_TICKS >= state.tick,
    ) ||
    // One per side at most: its cooldown outlasts its protection.
    [0, 1].some(
      (owner) => state.ironCurtains.filter((c) => c.owner === owner).length > 1,
    )
  )
    throw new Error("Invalid iron curtains");
  const airstrikeCounts = [0, 0];
  const maxStrikeAge = airstrikeDuration(state.map.width);
  for (const strike of state.airstrikes) {
    if (
      !strike ||
      typeof strike !== "object" ||
      (strike.owner !== 0 && strike.owner !== 1) ||
      !Number.isSafeInteger(strike.headquartersId) ||
      strike.headquartersId <= 0 ||
      !Number.isSafeInteger(strike.tileX) ||
      strike.tileX < 0 ||
      strike.tileX >= state.map.width ||
      !Number.isSafeInteger(strike.tileY) ||
      strike.tileY < 0 ||
      strike.tileY >= state.map.height ||
      !Number.isSafeInteger(strike.startTick) ||
      strike.startTick < 0 ||
      strike.startTick > state.tick ||
      state.tick - strike.startTick >= maxStrikeAge
    )
      throw new Error("Invalid pending airstrikes");
    airstrikeCounts[strike.owner]!++;
    if (airstrikeCounts[strike.owner]! > 1)
      throw new Error("Invalid pending airstrikes");
    if (
      strike.targets !== undefined &&
      !validScatteredTargets(state, strike.targets)
    )
      throw new Error("Invalid scattered airstrike targets");
    // `downedAge` is absent until an Iron Dome shoots the plane down and in
    // older snapshots. A present value must be a real age of this pass, not
    // one from the future.
    if (
      strike &&
      typeof strike === "object" &&
      Object.hasOwn(strike, "downedAge") &&
      !(
        Number.isSafeInteger(strike.downedAge) &&
        strike.downedAge! >= 1 &&
        strike.downedAge! <= maxStrikeAge &&
        strike.downedAge! <= state.tick - strike.startTick
      )
    )
      throw new Error("Invalid airstrike interception");
  }
  if (
    !Object.hasOwn(state.map, "elevation") ||
    state.map.elevation === undefined
  )
    state.map.elevation = Array<number>(
      state.map.width * state.map.height,
    ).fill(0);
  else if (
    !Array.isArray(state.map.elevation) ||
    state.map.elevation.length !== state.map.width * state.map.height ||
    !state.map.elevation.every(
      (v) =>
        v === ELEVATION_PLAIN ||
        v === ELEVATION_VALLEY ||
        v === ELEVATION_HIGH_GROUND,
    )
  )
    throw new Error("Invalid elevation map");
  if (
    !Object.hasOwn(state.map, "vantagePoints") ||
    state.map.vantagePoints === undefined
  )
    state.map.vantagePoints = [];
  else if (
    !Array.isArray(state.map.vantagePoints) ||
    !state.map.vantagePoints.every(
      (vp) =>
        vp &&
        Number.isSafeInteger(vp.id) &&
        vp.id > 0 &&
        typeof vp.name === "string" &&
        vp.name.trim().length > 0 &&
        Number.isSafeInteger(vp.tileX) &&
        vp.tileX >= 0 &&
        vp.tileX < state.map.width &&
        Number.isSafeInteger(vp.tileY) &&
        vp.tileY >= 0 &&
        vp.tileY < state.map.height &&
        Number.isSafeInteger(vp.x) &&
        Math.floor(vp.x / TILE) === vp.tileX &&
        Number.isSafeInteger(vp.y) &&
        Math.floor(vp.y / TILE) === vp.tileY &&
        Number.isSafeInteger(vp.radius) &&
        vp.radius > 0,
    ) ||
    new Set(state.map.vantagePoints.map((vp) => vp.id)).size !==
      state.map.vantagePoints.length
  )
    throw new Error("Invalid vantage points");
  restoreSalvagePiles(state);
  // Older saves allowed hidden mines inside this public construction zone.
  state.mines = state.mines.filter(
    (mine) => !inVantageBuildRadius(state, mine.tileX, mine.tileY),
  );
  restoreCableCar(state);
  restoreTransports(state);
  restoreRepairBays(state);
  restoreRallyOverrides(state);
  restoreGarrisons(state);
  restoreExtractorClaims(state);
  // Riders of the cable car and Sentinels aboard a transport are entities
  // too: they get the same checks as everything on the field.
  const passengers = [
    ...(state.cableCar?.journey?.passengers ?? []),
    ...state.entities.flatMap((e) => e.passengers ?? []),
    ...garrisonOccupants(state),
    ...repairBayOccupants(state),
  ];
  restoreFreezeShots(state, [...state.entities, ...passengers]);
  const riders = new Set(passengers);
  restorePins(
    state,
    [...state.entities, ...passengers].filter(
      (e) => e && typeof e === "object",
    ),
  );
  // Version 1 snapshots made before building placement lack construction state.
  for (const entity of [...state.entities, ...passengers]) {
    if (
      !entity ||
      typeof entity !== "object" ||
      !Object.hasOwn(DEFINITIONS, entity.kind) ||
      (entity.owner !== 0 && entity.owner !== 1)
    )
      throw new Error("Unsupported or invalid snapshot");
    if (
      Object.hasOwn(entity, "repeat") &&
      (entity.kind !== "headquarters" ||
        !isUnitKind(entity.repeat) ||
        !availableInMode(entity.repeat, state.mode) ||
        !producerSupports(entity.repeat, "headquarters", state.mode))
    )
      throw new Error("Invalid repeat production state");
    if (Object.hasOwn(entity, "burn")) {
      const burn = entity.burn;
      if (
        !burn ||
        !Number.isSafeInteger(burn.until) ||
        !Number.isSafeInteger(burn.nextDamage) ||
        burn.until < state.tick ||
        burn.until > state.tick + FLAME_BURN_TICKS ||
        burn.nextDamage < state.tick ||
        burn.nextDamage > burn.until
      )
        throw new Error("Invalid Flame Trooper burn in snapshot");
    }
    // Only an entity on the field, under its owner's curtain still in force,
    // can carry an Iron Curtain (#810): not a rider, nor one underground.
    if (
      Object.hasOwn(entity, "ironCurtain") &&
      (entity.ironCurtain !== true ||
        riders.has(entity) ||
        entity.tunnel !== undefined ||
        !state.ironCurtains.some(
          (c) => c.owner === entity.owner && ironCurtainActive(state, c),
        ))
    )
      throw new Error("Invalid Iron Curtain in snapshot");
    restoreCapabilities(entity, state.map);
    entity.construction ??= 0;
    entity.repair ??= null;
    entity.nextRepairTick ??= 0;
    if (
      Object.hasOwn(entity, "waypoints") &&
      (!Array.isArray(entity.waypoints) ||
        entity.waypoints.length > MAX_WAYPOINTS ||
        !entity.waypoints.every(
          (w) =>
            w &&
            (w.type === "move" || w.type === "attack-move") &&
            isWorldPoint(w.destination, state.map),
        ))
    )
      throw new Error("Invalid unit waypoints");
    entity.waypoints ??= [];
    if (!scoutNavigationValid(state, entity))
      throw new Error("Invalid Scout navigation");
    if (Object.hasOwn(entity, "passageMove")) {
      const plan = entity.passageMove;
      const valid =
        plan &&
        entity.order?.type === "move" &&
        (entity.kind === "soldier" || entity.kind === "tank") &&
        typeof plan.group === "string" &&
        Number.isInteger(plan.rank) &&
        plan.rank >= 0 &&
        ["entry", "exit", "rally", "ready", "advance"].includes(plan.phase) &&
        Number.isSafeInteger(plan.progressTick) &&
        plan.progressTick >= 0 &&
        plan.progressTick <= state.tick &&
        (plan.bestDistance === null ||
          (Number.isFinite(plan.bestDistance) && plan.bestDistance >= 0)) &&
        [plan.entry, plan.exit, plan.rally, plan.goal].every(
          (point) =>
            point &&
            Number.isSafeInteger(point.x) &&
            Number.isSafeInteger(point.y) &&
            point.x >= 0 &&
            point.x < state.map.width * TILE &&
            point.y >= 0 &&
            point.y < state.map.height * TILE,
        );
      if (!valid) throw new Error("Invalid passage move");
    }
    const shield = DEFINITIONS[entity.kind].shield;
    if (!Object.hasOwn(entity, "maxShield")) entity.maxShield = shield;
    if (!Object.hasOwn(entity, "shield")) entity.shield = shield;
    if (
      !Number.isSafeInteger(entity.maxShield) ||
      !Number.isSafeInteger(entity.shield) ||
      entity.maxShield !== shield ||
      entity.shield < 0 ||
      entity.shield > entity.maxShield
    )
      throw new Error("Unsupported or invalid snapshot");
    // Snapshots made before healers have no heal lockout. A present value
    // must be a valid tick; anything else is corrupt, not legacy data.
    if (!Object.hasOwn(entity, "nextHealTick")) entity.nextHealTick = 0;
    else if (
      !Number.isSafeInteger(entity.nextHealTick) ||
      entity.nextHealTick < 0
    )
      throw new Error("Unsupported or invalid snapshot");
    // Missing priority retains the legacy nearest-target behavior.
    if (
      Object.hasOwn(entity, "sniperTargetPriority") &&
      !isSniperTargetPriority(entity.sniperTargetPriority)
    )
      throw new Error("Unsupported or invalid snapshot");
    // Combat Stim (#349): absent on units never boosted and in older
    // snapshots; a present end tick must be valid.
    if (
      Object.hasOwn(entity, "stimUntil") &&
      (!Number.isSafeInteger(entity.stimUntil) || entity.stimUntil! < 0)
    )
      throw new Error("Unsupported or invalid snapshot");
    // Snapshots made before camouflage (#321) have neither field.
    for (const field of ["camouflagedUntil", "camouflageProgress"] as const) {
      if (!Object.hasOwn(entity, field)) entity[field] = 0;
      else if (!Number.isSafeInteger(entity[field]) || entity[field] < 0)
        throw new Error("Unsupported or invalid snapshot");
    }
    // Only values the ability can produce: no cloak longer than one use, no
    // gathering past the payout, nothing on a kind that cannot hide.
    if (!camouflageStateValid(state, entity))
      throw new Error("Unsupported or invalid snapshot");
    // A chassis heading (#633) only on a unit with directional armor, as a
    // finite angle; older snapshots take the unit's facing.
    if (DEFINITIONS[entity.kind].directionalArmor) {
      if (!Object.hasOwn(entity, "hullFacing"))
        entity.hullFacing = entity.facing;
      else if (!Number.isFinite(entity.hullFacing))
        throw new Error("Unsupported or invalid snapshot");
    } else if (Object.hasOwn(entity, "hullFacing"))
      throw new Error("Unsupported or invalid snapshot");
    // A UAV's flight state (#589), and nothing of the kind on other units.
    if (!uavStateValid(state, entity))
      throw new Error("Unsupported or invalid snapshot");
    // Snapshots made before retaliation have no attacker memory. Present
    // values must be a safe entity ID (or null) and a tick no later than now.
    if (!Object.hasOwn(entity, "lastAttackerId")) entity.lastAttackerId = null;
    if (!Object.hasOwn(entity, "lastAttackedTick"))
      entity.lastAttackedTick = -1;
    if (
      (entity.lastAttackerId !== null &&
        (!Number.isSafeInteger(entity.lastAttackerId) ||
          entity.lastAttackerId <= 0)) ||
      !Number.isSafeInteger(entity.lastAttackedTick) ||
      entity.lastAttackedTick < -1 ||
      entity.lastAttackedTick > state.tick
    )
      throw new Error("Unsupported or invalid snapshot");
    // A weapon that needs setting up (#253) stores when its unit last moved:
    // a past tick, and only on such kinds. Older snapshots have none, so the
    // unit sets up again from the restored tick. This loop also covers cable
    // car passengers, who are outside `state.entities` during the ride; the
    // unload resets the tick anyway, so a ride never counts as setting up.
    if (DEFINITIONS[entity.kind].setupTicks) {
      if (!Object.hasOwn(entity, "movedAt")) entity.movedAt = state.tick;
      else if (
        !Number.isSafeInteger(entity.movedAt) ||
        entity.movedAt! < 0 ||
        entity.movedAt! > state.tick
      )
        throw new Error("Unsupported or invalid snapshot");
    } else if (Object.hasOwn(entity, "movedAt"))
      throw new Error("Unsupported or invalid snapshot");
    if (!Object.hasOwn(entity, "clearProgress")) entity.clearProgress = 0;
    else if (
      !Number.isSafeInteger(entity.clearProgress) ||
      entity.clearProgress < 0
    )
      throw new Error("Unsupported or invalid snapshot");
    // Older snapshots omit `cargoValue` (defaulting to `cargo` at 1:1).
    // A present value must be a valid integer between standard and rich yield.
    if (
      Object.hasOwn(entity, "cargoValue") &&
      entity.cargoValue !== undefined &&
      (!Number.isSafeInteger(entity.cargoValue) ||
        entity.cargoValue < entity.cargo ||
        entity.cargoValue > crystalCreditValue(entity.cargo, "rich"))
    )
      throw new Error("Unsupported or invalid snapshot");
    if (
      Object.hasOwn(entity, "guardPost") &&
      entity.guardPost !== undefined &&
      (!entity.guardPost ||
        typeof entity.guardPost !== "object" ||
        !Number.isSafeInteger(entity.guardPost.x) ||
        entity.guardPost.x < 0 ||
        entity.guardPost.x > state.map.width * TILE ||
        !Number.isSafeInteger(entity.guardPost.y) ||
        entity.guardPost.y < 0 ||
        entity.guardPost.y > state.map.height * TILE)
    )
      throw new Error("Unsupported or invalid snapshot");
    const post = entity.retaliationPost;
    if (
      post !== undefined &&
      (!post ||
        typeof post !== "object" ||
        entity.order?.type !== "idle" ||
        !entity.weapon ||
        !entity.movement ||
        !Number.isSafeInteger(post.x) ||
        post.x < 0 ||
        post.x >= state.map.width * TILE ||
        !Number.isSafeInteger(post.y) ||
        post.y < 0 ||
        post.y >= state.map.height * TILE ||
        (post.returnTicks !== undefined &&
          (!Number.isSafeInteger(post.returnTicks) ||
            post.returnTicks < 0 ||
            post.returnTicks >= RETURN_TO_POST_MAX_TICKS)))
    )
      throw new Error("Invalid retaliation post in snapshot");
    // Older snapshots omit `crowdStall` (#228); a present one must hold
    // non-negative integers.
    if (
      Object.hasOwn(entity, "crowdStall") &&
      entity.crowdStall !== undefined &&
      (!entity.crowdStall ||
        typeof entity.crowdStall !== "object" ||
        !Number.isSafeInteger(entity.crowdStall.replans) ||
        entity.crowdStall.replans < 0 ||
        !Number.isSafeInteger(entity.crowdStall.closest) ||
        entity.crowdStall.closest < 0)
    )
      throw new Error("Unsupported or invalid snapshot");
  }
  // Check parked routes only after both current and legacy occupants have
  // passed the same capability validation as units on the battlefield.
  if (garrisonOccupants(state).some((unit) => unit.movement!.path.length > 0))
    throw new Error("Invalid strongpoint membership in snapshot");
  if (repairBayOccupants(state).some((unit) => unit.movement?.path.length))
    throw new Error("Invalid Repair Depot occupant in snapshot");
  for (const trench of state.trenches) {
    if (!storedTrenchSiteCheck(state, trench.tileX, trench.tileY).ok)
      throw new Error("Invalid trench site");
  }
  for (const entity of state.entities) {
    // Only Storm Beacons charge; their charge is a tick count in range.
    const beacon = entity.kind === "storm-beacon";
    if (
      beacon
        ? !Number.isSafeInteger(entity.charge) ||
          entity.charge! < 0 ||
          entity.charge! > STORM_CHARGE_TICKS
        : Object.hasOwn(entity, "charge")
    )
      throw new Error("Invalid Storm Beacon charge");
  }
  restoreProductionIds(state);
  for (const command of state.commands)
    if (
      command?.type === "set-repeat" &&
      command.kind !== null &&
      (!isUnitKind(command.kind) ||
        !availableInMode(command.kind, state.mode) ||
        !producerSupports(command.kind, "headquarters", state.mode))
    )
      throw new Error("Invalid repeat production command");
  restoreTunnels(state);
  restoreProductionPrices(state);
  for (const player of state.players) {
    if (!player || typeof player !== "object")
      throw new Error("Unsupported or invalid snapshot");
    player.nextBuildTick ??= 0;
    if (!Object.hasOwn(player, "camouflage")) player.camouflage = 0;
    else if (
      !Number.isSafeInteger(player.camouflage) ||
      player.camouflage < 0 ||
      player.camouflage > CAMOUFLAGE_STOCK_LIMIT
    )
      throw new Error("Unsupported or invalid snapshot");
  }
  // Snapshots made before live sight (#358) have no sight or memory. Sight
  // is rebuilt from where each player's entities stand, as the tick that
  // made the snapshot left it, and memory starts from what they see now.
  // Crystal amounts start from the current ones, as a new match's do.
  const legacySight = !Object.hasOwn(state, "visible");
  if (legacySight) state.visible = unexplored(state.map);
  if (!Object.hasOwn(state, "rememberedBuildings"))
    state.rememberedBuildings = [[], []];
  if (!Object.hasOwn(state, "rememberedDeposits"))
    state.rememberedDeposits = [depositMemory(state), depositMemory(state)];
  // Version 1 snapshots made before fog of war have no exploration: start
  // from what each player's entities can see now.
  const legacyFog = !Object.hasOwn(state, "explored");
  if (legacyFog) state.explored = unexplored(state.map);
  const tiles = state.map.width * state.map.height;
  const validTiles = (lists: unknown) =>
    Array.isArray(lists) &&
    lists.length === 2 &&
    lists.every(
      (list) =>
        Array.isArray(list) &&
        list.length === tiles &&
        list.every((t) => t === 0 || t === 1),
    );
  if (!validTiles(state.explored)) throw new Error("Invalid explored tiles");
  if (!validTiles(state.visible)) throw new Error("Invalid visible tiles");
  if (!validMemory(state)) throw new Error("Invalid sight memory");
  restoreTerritory(state, tiles);
  restoreTerritoryMemory(state, tiles);
  restoreObjectives(state);
  restoreObjectiveMemory(state);
  restoreResearch(state);
  restoreFortification(state);
  restoreUnitUpgrades(state);
  restoreBaseBlasts(state);
  restoreDrones(state);
  restoreRecons(state);
  restoreSurvival(state);
  restoreLaboratory(state);
  restoreSandbox(state);
  if (
    Object.hasOwn(state, "opening") &&
    (!isOpeningKind(state.opening) || state.mode !== undefined)
  )
    throw new Error("Invalid Skirmish opening in snapshot");
  restoreSupplyDrop(state);
  restoreNaval(state);
  // After the entities are checked, since a wreck's id may not be a living
  // entity's. Snapshots made before crashing wrecks (#328) have no list.
  restoreWrecks(state);
  // Runs after the other migrations so it can put every migrated player field
  // back in createGame order before hashState serializes the state.
  restoreScan(state);
  restoreAmbushes(state);
  restorePontoons(state);
  // Last, once everything it reads is restored and checked: sight includes
  // drones (#358), and a snapshot from before them has no drone list until
  // `restoreDrones` adds one.
  if (legacyFog || legacySight) revealVision(state);
  return state;
}

/**
 * Snapshots made before territory (#365) start from the starting territory;
 * otherwise both per-tile arrays must match the map, owners must be -1, 0 or
 * 1, and progress must be a whole number below the enemy threshold.
 */
function restoreTerritory(state: GameState, tiles: number): void {
  if (!Object.hasOwn(state, "territory") || state.territory === undefined) {
    state.territory = startTerritory(state);
    return;
  }
  const { owner, progress } = state.territory;
  if (
    !Array.isArray(owner) ||
    !Array.isArray(progress) ||
    owner.length !== tiles ||
    progress.length !== tiles ||
    !owner.every((o) => o === -1 || o === 0 || o === 1) ||
    !progress.every(
      (p) => Number.isSafeInteger(p) && Math.abs(p) < TERRITORY.enemyThreshold,
    )
  )
    throw new Error("Invalid territory");
}

/**
 * Live sight's remembered border (#358, #365): present exactly in a live
 * sight match with territory, one owner (-1, 0 or 1) per tile per player.
 * A live sight snapshot from before it starts from the starting territory,
 * which is public, and then remembers only what each player sees now, so
 * loading it reveals no change out of sight.
 */
function restoreTerritoryMemory(state: GameState, tiles: number): void {
  const wanted = state.liveSight === true && state.territory !== undefined;
  if (!Object.hasOwn(state, "rememberedTerritory")) {
    if (!wanted) return;
    const start = startTerritory(state).owner;
    state.rememberedTerritory = [[...start], [...start]];
    rememberTerritory(state);
    return;
  }
  const memory: unknown = state.rememberedTerritory;
  if (
    !wanted ||
    !Array.isArray(memory) ||
    memory.length !== 2 ||
    !memory.every(
      (list) =>
        Array.isArray(list) &&
        list.length === tiles &&
        list.every((o) => o === -1 || o === 0 || o === 1),
    )
  )
    throw new Error("Invalid territory memory");
}

function restoreObjectives(state: GameState): void {
  if (!Object.hasOwn(state, "objectives") || state.objectives === undefined)
    return;
  const specs = state.map.objectives;
  if (!Array.isArray(specs) || specs.length === 0) {
    // Legacy map variant without objectives (e.g. pre-topography Verdant Divide).
    delete state.objectives;
    delete state.rememberedObjectives;
    return;
  }
  if (!Array.isArray(state.objectives)) throw new Error("Invalid objectives");
  if (state.objectives.length !== specs.length)
    throw new Error("Objective count mismatch");
  for (let i = 0; i < specs.length; i++) {
    const obj = state.objectives[i];
    const spec = specs[i]!;
    if (
      !obj ||
      obj.id !== spec.id ||
      (obj.owner !== null && obj.owner !== 0 && obj.owner !== 1) ||
      (obj.progressPlayer !== null &&
        obj.progressPlayer !== 0 &&
        obj.progressPlayer !== 1) ||
      !Number.isSafeInteger(obj.progress) ||
      obj.progress < 0 ||
      obj.progress > OBJECTIVE_RULES.captureMax ||
      typeof obj.contested !== "boolean" ||
      !Number.isSafeInteger(obj.graceTicks) ||
      obj.graceTicks < 0 ||
      obj.graceTicks > OBJECTIVE_RULES.decayGraceTicks
    ) {
      throw new Error("Invalid objective state");
    }
  }
}

function restoreObjectiveMemory(state: GameState): void {
  const wanted =
    state.liveSight === true &&
    Array.isArray(state.objectives) &&
    state.objectives.length > 0;
  if (!Object.hasOwn(state, "rememberedObjectives")) {
    if (!wanted) return;
    const init = () =>
      Object.fromEntries(state.objectives!.map((o) => [o.id, null]));
    state.rememberedObjectives = [init(), init()];
    rememberObjectives(state);
    return;
  }
  const memory: unknown = state.rememberedObjectives;
  if (
    !wanted ||
    !Array.isArray(memory) ||
    memory.length !== 2 ||
    !memory.every(
      (rec) =>
        rec !== null &&
        typeof rec === "object" &&
        !Array.isArray(rec) &&
        Object.values(rec as Record<string, unknown>).every(
          (v) => v === null || v === 0 || v === 1,
        ),
    )
  ) {
    throw new Error("Invalid objective memory");
  }
}

export function hashState(state: GameState): string {
  let hash = 2166136261;
  for (const char of serialize(state))
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return hash.toString(16).padStart(8, "0");
}
