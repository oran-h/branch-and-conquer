import { isFrozen } from "./pin";
import {
  TILE,
  type CommandResult,
  type Entity,
  type EntityKind,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Trench,
} from "@bac/shared";
import {
  HEADQUARTERS_CLEARANCE_TILES,
  TRENCH_COST,
  TRENCH_LIMIT,
  TRENCH_RANGE_TILES,
} from "@bac/content";
import { availableCredits } from "../commands/available-credits";
import {
  structureAt,
  footprintCovers,
  isBuilding,
  isUnit,
  tileOf,
} from "../buildings/occupancy";
import { keepsMapConnected } from "../buildings/placement";
import { garrisonAt } from "../garrisons/state";

export function isInfantry(kind: EntityKind): boolean {
  return kind === "soldier" || kind === "shielded-sentinel" || kind === "medic";
}

export function trenchAt(
  state: Readonly<GameState>,
  tileX: number,
  tileY: number,
): Trench | undefined {
  return state.trenches.find((t) => t.tileX === tileX && t.tileY === tileY);
}

export function hasTrench(
  state: Readonly<GameState>,
  tileX: number,
  tileY: number,
): boolean {
  return trenchAt(state, tileX, tileY) !== undefined;
}

/** Friendly infantry may enter and hold their own team's trenches; enemies and vehicles cannot. */
export function canEnterTrench(
  state: Readonly<GameState>,
  entity: Pick<Entity, "kind" | "owner">,
  tileX: number,
  tileY: number,
): boolean {
  const trench = trenchAt(state, tileX, tileY);
  return (
    trench !== undefined &&
    trench.owner === entity.owner &&
    isInfantry(entity.kind)
  );
}

/** True when an infantry unit is standing on the surface inside one of its own team's trenches. */
export function isEntrenched(
  state: Readonly<GameState>,
  entity: Pick<Entity, "kind" | "owner" | "x" | "y" | "tunnel">,
): boolean {
  if (!isInfantry(entity.kind) || entity.tunnel) return false;
  const { tileX, tileY } = tileOf(entity);
  return canEnterTrench(state, entity, tileX, tileY);
}

/** New digging must also avoid the footprint of an intact strongpoint. */
export function trenchSiteCheck(
  state: Readonly<GameState>,
  x: number,
  y: number,
): CommandResult {
  const storedSite = storedTrenchSiteCheck(state, x, y);
  if (!storedSite.ok) return storedSite;
  if (garrisonAt(state, x, y))
    return { ok: false, reason: "A building is in the way." };
  return storedSite;
}

/**
 * Preserve formerly legal strongpoint-overlapping trenches in saved games
 * (#818), including their paid cost and slot. Loading neither deletes nor
 * refunds them. Terrain, ordinary buildings and HQ exits remain validated.
 */
export function storedTrenchSiteCheck(
  state: Readonly<GameState>,
  x: number,
  y: number,
): CommandResult {
  if (state.map.terrain[y * state.map.width + x] !== 0)
    return { ok: false, reason: "Terrain blocks digging there." };
  for (const entity of state.entities) {
    if (
      isBuilding(entity) &&
      entity.kind === "headquarters" &&
      footprintCovers(entity, x, y, HEADQUARTERS_CLEARANCE_TILES)
    )
      return { ok: false, reason: "Keep the headquarters exits clear." };
  }
  if (structureAt(state, x, y))
    return { ok: false, reason: "A building is in the way." };
  return { ok: true };
}

function findSentinel(
  state: Readonly<GameState>,
  owner: PlayerId,
  sentinelId: unknown,
): Entity | undefined {
  return state.entities.find(
    (e) =>
      e.id === sentinelId &&
      !isFrozen(state, e) &&
      e.owner === owner &&
      (e.kind === "soldier" || e.kind === "shielded-sentinel") &&
      e.health > 0 &&
      !e.tunnel,
  );
}

/** Checks whether a Sentinel can start digging a trench (before choosing a tile). */
export function trenchReadiness(
  state: Readonly<GameState>,
  owner: PlayerId,
  sentinelId: unknown,
  queued = true,
): CommandResult {
  if (!findSentinel(state, owner, sentinelId))
    return { ok: false, reason: "Select one of your Sentinels." };
  const pending = queued
    ? state.commands.filter(
        (c) => c.playerId === owner && c.type === "dig-trench",
      )
    : [];
  if (
    pending.length + state.trenches.filter((t) => t.owner === owner).length >=
    TRENCH_LIMIT
  )
    return { ok: false, reason: "Active trench limit reached." };
  const credits = queued
    ? availableCredits(state, owner)
    : state.players[owner].credits;
  if (credits < TRENCH_COST)
    return { ok: false, reason: "Not enough credits." };
  return { ok: true };
}

