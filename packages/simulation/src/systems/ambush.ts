import { isFrozen } from "./pin";
import {
  TILE,
  type CommandResult,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { AMBUSH_RADIUS, canAttack, DEFINITIONS } from "@bac/content";
import { setOrder } from "../orders";
import { canObserve, pointExplored } from "../observation";
import { canTarget } from "../targeting";
import { autoTargetable } from "../target-rules";
import { sameBattlefield } from "../layers";
import { protectedTunnel } from "../tunnels/protection";
import { spotted } from "./siege";
import { event } from "../events";
import { garrisonOccupants } from "../garrisons/state";

/** Armed mobile combat units on the surface share the same command rules. */
export function canAmbush(entity: Entity): boolean {
  return (
    entity.health > 0 &&
    entity.kind !== "cryo-trooper" &&
    !entity.tunnel &&
    entity.movement !== undefined &&
    entity.weapon !== undefined &&
    DEFINITIONS[entity.kind].category === "unit" &&
    DEFINITIONS[entity.kind].behavior === "combat" &&
    canAttack(entity.kind)
  );
}

function validIds(ids: unknown): ids is number[] {
  return (
    Array.isArray(ids) &&
    ids.length > 0 &&
    ids.length <= 200 &&
    Array.from(ids).every((id) => Number.isSafeInteger(id) && id > 0)
  );
}

function validCenter(
  state: Readonly<GameState>,
  center: unknown,
): center is Point {
  if (!center || typeof center !== "object" || Array.isArray(center))
    return false;
  const point = center as Point;
  return (
    Object.keys(point).length === 2 &&
    Number.isSafeInteger(point.x) &&
    Number.isSafeInteger(point.y) &&
    point.x >= 0 &&
    point.y >= 0 &&
    point.x < state.map.width * TILE &&
    point.y < state.map.height * TILE
  );
}

export function ambushCheck(
  state: Readonly<GameState>,
  owner: PlayerId,
  ids: unknown,
  center?: unknown,
  cancel = false,
): CommandResult {
  if (!validIds(ids))
    return { ok: false, reason: "Select at least one combat unit." };
  const units = ids.map((id) =>
    state.entities.find((entity) => entity.id === id),
  );
  if (units.some((unit) => !unit || unit.owner !== owner || !canAmbush(unit)))
    return {
      ok: false,
      reason: "Select only your armed surface combat units.",
    };
  if (cancel)
    return units.some((unit) => unit!.ambush)
      ? { ok: true }
      : { ok: false, reason: "Selected units have no armed ambush." };
  if (!validCenter(state, center))
    return {
      ok: false,
      reason: "Choose an ambush zone inside the battlefield.",
    };
  if (!pointExplored(state, owner, center))
    return { ok: false, reason: "Choose an explored ambush zone." };
  if ((state.players[owner].nextAmbushId ?? 1) >= Number.MAX_SAFE_INTEGER)
    return { ok: false, reason: "Ambush group limit reached." };
  return { ok: true };
}

type AmbushCommand = Extract<
  GameCommand,
  { type: "set-ambush" | "cancel-ambush" }
>;

/** Recheck at execution, so delayed orders never arm a dead or transported unit. */
export function applyAmbush(state: GameState, command: AmbushCommand): void {
  const cancel = command.type === "cancel-ambush";
  const center = command.type === "set-ambush" ? command.center : undefined;
  if (
    !ambushCheck(state, command.playerId, command.entityIds, center, cancel).ok
  )
    return;
  const ids = new Set(command.entityIds);
  const units = state.entities.filter((entity) => ids.has(entity.id));
  if (cancel) {
    for (const unit of units) delete unit.ambush;
    return;
  }
  const player = state.players[command.playerId];
  const id = player.nextAmbushId ?? 1;
  player.nextAmbushId = id + 1;
  for (const unit of units) {
    setOrder(unit, { type: "idle" });
    unit.ambush = { id, center: { ...center! } };
  }
}

/** Snapshot the release decisions before any squad fires or moves this tick. */
export function resolveAmbushes(state: GameState): void {
  const groups = new Map<string, Entity[]>();
  for (const entity of state.entities) {
    if (!entity.ambush || isFrozen(state, entity)) continue;
    if (!canAmbush(entity) || entity.order.type !== "idle") {
      delete entity.ambush;
      continue;
    }
    const key = `${entity.owner}:${entity.ambush.id}`;
    const group = groups.get(key) ?? [];
    group.push(entity);
    groups.set(key, group);
  }
  const ordered = [...groups.values()].sort(
    (a, b) => a[0]!.owner - b[0]!.owner || a[0]!.ambush!.id - b[0]!.ambush!.id,
  );
  for (const members of ordered) {
    const first = members.reduce((a, b) => (a.id < b.id ? a : b));
    const center = first.ambush!.center;
    const triggered = state.entities.some(
      (target) =>
        target.owner !== first.owner &&
        target.health > 0 &&
        (target.x - center.x) ** 2 + (target.y - center.y) ** 2 <=
          AMBUSH_RADIUS ** 2 &&
        canObserve(state, first.owner, target) &&
        !protectedTunnel(state, target) &&
        members.some(
          (watcher) =>
            sameBattlefield(watcher, target) &&
            canTarget(watcher, target) &&
            autoTargetable(watcher.kind, target.kind) &&
            (!DEFINITIONS[watcher.kind].needsSpotter ||
              spotted(state, watcher.owner, target)),
        ),
    );
    if (!triggered) continue;
    for (const member of members) delete member.ambush;
    event(state, "ambush-triggered", first, center);
  }
}

/** Old saves have no armed metadata. New identities and zones must agree. */
export function restoreAmbushes(state: GameState): void {
  const invalid = () => new Error("Invalid ambush state in snapshot");
  for (const player of state.players) {
    const next = player.nextAmbushId;
    if (next === undefined) continue;
    if (!Number.isSafeInteger(next) || next < 1) throw invalid();
    // Main's migrations normalize base player fields first. The lazy Ambush
    // counter is appended after them during play, so restore keeps that order
    // too for the existing JSON-based state hash.
    delete player.nextAmbushId;
    player.nextAmbushId = next;
  }
  const groups = new Map<string, Point>();
  for (const entity of state.entities) {
    if (!Object.hasOwn(entity, "ambush")) continue;
    const armed = entity.ambush;
    if (
      !armed ||
      typeof armed !== "object" ||
      Array.isArray(armed) ||
      Object.keys(armed).length !== 2 ||
      !Number.isSafeInteger(armed.id) ||
      armed.id < 1 ||
      armed.id >= (state.players[entity.owner].nextAmbushId ?? 1) ||
      !validCenter(state, armed.center) ||
      !pointExplored(state, entity.owner, armed.center) ||
      !canAmbush(entity) ||
      entity.order.type !== "idle" ||
      entity.movement!.path.length ||
      entity.movement!.pathGoal !== "" ||
      entity.waypoints?.length
    )
      throw invalid();
    const key = `${entity.owner}:${armed.id}`;
    const previous = groups.get(key);
    if (
      previous &&
      (previous.x !== armed.center.x || previous.y !== armed.center.y)
    )
      throw invalid();
    groups.set(key, armed.center);
  }
  // Only a unit on the field can be armed. Every way into a container is a
  // new order, which clears the ambush (#915): cable car riders, Troop
  // Transport passengers, strongpoint occupants and Repair Depot vehicles.
  const contained = [
    ...(state.cableCar?.journey?.passengers ?? []),
    ...state.entities.flatMap((entity) => entity.passengers ?? []),
    ...garrisonOccupants(state),
    ...state.entities.flatMap((entity) =>
      entity.repairBay ? [entity.repairBay] : [],
    ),
  ];
  if (contained.some((entity) => Object.hasOwn(entity, "ambush")))
    throw invalid();
  for (const command of state.commands) {
    if (command.type !== "set-ambush" && command.type !== "cancel-ambush")
      continue;
    const fields =
      command.type === "set-ambush"
        ? ["type", "playerId", "tick", "entityIds", "center"]
        : ["type", "playerId", "tick", "entityIds"];
    if (
      Object.keys(command).length !== fields.length ||
      Object.keys(command).some((key) => !fields.includes(key)) ||
      (command.playerId !== 0 && command.playerId !== 1) ||
      !Number.isSafeInteger(command.tick) ||
      command.tick < state.tick ||
      command.tick > state.tick + 1200 ||
      !validIds(command.entityIds) ||
      (command.type === "set-ambush" && !validCenter(state, command.center))
    )
      throw invalid();
  }
}
