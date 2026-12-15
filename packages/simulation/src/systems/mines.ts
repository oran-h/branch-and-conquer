import { isFrozen } from "./pin";
import type { DamageObserver } from "../entities";
import {
  TILE,
  type CommandResult,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { MINE_COST, MINE_DAMAGE, MINE_LIMIT, domainOf } from "@bac/content";
import { availableCredits } from "../commands/available-credits";
import { isGroundUnit } from "../buildings/occupancy";
import { inBuildArea } from "../buildings/placement";
import { applyDamage } from "../entities";
import { inVantageBuildRadius } from "../topography";
import { trenchAt } from "./trenches";

function sameTile(position: Point, tileX: number, tileY: number): boolean {
  return (
    Math.floor(position.x / TILE) === tileX &&
    Math.floor(position.y / TILE) === tileY
  );
}

function placement(
  state: GameState,
  owner: PlayerId,
  sentinelId: unknown,
  queued: boolean,
) {
  const sentinel = state.entities.find(
    (e) =>
      e.id === sentinelId &&
      !isFrozen(state, e) &&
      e.owner === owner &&
      !e.tunnel &&
      (e.kind === "soldier" || e.kind === "shielded-sentinel") &&
      e.health > 0,
  );
  if (!sentinel)
    return { ok: false, reason: "Select one of your Sentinels." } as const;
  const tileX = Math.floor(sentinel.x / TILE),
    tileY = Math.floor(sentinel.y / TILE);
  if (inVantageBuildRadius(state, tileX, tileY))
    return { ok: false, reason: "Too close to a vantage point." } as const;
  // A mine inside the enemy's build area could only be found by their build
  // preview refusing the tile, so none may be laid there (see #102).
  if (inBuildArea(state, owner === 0 ? 1 : 0, tileX, tileY))
    return { ok: false, reason: "Too close to the enemy base." } as const;
  // Only the owner's own mines count: enemy mines stay hidden, so refusing a
  // tile because of one would turn this check into a mine detector.
  if (
    state.mines.some(
      (m) => m.owner === owner && m.tileX === tileX && m.tileY === tileY,
    )
  )
    return { ok: false, reason: "This tile already has a mine." } as const;
  // Enemy ground units cannot enter this player's own trench, so a mine there
  // could never trigger and would hold a mine slot forever. Digging a trench
  // on a friendly mine is refused for the same reason (systems/trenches.ts).
  if (trenchAt(state, tileX, tileY)?.owner === owner)
    return {
      ok: false,
      reason: "Mines cannot go in your own trench.",
    } as const;
  if (
    queued &&
    state.commands.some(
      (c) =>
        c.playerId === owner &&
        c.type === "dig-trench" &&
        c.tileX === tileX &&
        c.tileY === tileY,
    )
  )
    return { ok: false, reason: "A trench is queued on this tile." } as const;
  const pending = queued
    ? state.commands.filter(
        (c) => c.playerId === owner && c.type === "place-mine",
      )
    : [];
  if (
    pending.some((c) => c.type === "place-mine" && c.sentinelId === sentinelId)
  )
    return { ok: false, reason: "Mine placement is already queued." } as const;
  if (
    pending.length + state.mines.filter((m) => m.owner === owner).length >=
    MINE_LIMIT
  )
    return { ok: false, reason: "Active mine limit reached." } as const;
  const credits = queued
    ? availableCredits(state, owner)
    : state.players[owner].credits;
  if (credits < MINE_COST)
    return { ok: false, reason: "Not enough credits." } as const;
  return { ok: true, mine: { owner, tileX, tileY } } as const;
}

export function validateMine(
  state: GameState,
  owner: PlayerId,
  sentinelId: unknown,
): CommandResult {
  const result = placement(state, owner, sentinelId, true);
  return result.ok ? { ok: true } : result;
}

export function placeMine(
  state: GameState,
  owner: PlayerId,
  sentinelId: number,
): void {
  const result = placement(state, owner, sentinelId, false);
  if (!result.ok) return;
  state.players[owner].credits -= MINE_COST;
  state.mines.push(result.mine);
}

export function resolveMines(
  state: GameState,
  observer?: DamageObserver,
): void {
  if (!state.mines.length) return;
  state.mines = state.mines.filter((mine) => {
    const target = state.entities.find(
      (e) =>
        e.owner !== mine.owner &&
        isGroundUnit(e) &&
        // Ships sail under bridge tiles, so a mine on a bridge must only
        // trigger for land units crossing it, not for ships passing below.
        domainOf(e.kind) === "ground" &&
        e.health > 0 &&
        sameTile(e, mine.tileX, mine.tileY),
    );
    if (!target) return true;
    applyDamage(target, MINE_DAMAGE, observer);
    return false;
  });
}
