import {
  TILE,
  type BridgeSpan,
  type Entity,
  type GameState,
} from "@bac/shared";
import { DEFINITIONS, FOOTPRINT } from "@bac/content";
import { footprintCovers, isBuilding, tileOf } from "../buildings/occupancy";
import { canObserve } from "../observation";
import { seesTile } from "./vision";
import { reconSees } from "./recon";
import { garrisonOccupants, garrisonOf } from "../garrisons/state";
import { shellSpotted } from "../garrisons/combat";

/**
 * Whether one of `owner`'s living units or buildings currently sees
 * `target`: the tile it stands on (a building: any tile of its footprint)
 * is within that entity's sight, measured as exploration measures it. Each
 * spotter uses its sight, never its weapon range, so long-range weapons
 * cannot spot for each other across the map. Ground explored earlier does
 * not count. A recon drone (#370) of `owner` spots what is inside its live
 * sight, as agreed on #370: a recon pass can call in Artillery.
 */
export function spotted(
  state: Readonly<GameState>,
  owner: Entity["owner"],
  target: Entity,
): boolean {
  const tiles: [number, number][] = [];
  const { tileX, tileY } = tileOf(target);
  if (!isBuilding(target)) tiles.push([tileX, tileY]);
  else {
    const half = FOOTPRINT[target.kind];
    for (let y = tileY - half; y <= tileY + half; y++)
      for (let x = tileX - half; x <= tileX + half; x++)
        if (footprintCovers(target, x, y)) tiles.push([x, y]);
  }
  if (reconSees(state, owner, target)) return true;
  return unitsSee(state, owner, tiles);
}

/** Whether one of `owner`'s living units or buildings sees any of `tiles`. */
function unitsSee(
  state: Readonly<GameState>,
  owner: Entity["owner"],
  tiles: readonly (readonly [number, number])[],
): boolean {
  return [...state.entities, ...garrisonOccupants(state)].some(
    (e) =>
      e.owner === owner &&
      e.health > 0 &&
      tiles.some(([x, y]) => seesTile(e, x, y)),
  );
}

/**
 * Whether `owner` currently sees at least one tile of a bridge span (#594),
 * by the same rule as `spotted`: a living unit or building with the tile's
 * centre in its sight, or a recon drone's live sight. Explored ground does
 * not count.
 */
export function bridgeSpotted(
  state: Readonly<GameState>,
  owner: Entity["owner"],
  span: Readonly<BridgeSpan>,
): boolean {
  const { width } = state.map;
  const tiles = span.tiles.map((tile) => {
    const x = tile % width;
    return [x, (tile - x) / width] as const;
  });
  if (
    tiles.some(([x, y]) =>
      reconSees(state, owner, {
        x: x * TILE + TILE / 2,
        y: y * TILE + TILE / 2,
      }),
    )
  )
    return true;
  return unitsSee(state, owner, tiles);
}

/**
 * For a weapon that needs a spotter and has an attack or attack-bridge order:
 * whether it may fire on its target now ("firing") or is holding fire
 * because nobody of its side currently sees the target ("needs-spotter").
 * Undefined otherwise. It reads only what the owner knows: its own units and
 * an observed target or intact bridge.
 */
export function siegeStatus(
  state: Readonly<GameState>,
  entity: Entity,
): "firing" | "needs-spotter" | undefined {
  if (!DEFINITIONS[entity.kind].needsSpotter) return undefined;
  if (entity.order.type === "attack-bridge") {
    const bridgeId = entity.order.bridgeId;
    const span = state.bridges.find((s) => s.id === bridgeId && s.health > 0);
    if (!span) return undefined;
    return bridgeSpotted(state, entity.owner, span)
      ? "firing"
      : "needs-spotter";
  }
  if (entity.order.type === "attack-garrison") {
    const building = garrisonOf(state, entity.order.garrisonId);
    if (!building || building.health <= 0) return undefined;
    return shellSpotted(state, entity.owner, building)
      ? "firing"
      : "needs-spotter";
  }
  if (entity.order.type !== "attack") return undefined;
  const targetId = entity.order.targetId;
  const target = state.entities.find(
    (e) =>
      e.id === targetId && e.health > 0 && canObserve(state, entity.owner, e),
  );
  if (!target) return undefined;
  return spotted(state, entity.owner, target) ? "firing" : "needs-spotter";
}
