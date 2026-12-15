import type {
  CommandResult,
  Entity,
  GameCommand,
  GameState,
  PlayerId,
} from "@bac/shared";
import { advanceMoveOrder, setOrder } from "../orders";
import { canObserve } from "../observation";
import { DEFINITIONS } from "@bac/content";
import { TILE } from "@bac/shared";
import { isCapturable, transferBuilding } from "./capture";
import { move, moveIntoArea } from "./movement";

/**
 * An Engineer (#142) is unarmed: it walks where it is sent and never picks
 * a target, so a move and an attack-move are the same to it.
 */
export function updateEngineer(state: GameState, entity: Entity): void {
  if (entity.order.type !== "move" && entity.order.type !== "attack-move")
    return;
  const result = move(state, entity, entity.order.destination, {
    settleInCrowd: true,
  });
  if (result === "arrived" || result === "unreachable")
    advanceMoveOrder(entity);
}

/** The player's own living Engineers on the surface among `ids`. */
function engineersOf(
  state: Readonly<GameState>,
  owner: PlayerId,
  ids: readonly unknown[],
): Entity[] {
  const wanted = new Set(ids);
  return state.entities.filter(
    (e) =>
      wanted.has(e.id) &&
      e.owner === owner &&
      e.kind === "engineer" &&
      e.health > 0 &&
      !e.tunnel,
  );
}

/**
 * Whether `owner` may send Engineers among `entityIds` to capture building
 * `buildingId` (#142): an enemy building it can see now, completed, and
 * capturable (not a headquarters or a tunnel entrance). Its health is
 * checked again on arrival, so a healthy building may be chosen. Other
 * units in the selection are ignored; they take their own order.
 */
export function validateCapture(
  state: Readonly<GameState>,
  owner: PlayerId,
  entityIds: unknown,
  buildingId: unknown,
): CommandResult {
  if (
    !Array.isArray(entityIds) ||
    entityIds.length < 1 ||
    entityIds.length > 200 ||
    entityIds.some((id) => !Number.isSafeInteger(id))
  )
    return { ok: false, reason: "Select your Engineers." };
  if (!engineersOf(state, owner, entityIds).length)
    return { ok: false, reason: "Select your Engineers." };
  const building = state.entities.find((e) => e.id === buildingId);
  if (
    !building ||
    building.owner === owner ||
    !canObserve(state, owner, building)
  )
    return { ok: false, reason: "Choose an enemy building you can see." };
  if (building.kind === "headquarters")
    return { ok: false, reason: "The headquarters cannot be captured." };
  if (!isCapturable(building))
    return { ok: false, reason: "This cannot be captured." };
  if (building.construction > 0)
    return { ok: false, reason: "It is still being built." };
  return { ok: true };
}

export function applyCapture(
  state: GameState,
  command: Extract<GameCommand, { type: "capture" }>,
): void {
  if (
    !validateCapture(
      state,
      command.playerId,
      command.entityIds,
      command.buildingId,
    ).ok
  )
    return;
  for (const engineer of engineersOf(
    state,
    command.playerId,
    command.entityIds,
  ))
    setOrder(engineer, { type: "capture", buildingId: command.buildingId });
}

/**
 * An Engineer under a capture order (#142), in its own update and so in
 * stable entity order. It walks to the building's edge; there, if the
 * building is still an enemy's, completed and below half its health, the
 * Engineer is used up and the building changes hands through
 * `transferBuilding`. At half health or more it waits beside it, keeping
 * its order. When the building is gone, already its side's or no longer
 * capturable, or cannot be reached, the order ends.
 */
export function approachCapture(state: GameState, engineer: Entity): void {
  if (engineer.order.type !== "capture") return;
  const id = engineer.order.buildingId;
  const building = state.entities.find((e) => e.id === id);
  if (
    !building ||
    building.owner === engineer.owner ||
    !isCapturable(building) ||
    building.construction > 0
  ) {
    setOrder(engineer, { type: "idle" });
    return;
  }
  const reach = DEFINITIONS[building.kind].radius + TILE;
  const beside = (p: { x: number; y: number }) =>
    Math.hypot(p.x - building.x, p.y - building.y) <= reach;
  if (!beside(engineer)) {
    if (
      moveIntoArea(state, engineer, `capture:${id}`, beside) === "unreachable"
    )
      setOrder(engineer, { type: "idle" });
    return;
  }
  if (building.health * 2 >= building.maxHealth) return;
  // A Repair Depot whose vehicle cannot get out yet (#747), or a building
  // under an Iron Curtain (#810), is not taken: the Engineer waits beside
  // it, keeping its order, and tries again.
  if (!transferBuilding(state, building, engineer.owner)) return;
  state.entities = state.entities.filter((e) => e !== engineer);
}
