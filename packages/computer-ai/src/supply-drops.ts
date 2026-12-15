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

function orderedToSite(
  order: Entity["order"] | GameCommand,
  site: Point,
): boolean {
  return (
    order.type === "attack-move" &&
    Math.abs(order.destination.x - site.x) <= TILE &&
    Math.abs(order.destination.y - site.y) <= TILE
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
    orderedToSite(unit.order, site) ||
    distance(unit, site) <= SUPPLY_DROP.radius
  );
}

/** Accepted future orders/waypoints occupy slots until applied or cleared. */
export function pendingSupplyDropSquad(
  state: Readonly<GameState>,
  playerId: PlayerId,
  fighters: readonly Entity[],
): Set<number> {
  if (!state.supplyDrop) return new Set();
  const site = tileCenter(state.supplyDrop.tileX, state.supplyDrop.tileY);
  const own = new Set(
    fighters
      .filter((e) => e.owner === playerId && e.health > 0)
      .map((e) => e.id),
  );
  const pending = new Set(
    fighters
      .filter(
        (e) =>
          own.has(e.id) &&
          e.waypoints?.some((order) => orderedToSite(order, site)),
      )
      .map((e) => e.id),
  );
  for (const command of state.commands)
    if (
      command.playerId === playerId &&
      command.type === "attack-move" &&
      orderedToSite(command, site)
    )
      for (const id of command.entityIds) if (own.has(id)) pending.add(id);
  return pending;
}

/** Keep only the objective squad; incidental nearby fighters remain available. */
export function retainedSupplyDropSquad(
  state: Readonly<GameState>,
  fighters: readonly Entity[],
  busy: ReadonlySet<number>,
  pending: ReadonlySet<number> = new Set(),
): Set<number> {
  if (!state.supplyDrop) return new Set();
  const site = tileCenter(state.supplyDrop.tileX, state.supplyDrop.tileY);
  return new Set([
    ...pending,
    ...fighters
      .filter(
        (e) =>
          !busy.has(e.id) &&
          !pending.has(e.id) &&
          (e.order.type === "idle" || e.order.type === "attack-move") &&
          committedToSupplyDrop(state, e),
      )
      .sort(
        (a, b) =>
          Number(orderedToSite(b.order, site)) -
            Number(orderedToSite(a.order, site)) ||
          distance(a, site) - distance(b, site) ||
          a.id - b.id,
      )
      .slice(0, Math.max(0, SQUAD_SIZE - pending.size))
      .map((e) => e.id),
  ]);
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
  pending: ReadonlySet<number> = new Set(),
): GameCommand[] {
  const drop = state.supplyDrop;
  if (!drop) return [];
  const site = tileCenter(drop.tileX, drop.tileY);
  const committed = (e: Entity) => committedToSupplyDrop(state, e);
  const committedIds = new Set([
    ...pending,
    ...fighters.filter(committed).map((e) => e.id),
  ]);
  const needed = SQUAD_SIZE - committedIds.size;
  if (needed <= 0) return [];
  const squad = fighters
    .filter((e) => e.order.type === "idle" && !committedIds.has(e.id))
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
