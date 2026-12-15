import { RALLY_CATEGORIES } from "@bac/content";
import {
  TILE,
  type CommandResult,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { headquarters } from "../entities";
import { pointExplored } from "../observation";
import { walkable } from "../pathfinding";

type RallyCommand = Extract<GameCommand, { type: "set-rally" }>;
type ClearRallyCommand = Extract<GameCommand, { type: "clear-rally" }>;

const isCategory = (value: unknown) =>
  (RALLY_CATEGORIES as readonly unknown[]).includes(value);

/**
 * Whether new units of `owner` can gather at `p`. A tile only the owner's
 * infantry can stand on (its own trench) counts too (#506): infantry take the
 * trench and vehicles take the nearest open formation slot.
 */
function walkablePoint(state: GameState, owner: PlayerId, p: Point): boolean {
  const tileX = Math.floor(p.x / TILE),
    tileY = Math.floor(p.y / TILE);
  return (
    walkable(state, tileX, tileY) ||
    walkable(state, tileX, tileY, { kind: "soldier", owner })
  );
}

function ownHeadquarters(state: GameState, c: Record<string, unknown>) {
  const hq = state.entities.find((e) => e.id === c.headquartersId);
  return hq && hq.owner === c.playerId && hq.kind === "headquarters"
    ? hq
    : undefined;
}

/**
 * Rally points must be integer world positions on a walkable tile. A
 * category (#544), when given, must be one with its own rally point.
 */
export function validateRally(
  state: GameState,
  c: Record<string, unknown>,
): CommandResult {
  const hq = ownHeadquarters(state, c);
  if (!hq) return { ok: false, reason: "Select your headquarters." };
  if (c.category !== undefined && !isCategory(c.category))
    return { ok: false, reason: "Choose infantry or vehicles." };
  const p = c.destination as Point | undefined;
  if (
    !p ||
    typeof p !== "object" ||
    !Number.isSafeInteger(p.x) ||
    !Number.isSafeInteger(p.y) ||
    p.x < 0 ||
    p.y < 0 ||
    p.x >= state.map.width * TILE ||
    p.y >= state.map.height * TILE
  )
    return { ok: false, reason: "Rally point is outside the battlefield." };
  // A category point is new (#544): it may only reveal explored ground.
  if (c.category !== undefined && !pointExplored(state, hq.owner, p))
    return { ok: false, reason: "Choose explored ground." };
  if (!walkablePoint(state, hq.owner, p))
    return { ok: false, reason: "Units cannot rally there." };
  return { ok: true };
}

export function applyRally(state: GameState, command: RallyCommand): void {
  const hq = headquarters(state, command.playerId);
  if (!hq || hq.id !== command.headquartersId) return;
  if (!walkablePoint(state, hq.owner, command.destination)) return;
  const point = { x: command.destination.x, y: command.destination.y };
  if (command.category === undefined) hq.rally = point;
  else (hq.rallyOverrides ??= {})[command.category] = point;
}

/** Clearing needs the player's headquarters and a category that is set. */
export function validateClearRally(
  state: GameState,
  c: Record<string, unknown>,
): CommandResult {
  const hq = ownHeadquarters(state, c);
  if (!hq) return { ok: false, reason: "Select your headquarters." };
  if (!isCategory(c.category))
    return { ok: false, reason: "Choose infantry or vehicles." };
  if (!hq.rallyOverrides?.[c.category as ClearRallyCommand["category"]])
    return { ok: false, reason: "That rally point is not set." };
  return { ok: true };
}

export function applyClearRally(
  state: GameState,
  command: ClearRallyCommand,
): void {
  const hq = headquarters(state, command.playerId);
  if (!hq || hq.id !== command.headquartersId || !hq.rallyOverrides) return;
  delete hq.rallyOverrides[command.category];
  if (Object.keys(hq.rallyOverrides).length === 0) delete hq.rallyOverrides;
}

/**
 * Rejects a snapshot whose per-category rally points (#544) the game could
 * not have set: only on a headquarters, at least one, each a known category
 * holding an integer point on the battlefield.
 */
export function restoreRallyOverrides(state: GameState): void {
  const invalid = () => new Error("Invalid rally points in snapshot");
  const width = state.map.width * TILE,
    height = state.map.height * TILE;
  for (const entity of state.entities) {
    if (!entity || !Object.hasOwn(entity, "rallyOverrides")) continue;
    const overrides: unknown = entity.rallyOverrides;
    if (
      entity.kind !== "headquarters" ||
      !overrides ||
      typeof overrides !== "object" ||
      Array.isArray(overrides)
    )
      throw invalid();
    const entries = Object.entries(overrides);
    if (entries.length === 0) throw invalid();
    for (const [category, point] of entries) {
      const p = point as Partial<Point> | null;
      if (
        !isCategory(category) ||
        !p ||
        typeof p !== "object" ||
        !Number.isSafeInteger(p.x) ||
        !Number.isSafeInteger(p.y) ||
        p.x! < 0 ||
        p.y! < 0 ||
        p.x! >= width ||
        p.y! >= height
      )
        throw invalid();
    }
  }
}
