import {
  ELEVATION_VALLEY,
  ELEVATION_PLAIN,
  ELEVATION_HIGH_GROUND,
  TILE,
  type GameState,
} from "@bac/shared";
import { MAX_WAYPOINTS, setOrder } from "./orders";
import { revealVision, unexplored } from "./systems/vision";
import { DEFINITIONS } from "@bac/content";
import { restoreResearch } from "./research";
import { restoreSurvival } from "./systems/survival";
import { restoreSupplyDrop } from "./systems/supply-drops";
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

export function restore(snapshot: string): GameState {
  const state = JSON.parse(snapshot) as GameState;
  if (
    state.version !== 1 ||
    !Array.isArray(state.entities) ||
    !Array.isArray(state.commands) ||
    !Number.isSafeInteger(state.tick)
  )
    throw new Error("Unsupported or invalid snapshot");
  // Version 1 snapshots made before mine placement have no mine list.
  if (!Object.hasOwn(state, "mines")) state.mines = [];
  if (!Array.isArray(state.mines)) throw new Error("Invalid mine list");
  if (!Object.hasOwn(state, "airstrikes")) state.airstrikes = [];
  if (!Array.isArray(state.airstrikes))
    throw new Error("Invalid pending airstrikes");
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
  // Older saves allowed hidden mines inside this public construction zone.
  state.mines = state.mines.filter(
    (mine) => !inVantageBuildRadius(state, mine.tileX, mine.tileY),
  );
  for (const mine of state.mines) mine.id ??= state.nextId++;
  // Version 1 snapshots made before building placement lack construction state.
  for (const entity of state.entities) {
    if (
      !entity ||
      typeof entity !== "object" ||
      !Object.hasOwn(DEFINITIONS, entity.kind)
    )
      throw new Error("Unsupported or invalid snapshot");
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
            w.destination &&
            Number.isSafeInteger(w.destination.x) &&
            w.destination.x >= 0 &&
            w.destination.x < state.map.width * TILE &&
            Number.isSafeInteger(w.destination.y) &&
            w.destination.y >= 0 &&
            w.destination.y < state.map.height * TILE,
        ))
    )
      throw new Error("Invalid unit waypoints");
    entity.waypoints ??= [];
    const { order } = entity;
    if (order?.type === "disarm-mine") {
      // Older Dog orders stored only the target ID. Keep their commitment if
      // the original target still exists, without binding to a replacement.
      if (!Object.hasOwn(order, "mineTile")) {
        const mine = state.mines.find(
          (mine) => mine.id === order.mineId && mine.owner !== entity.owner,
        );
        if (mine) order.mineTile = { tileX: mine.tileX, tileY: mine.tileY };
        else setOrder(entity, { type: "idle" });
      }
      if (entity.order.type === "disarm-mine") {
        const tile = entity.order.mineTile;
        if (
          !tile ||
          !Number.isSafeInteger(tile.tileX) ||
          tile.tileX < 0 ||
          tile.tileX >= state.map.width ||
          !Number.isSafeInteger(tile.tileY) ||
          tile.tileY < 0 ||
          tile.tileY >= state.map.height
        )
          throw new Error("Invalid mine destination");
      }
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
  }
  restoreProductionIds(state);
  for (const player of state.players) player.nextBuildTick ??= 0;
  // Version 1 snapshots made before fog of war have no exploration: start
  // from what each player's entities can see now.
  if (!Object.hasOwn(state, "explored")) {
    state.explored = unexplored(state.map);
    revealVision(state);
  }
  const tiles = state.map.width * state.map.height;
  if (
    !Array.isArray(state.explored) ||
    state.explored.length !== 2 ||
    !state.explored.every(
      (list) =>
        Array.isArray(list) &&
        list.length === tiles &&
        list.every((t) => t === 0 || t === 1),
    )
  )
    throw new Error("Invalid explored tiles");
  restoreResearch(state);
  restoreSurvival(state);
  restoreSupplyDrop(state);
  return state;
}

export function hashState(state: GameState): string {
  let hash = 2166136261;
  for (const char of serialize(state))
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return hash.toString(16).padStart(8, "0");
}
