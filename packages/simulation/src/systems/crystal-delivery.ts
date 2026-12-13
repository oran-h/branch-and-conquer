import {
  TILE,
  type Entity,
  type GameState,
  type Order,
  type Point,
} from "@bac/shared";
import { FOOTPRINT, tileCenter } from "@bac/content";
import { event } from "../events";
import { findPathTo, walkable } from "../pathfinding";
import { move, moveIntoArea, occupiedTiles } from "./movement";
import { carriedCreditValue } from "./harvesting";
import {
  claimedParkedTiles,
  claimedUnloadTiles,
  harvesterBodiesOverlap,
  stackedParkedBody,
  tileIndex,
} from "./harvester-slots";

type HarvestOrder = Extract<Order, { type: "harvest" | "return-cargo" }>;
type Depot = Entity & { kind: "headquarters" | "refinery" | "port" };

function canDeliver(point: Point, depot: Depot): boolean {
  const dx = Math.abs(point.x - depot.x);
  const dy = Math.abs(point.y - depot.y);
  if (depot.kind === "headquarters" && Math.hypot(dx, dy) <= 2600) return true;
  const edge = (FOOTPRINT[depot.kind] + 0.5) * TILE;
  return Math.hypot(Math.max(0, dx - edge), Math.max(0, dy - edge)) <= TILE;
}

function ownerDepots(state: GameState, owner: Entity["owner"]): Depot[] {
  return state.entities.filter(
    (candidate): candidate is Depot =>
      (candidate.kind === "headquarters" ||
        candidate.kind === "refinery" ||
        (state.mode === "naval" && candidate.kind === "port")) &&
      candidate.owner === owner &&
      candidate.health > 0 &&
      candidate.construction === 0,
  );
}

/**
 * After a depleted-field unload, walk the higher-id parked Harvester off a
 * body-overlapping apron nest onto a free delivery stand (#908). Immediate
 * credit delivery stays unchanged; when no free stand exists the search stops
 * without thrashing. Movers still pass through (#226).
 */
export function separateParkedUnload(state: GameState, entity: Entity): void {
  const stacked = stackedParkedBody(state, entity);
  const route = entity.movement;
  if (!stacked) {
    // Nest cleared: drop a leftover separation path so the stand counts as
    // parked again for later claims.
    if (route?.pathGoal.startsWith("unload-sep:")) {
      route.path = [];
      route.pathGoal = "";
      route.blockedTicks = 0;
    }
    return;
  }
  const depots = ownerDepots(state, entity.owner);
  if (!depots.length) return;
  const reserved = claimedUnloadTiles(state, entity);
  const parked = claimedParkedTiles(state, entity);
  moveIntoArea(state, entity, `unload-sep:${stacked.id}`, (point: Point) => {
    if (!depots.some((depot) => canDeliver(point, depot))) return false;
    const index = tileIndex(state, point);
    if (reserved.has(index) || parked.has(index)) return false;
    return !harvesterBodiesOverlap({ kind: entity.kind, ...point }, stacked);
  });
}

/**
 * Search once for the closest unloading tile by path distance. Equal paths
 * follow the navigation neighbor order. If depots share a tile, lowest ID wins.
 * Friendly Harvester stands and committed delivery destinations are avoided so
 * several units do not park on one apron tile (#908); when every free goal is
 * unreachable the search falls back to any unload tile so delivery continues.
 */
function planDelivery(
  state: GameState,
  entity: Entity,
  order: HarvestOrder,
  depots: Depot[],
): void {
  const route = entity.movement!;
  delete order.delivery;
  const { width } = state.map;
  const goals = new Map<number, Depot>();
  for (const depot of depots.sort((a, b) => a.id - b.id)) {
    const ring = FOOTPRINT[depot.kind] + 1;
    const cx = Math.floor(depot.x / TILE);
    const cy = Math.floor(depot.y / TILE);
    for (let y = cy - ring; y <= cy + ring; y++)
      for (let x = cx - ring; x <= cx + ring; x++) {
        const index = y * width + x;
        if (
          !goals.has(index) &&
          walkable(state, x, y) &&
          canDeliver(tileCenter(x, y), depot)
        )
          goals.set(index, depot);
      }
  }
  const indexOf = (point: Point) => tileIndex(state, point);
  const isGoal = (point: Point) => goals.has(indexOf(point));
  const reserved = claimedUnloadTiles(state, entity);
  const traffic =
    route.blockedTicks >= 20 ? occupiedTiles(state, entity) : new Set<number>();
  const freeGoal = (point: Point) =>
    isGoal(point) &&
    !reserved.has(indexOf(point)) &&
    !traffic.has(indexOf(point));
  let path = findPathTo(state, entity, freeGoal, traffic);
  if (!path.length) path = findPathTo(state, entity, isGoal, traffic);
  if (!path.length) path = findPathTo(state, entity, isGoal);
  route.path = path;
  route.blockedTicks = 0;
  const destination = route.path.at(-1);
  if (!destination) return;
  const x = Math.floor(destination.x / TILE);
  const y = Math.floor(destination.y / TILE);
  order.delivery = { buildingId: goals.get(y * width + x)!.id, destination };
  route.pathGoal = `${x},${y}`;
}

export function deliverCargo(
  state: GameState,
  entity: Entity,
  order: HarvestOrder,
): boolean {
  const route = entity.movement;
  if (!route) return false;
  const depots = ownerDepots(state, entity.owner);
  let depot = depots.find(
    (candidate) => candidate.id === order.delivery?.buildingId,
  );
  if (
    !depot ||
    ((route.path.length === 0 || route.blockedTicks >= 20) &&
      !canDeliver(entity, depot))
  ) {
    planDelivery(state, entity, order, depots);
    depot = depots.find(
      (candidate) => candidate.id === order.delivery?.buildingId,
    );
  }
  if (!depot || !order.delivery) return false;
  if (!canDeliver(entity, depot)) {
    move(state, entity, order.delivery.destination);
    return false;
  }

  const amount = carriedCreditValue(entity);
  state.players[entity.owner].credits += amount;
  state.players[entity.owner].gathered += amount;
  entity.cargo = 0;
  entity.cargoValue = 0;
  route.path = [];
  route.pathGoal = "";
  route.blockedTicks = 0;
  delete order.delivery;
  event(
    state,
    { type: "delivered", amount, receiverKind: depot.kind },
    entity,
    depot,
  );
  return true;
}
