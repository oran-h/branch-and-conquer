import type { Entity, GameState } from "@bac/shared";
import { advanceMoveOrder } from "../orders";
import { move } from "./movement";

/**
 * A Troop Transport (#392) is unarmed: it only drives where it is sent. It
 * never picks a target, so a move and an attack-move are the same to it.
 */
export function updateTransport(state: GameState, entity: Entity): void {
  if (entity.order.type !== "move" && entity.order.type !== "attack-move")
    return;
  const result = move(state, entity, entity.order.destination, {
    settleInCrowd: true,
  });
  if (result === "arrived" || result === "unreachable")
    advanceMoveOrder(entity);
}
