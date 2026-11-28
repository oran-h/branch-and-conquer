import { ROBOT_DOG_DISARM_TICKS, tileCenter } from "@bac/content";
import type { Entity, GameCommand, GameState, PlayerId } from "@bac/shared";
import { event } from "../events";
import { distance } from "../geometry";
import { canObserveEnemyMineTile, canObserveMine } from "../observation";
import { advanceMoveOrder, setOrder } from "../orders";
import { advanceWaypoint, ARRIVAL_DISTANCE, move } from "./movement";
import { nextDisarmWaypoint, updateKnownMineTiles } from "./robot-dog-route";

const RETRY_TICKS = 10;
type DisarmCommand = Extract<GameCommand, { type: "disarm-mine" }>;

export function disarmTarget(
  state: GameState,
  owner: PlayerId,
  dogId: unknown,
  mineId: unknown,
) {
  const dog = state.entities.find(
    (e) =>
      e.id === dogId &&
      e.owner === owner &&
      e.kind === "robot-dog" &&
      e.health > 0,
  );
  if (!dog)
    return { ok: false, reason: "Select one of your Robot Dogs." } as const;
  const mine = Number.isSafeInteger(mineId)
    ? state.mines.find(
        (m) =>
          m.id === mineId &&
          m.owner !== owner &&
          canObserveMine(state, owner, m),
      )
    : undefined;
  if (!mine)
    return { ok: false, reason: "Choose a detected enemy mine." } as const;
  return { ok: true, dog, mine } as const;
}

export function orderDisarm(state: GameState, command: DisarmCommand): void {
  const result = disarmTarget(
    state,
    command.playerId,
    command.dogId,
    command.mineId,
  );
  if (!result.ok) return;
  const { dog, mine } = result;
  if (dog.order.type === "disarm-mine" && dog.order.mineId === command.mineId)
    return; // Repeating the same click preserves both travel and disarm progress.
  setOrder(dog, {
    type: "disarm-mine",
    mineId: command.mineId,
    mineTile: { tileX: mine.tileX, tileY: mine.tileY },
    completesAt: null,
  });
}

export function updateRobotDog(state: GameState, dog: Entity): void {
  const order = dog.order;
  if (order.type === "move" || order.type === "attack-move") {
    const result = move(state, dog, order.destination);
    if (result === "arrived" || result === "unreachable") advanceMoveOrder(dog);
    return;
  }
  if (order.type !== "disarm-mine" || order.completesAt !== null) return;
  const { mineTile } = order;
  const route = dog.movement!;
  if (
    canObserveEnemyMineTile(state, dog.owner, mineTile) &&
    !state.mines.some(
      (mine) =>
        mine.id === order.mineId &&
        mine.tileX === mineTile.tileX &&
        mine.tileY === mineTile.tileY &&
        mine.owner !== dog.owner,
    )
  ) {
    setOrder(dog, { type: "idle" });
    return;
  }
  const blockedMines = updateKnownMineTiles(state, dog, order);
  let waypoint = route.path[0];
  if (!waypoint) {
    if (route.blockedTicks > 0 && (state.tick + dog.id) % RETRY_TICKS !== 0)
      return;
    const next = nextDisarmWaypoint(state, dog, mineTile, blockedMines);
    if (!next) {
      route.blockedTicks = 1;
      return;
    }
    route.blockedTicks = 0;
    if (distance(dog, next) < ARRIVAL_DISTANCE) {
      const target = tileCenter(mineTile.tileX, mineTile.tileY);
      dog.facing = Math.atan2(target.y - dog.y, target.x - dog.x);
      order.completesAt = state.tick + ROBOT_DOG_DISARM_TICKS;
      delete order.knownMineTiles;
      return;
    }
    waypoint = next;
    route.path = [next];
  }
  const reached = advanceWaypoint(
    state,
    dog,
    waypoint,
    (x, y) =>
      (x !== mineTile.tileX || y !== mineTile.tileY) &&
      !blockedMines.has(y * state.map.width + x),
  );
  if (reached || route.blockedTicks > 0) route.path = [];
}

/** Finish after damage resolves so a lethal hit on the last tick can detonate the mine. */
export function resolveDisarming(state: GameState): void {
  const dogs = state.entities.filter((e) => e.order.type === "disarm-mine");
  for (const dog of dogs) {
    const order = dog.order;
    if (
      dog.health > 0 ||
      order.type !== "disarm-mine" ||
      order.completesAt === null
    )
      continue;
    const index = state.mines.findIndex((m) => m.id === order.mineId);
    if (index === -1) continue;
    const [mine] = state.mines.splice(index, 1);
    event(
      state,
      "mine-disarm-blast",
      dog,
      tileCenter(mine!.tileX, mine!.tileY),
    );
  }
  for (const dog of dogs) {
    const order = dog.order;
    if (
      dog.health <= 0 ||
      order.type !== "disarm-mine" ||
      order.completesAt === null
    )
      continue;
    const index = state.mines.findIndex((m) => m.id === order.mineId);
    if (index !== -1 && state.tick < order.completesAt) continue;
    if (index !== -1) state.mines.splice(index, 1);
    setOrder(dog, { type: "idle" });
  }
}
