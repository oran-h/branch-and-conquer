import { GARRISON, GARRISON_SITES, tileCenter } from "@bac/content";
import {
  TILE,
  type Entity,
  type GameState,
  type Garrison,
  type PlayerId,
  type Point,
} from "@bac/shared";

/** A Sandbox (#725) plays on the Skirmish battlefield, strongpoints included. */
export function hasSkirmishStrongpoints(
  state: Pick<GameState, "mode" | "map">,
): boolean {
  return (
    (state.mode === undefined || state.mode === "sandbox") &&
    (state.map.id ?? "verdant-divide") === "verdant-divide"
  );
}

export function createGarrisons(state: Readonly<GameState>): Garrison[] {
  if (!hasSkirmishStrongpoints(state)) return [];
  return GARRISON_SITES.map((site, index) => ({
    id: index + 1,
    ...tileCenter(site.tileX, site.tileY),
    health: GARRISON.health,
    owner: null,
    occupants: [],
    exitBlocked: false,
  }));
}

export function garrisonOf(
  state: Readonly<GameState>,
  id: unknown,
): Garrison | undefined {
  return (state.garrisons ?? []).find((building) => building.id === id);
}

export function garrisonCovers(
  building: Garrison,
  x: number,
  y: number,
): boolean {
  return (
    Math.abs(Math.floor(building.x / TILE) - x) <= GARRISON.halfTiles &&
    Math.abs(Math.floor(building.y / TILE) - y) <= GARRISON.halfTiles
  );
}

export function garrisonAt(
  state: Readonly<GameState>,
  x: number,
  y: number,
): Garrison | undefined {
  return (state.garrisons ?? []).find(
    (building) => building.health > 0 && garrisonCovers(building, x, y),
  );
}

/** Membership is represented only here, never by an invisible surface entity. */
export function garrisonOccupants(state: Readonly<GameState>): Entity[] {
  return (state.garrisons ?? []).flatMap((building) => building.occupants);
}

export function countGarrisonOccupants(
  state: Readonly<GameState>,
  owner: PlayerId,
): number {
  return garrisonOccupants(state).filter(
    (unit) => unit.owner === owner && unit.health > 0,
  ).length;
}

/** Stable row-major ring immediately outside the shell, never a distant teleport. */
export function garrisonDoorways(
  building: Garrison,
): { tileX: number; tileY: number }[] {
  const x = Math.floor(building.x / TILE),
    y = Math.floor(building.y / TILE);
  const ring = GARRISON.halfTiles + 1;
  const result = [];
  for (let dy = -ring; dy <= ring; dy++)
    for (let dx = -ring; dx <= ring; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) === ring)
        result.push({ tileX: x + dx, tileY: y + dy });
    }
  return result;
}

/** Distance to the square shell, shared by weapons and area effects. */
export function garrisonDistance(building: Garrison, point: Point): number {
  const half = (GARRISON.halfTiles + 0.5) * TILE;
  const dx = Math.max(0, Math.abs(point.x - building.x) - half);
  const dy = Math.max(0, Math.abs(point.y - building.y) - half);
  return Math.hypot(dx, dy);
}
