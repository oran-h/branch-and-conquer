import {
  type CommandResult,
  type Entity,
  type GameCommand,
  type GameState,
} from "@bac/shared";
import { extractorClaim } from "../systems/extraction";
import { BUILD_COOLDOWN_TICKS, DEFINITIONS, tileCenter } from "@bac/content";
import { spawnEntity } from "../entities";
import { routeCrosses } from "../pathfinding";
import { routeClearance } from "../systems/movement";
import { redirectBlockedDestinations } from "./blocked-destinations";
import { clearEnemyMinesUnder } from "./enemy-mines";
import { evictFromFootprint } from "./footprint-eviction";
import { isBuilding } from "./occupancy";
import { footprintTiles, placementCheck } from "./placement";
import { cancelTunnel, tunnelForEntrance } from "../tunnels/construction";

/** The actual bought duration for a tunnel pair, or ordinary content duration. */
export function constructionTotal(
  state: Readonly<GameState>,
  entity: Entity,
): number {
  return (
    (entity.kind === "tunnel-entrance"
      ? tunnelForEntrance(state, entity.id)?.buildTicks
      : undefined) ?? DEFINITIONS[entity.kind].buildTicks
  );
}

type BuildCommand = Extract<GameCommand, { type: "build" }>;
type CancelBuildCommand = Extract<GameCommand, { type: "cancel-build" }>;

/** Places a building under construction, charging its cost and starting the cooldown. */
export function placeBuilding(state: GameState, command: BuildCommand): void {
  const { playerId: owner, buildingKind: kind, tileX, tileY } = command;
  if (
    !placementCheck(state, owner, kind, tileX, tileY, { includeQueued: false })
      .ok
  )
    return;
  const def = DEFINITIONS[kind];
  state.players[owner].credits -= def.cost;
  state.players[owner].nextBuildTick = state.tick + BUILD_COOLDOWN_TICKS;
  const building = spawnEntity(state, kind, owner, tileCenter(tileX, tileY));
  building.construction = def.buildTicks;
  // An extractor claims its field as soon as it is placed (#350).
  if (kind === "crystal-extractor") {
    const claim = extractorClaim(state, owner, tileX, tileY);
    if (claim.ok) building.extractsDepositId = claim.depositId;
  }
  const footprint = footprintTiles(kind, tileX, tileY);
  const footprintSites = footprint.map(({ x, y }) => ({ tileX: x, tileY: y }));
  // Only remote sites can stand on an enemy mine; for other kinds placement
  // already refused the tile, so this changes nothing.
  clearEnemyMinesUnder(state, owner, footprintSites);
  // A remote site may have been placed over a unit the builder couldn't see.
  evictFromFootprint(state, footprintSites);
  redirectBlockedDestinations(state, footprintSites);
  // Units whose planned route crosses the new footprint plan a new route.
  // Routes are straight lines between waypoints (#288), so check the lines.
  const blocked = new Set(footprint.map(({ x, y }) => y * state.map.width + x));
  for (const entity of state.entities)
    if (
      !!entity.movement?.path.length &&
      routeCrosses(
        state,
        entity,
        entity.movement.path,
        blocked,
        routeClearance(entity),
      )
    )
      entity.movement.path = [];
}

function constructionSite(
  state: Readonly<GameState>,
  owner: number,
  buildingId: unknown,
): Entity | undefined {
  return state.entities.find(
    (e) =>
      e.id === buildingId &&
      e.owner === owner &&
      isBuilding(e) &&
      e.kind !== "headquarters" &&
      e.construction > 0 &&
      e.health > 0,
  );
}

export function validateCancelBuild(
  state: Readonly<GameState>,
  owner: number,
  buildingId: unknown,
): CommandResult {
  return constructionSite(state, owner, buildingId)
    ? { ok: true }
    : { ok: false, reason: "Select one of your buildings under construction." };
}

/** Credits for the unbuilt part of a building still under construction. */
export function constructionRefund(site: Entity): number {
  const def = DEFINITIONS[site.kind];
  return Math.floor((def.cost * site.construction) / def.buildTicks);
}

/** Cancels construction and refunds the unbuilt part. The cooldown stays. */
export function cancelBuilding(
  state: GameState,
  command: CancelBuildCommand,
): void {
  const site = constructionSite(state, command.playerId, command.buildingId);
  if (!site) return;
  if (site.kind === "tunnel-entrance")
    return cancelTunnel(state, command.playerId, site.id);
  state.players[site.owner].credits += constructionRefund(site);
  state.entities = state.entities.filter((e) => e !== site);
}
