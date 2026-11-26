import {
  TILE,
  type CommandResult,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { headquarters } from "../entities";
import { walkable } from "../pathfinding";

type RallyCommand = Extract<GameCommand, { type: "set-rally" }>;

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

/** Rally points must be integer world positions on a walkable tile. */
export function validateRally(
  state: GameState,
  c: Record<string, unknown>,
): CommandResult {
  const hq = state.entities.find((e) => e.id === c.headquartersId);
  if (!hq || hq.owner !== c.playerId || hq.kind !== "headquarters")
    return { ok: false, reason: "Select your headquarters." };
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
  if (!walkablePoint(state, hq.owner, p))
    return { ok: false, reason: "Units cannot rally there." };
  return { ok: true };
}

export function applyRally(state: GameState, command: RallyCommand): void {
  const hq = headquarters(state, command.playerId);
  if (!hq || hq.id !== command.headquartersId) return;
  if (!walkablePoint(state, hq.owner, command.destination)) return;
  hq.rally = { x: command.destination.x, y: command.destination.y };
}