function evaluateTrench(
  state: Readonly<GameState>,
  owner: PlayerId,
  sentinelId: unknown,
  tileX: unknown,
  tileY: unknown,
  queued: boolean,
) {
  const ready = trenchReadiness(state, owner, sentinelId, queued);
  if (!ready.ok) return ready;
  const sentinel = findSentinel(state, owner, sentinelId)!;
  if (!Number.isSafeInteger(tileX) || !Number.isSafeInteger(tileY))
    return {
      ok: false,
      reason: "Choose a tile inside the battlefield.",
    } as const;
  const x = tileX as number;
  const y = tileY as number;
  const { width, height } = state.map;
  if (x < 0 || y < 0 || x >= width || y >= height)
    return {
      ok: false,
      reason: "Choose a tile inside the battlefield.",
    } as const;
  const from = tileOf(sentinel);
  const dx = x - from.tileX;
  const dy = y - from.tileY;
  if (dx * dx + dy * dy > TRENCH_RANGE_TILES * TRENCH_RANGE_TILES)
    return {
      ok: false,
      reason: "Too far from the selected Sentinel.",
    } as const;
  const site = trenchSiteCheck(state, x, y);
  if (!site.ok) return site;
  if (hasTrench(state, x, y))
    return { ok: false, reason: "This tile already has a trench." } as const;
  if (
    queued &&
    state.commands.some(
      (c) =>
        c.playerId === owner &&
        c.type === "dig-trench" &&
        c.tileX === x &&
        c.tileY === y,
    )
  )
    return { ok: false, reason: "A trench is already queued there." } as const;
  // The mine's tile is its Sentinel's tile when the command runs, so a pending
  // mine of the owner's own blocks a dig there, as a queued dig blocks a mine
  // (systems/mines.ts). Only the owner's commands are read: the opponent's
  // queued mines stay hidden (#581).
  if (
    queued &&
    state.commands.some((c) => {
      if (c.playerId !== owner || c.type !== "place-mine") return false;
      const placer = findSentinel(state, owner, c.sentinelId);
      if (!placer) return false;
      const at = tileOf(placer);
      return at.tileX === x && at.tileY === y;
    })
  )
    return { ok: false, reason: "A mine is queued on this tile." } as const;
  if (
    state.mines.some((m) => m.owner === owner && m.tileX === x && m.tileY === y)
  )
    return { ok: false, reason: "Mine occupies this tile." } as const;
  if (
    state.map.deposits.some(
      (d) =>
        d.amount > 0 &&
        Math.floor(d.x / TILE) === x &&
        Math.floor(d.y / TILE) === y,
    )
  )
    return { ok: false, reason: "Crystals are in the way." } as const;
  if (
    state.entities.some((e) => {
      if (!isUnit(e) || e.health <= 0 || e.tunnel || e.id === sentinel.id)
        return false;
      const t = tileOf(e);
      return t.tileX === x && t.tileY === y;
    })
  )
    return { ok: false, reason: "Units are in the way." } as const;
  if (!keepsMapConnected(state, [{ x, y }]))
    return {
      ok: false,
      reason: "That would wall off part of the map.",
    } as const;
  return { ok: true, trench: { owner, tileX: x, tileY: y } } as const;
}

export function validateTrench(
  state: Readonly<GameState>,
  owner: PlayerId,
  sentinelId: unknown,
  tileX: unknown,
  tileY: unknown,
): CommandResult {
  const result = evaluateTrench(state, owner, sentinelId, tileX, tileY, true);
  return result.ok ? { ok: true } : result;
}

export function digTrench(
  state: GameState,
  command: Extract<GameCommand, { type: "dig-trench" }>,
): void {
  const result = evaluateTrench(
    state,
    command.playerId,
    command.sentinelId,
    command.tileX,
    command.tileY,
    false,
  );
  if (!result.ok) return;
  state.players[command.playerId].credits -= TRENCH_COST;
  state.trenches.push(result.trench);
}

/** Validate the same friendly-trench fill rules for either owner. */
export function validateFillTrench(
  state: Readonly<GameState>,
  owner: PlayerId,
  sentinelId: unknown,
  tileX: unknown,
  tileY: unknown,
  queued = true,
): CommandResult {
  const sentinel = findSentinel(state, owner, sentinelId);
  if (!sentinel) return { ok: false, reason: "Select one of your Sentinels." };
  if (!Number.isSafeInteger(tileX) || !Number.isSafeInteger(tileY))
    return { ok: false, reason: "Choose a friendly trench." };
  const x = tileX as number,
    y = tileY as number;
  if (x < 0 || y < 0 || x >= state.map.width || y >= state.map.height)
    return { ok: false, reason: "Choose a friendly trench." };
  const origin = tileOf(sentinel);
  if (Math.max(Math.abs(origin.tileX - x), Math.abs(origin.tileY - y)) > 1)
    return { ok: false, reason: "Trench must be adjacent to the Sentinel." };
  if (trenchAt(state, x, y)?.owner !== owner)
    return { ok: false, reason: "Choose a friendly trench." };
  if (
    queued &&
    state.commands.some(
      (c) =>
        c.type === "fill-trench" &&
        c.playerId === owner &&
        c.tileX === x &&
        c.tileY === y,
    )
  )
    return { ok: false, reason: "That trench is already queued for filling." };
  return { ok: true };
}

export function fillTrench(
  state: GameState,
  command: Extract<GameCommand, { type: "fill-trench" }>,
): void {
  if (
    !validateFillTrench(
      state,
      command.playerId,
      command.sentinelId,
      command.tileX,
      command.tileY,
      false,
    ).ok
  )
    return;
  const index = state.trenches.findIndex(
    (trench) =>
      trench.owner === command.playerId &&
      trench.tileX === command.tileX &&
      trench.tileY === command.tileY,
  );
  if (index < 0) return;
  state.trenches.splice(index, 1);
  state.players[command.playerId].credits += Math.floor(TRENCH_COST / 2);
}
