import { GARRISON, tileCenter } from "@bac/content";
import {
  TILE,
  type CommandResult,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import { pointExplored } from "../observation";
import { setOrder } from "../orders";
import {
  garrisonAdmission,
  planGarrisonExits,
} from "../systems/garrison-access";
import { moveIntoArea } from "../systems/movement";
import { releasePin } from "../systems/pin";
import { garrisonDoorways, garrisonOf } from "./state";

export function validateGarrisonEntry(
  state: GameState,
  owner: PlayerId,
  ids: unknown,
  id: unknown,
): CommandResult {
  const building = garrisonOf(state, id);
  if (
    !building ||
    !pointExplored(state, owner, building) ||
    building.health <= 0
  )
    return { ok: false, reason: "Choose an explored, intact strongpoint." };
  return garrisonAdmission(
    state,
    { ...building, capacity: GARRISON.capacity },
    owner,
    ids,
  );
}

export function applyGarrisonEntry(
  state: GameState,
  command: Extract<GameCommand, { type: "enter-garrison" }>,
): void {
  if (
    !validateGarrisonEntry(
      state,
      command.playerId,
      command.entityIds,
      command.garrisonId,
    ).ok
  )
    return;
  for (const id of command.entityIds) {
    const unit = state.entities.find((entity) => entity.id === id)!;
    setOrder(unit, { type: "enter-garrison", garrisonId: command.garrisonId });
  }
}

/** Seats and allegiance are checked again at arrival, in stable surface entity order. */
export function approachGarrison(state: GameState, unit: Entity): void {
  if (unit.order.type !== "enter-garrison") return;
  const building = garrisonOf(state, unit.order.garrisonId);
  if (
    !building ||
    !validateGarrisonEntry(state, unit.owner, [unit.id], building.id).ok
  ) {
    setOrder(unit, { type: "idle" });
    return;
  }
  const doors = garrisonDoorways(building);
  const accepts = (p: { x: number; y: number }) =>
    doors.some((door) => {
      const at = tileCenter(door.tileX, door.tileY);
      return Math.hypot(p.x - at.x, p.y - at.y) <= TILE / 3;
    });
  if (!accepts(unit)) {
    if (
      moveIntoArea(state, unit, `garrison:${building.id}`, accepts) ===
      "unreachable"
    )
      setOrder(unit, { type: "idle" });
    return;
  }
  setOrder(unit, { type: "idle" });
  // Going inside leaves the field and ends a dog's pin (#423).
  releasePin(state, unit);
  delete unit.burn;
  unit.camouflagedUntil = 0;
  unit.camouflageProgress = 0;
  delete unit.guardPost;
  delete unit.retaliationPost;
  delete unit.returningToPost;
  unit.lastAttackerId = null;
  unit.lastAttackedTick = -1;
  unit.x = building.x;
  unit.y = building.y;
  building.owner = unit.owner;
  building.occupants.push(unit);
  building.occupants.sort((a, b) => a.id - b.id);
  building.exitBlocked = false;
  state.entities = state.entities.filter((entity) => entity.id !== unit.id);
}

export function validateGarrisonExit(
  state: GameState,
  owner: PlayerId,
  id: unknown,
): CommandResult {
  const building = garrisonOf(state, id);
  return building &&
    building.health > 0 &&
    building.owner === owner &&
    building.occupants.length > 0
    ? { ok: true }
    : { ok: false, reason: "Choose your occupied strongpoint." };
}

export function exitGarrison(
  state: GameState,
  owner: PlayerId,
  id: number,
): void {
  if (!validateGarrisonExit(state, owner, id).ok) return;
  const building = garrisonOf(state, id)!;
  const exits = planGarrisonExits(
    state,
    building.occupants,
    garrisonDoorways(building),
  );
  for (const exit of exits) {
    const unit = building.occupants.find(
      (occupant) => occupant.id === exit.entityId,
    )!;
    Object.assign(unit, exit.destination);
    setOrder(unit, { type: "idle" });
    state.entities.push(unit);
    building.occupants = building.occupants.filter(
      (occupant) => occupant.id !== unit.id,
    );
  }
  state.entities.sort((a, b) => a.id - b.id);
  building.exitBlocked = building.occupants.length > 0;
  if (!building.occupants.length) building.owner = null;
}
