import {
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { SUPPLY_DROP, tileCenter } from "@bac/content";
import { distance } from "@bac/simulation";

/** Fighters the opponent commits to an announced or landed crate. */
const SQUAD_SIZE = 3;

function orderedToSite(unit: Entity, site: Point): boolean {
  return (
    unit.order.type === "attack-move" &&
    Math.abs(unit.order.destination.x - site.x) <= TILE &&
    Math.abs(unit.order.destination.y - site.y) <= TILE
  );
}

/** Existing crate orders/holders, derived from state so no AI memory is needed. */
export function committedToSupplyDrop(
  state: Readonly<GameState>,
  unit: Entity,
): boolean {
  if (!state.supplyDrop) return false;
  const site = tileCenter(state.supplyDrop.tileX, state.supplyDrop.tileY);
  return (
    orderedToSite(unit, site) || distance(unit, site) <= SUPPLY_DROP.radius
  );
}

/** Keep only the objective squad; incidental nearby fighters remain available. */
export function retainedSupplyDropSquad(
  state: Readonly<GameState>,
  fighters: readonly Entity[],
  busy: ReadonlySet<number>,
): Set<number> {
  if (!state.supplyDrop) return new Set();
  const site = tileCenter(state.supplyDrop.tileX, state.supplyDrop.tileY);
  return new Set(
    fighters
      .filter(
        (e) =>
          !busy.has(e.id) &&
          (e.order.type === "idle" || e.order.type === "attack-move") &&
          committedToSupplyDrop(state, e),
      )
      .sort(
        (a, b) =>
          Number(orderedToSite(b, site)) - Number(orderedToSite(a, site)) ||
          distance(a, site) - distance(b, site) ||
          a.id - b.id,
      )
      .slice(0, SQUAD_SIZE)
      .map((e) => e.id),
  );
}

/**
 * Orders idle fighters to the current supply crate with attack-move until
 * `SQUAD_SIZE` are committed. Stateless: a fighter counts as committed while
 * its attack-move ends within one tile of the site or while it stands in the
 * capture radius, so a restored snapshot yields the same orders. The caller
 * passes its own observation (`observe`), which keeps the crate's site and
 * timing public, and skips this while its headquarters is threatened.
 */
export function supplyDropCommands(
  state: Readonly<GameState>,
  playerId: PlayerId,
  fighters: readonly Entity[],
): GameCommand[] {
  const drop = state.supplyDrop;
  if (!drop) return [];
  const site = tileCenter(drop.tileX, drop.tileY);
  const committed = (e: Entity) => committedToSupplyDrop(state, e);
  const needed = SQUAD_SIZE - fighters.filter(committed).length;
  if (needed <= 0) return [];
  const squad = fighters
    .filter((e) => e.order.type === "idle" && !committed(e))
    .sort((a, b) => distance(a, site) - distance(b, site) || a.id - b.id)
    .slice(0, needed);
  if (!squad.length) return [];
  return [
    {
      playerId,
      tick: state.tick,
      type: "attack-move",
      entityIds: squad.map((e) => e.id),
      destination: site,
    },
  ];
}
