import type {
  BattleEvent,
  Entity,
  EntityKind,
  GameState,
  Point,
} from "@bac/shared";
import { point } from "./geometry";

export function event(
  state: GameState,
  detail:
    | Exclude<BattleEvent["type"], "delivered" | "credits-stolen">
    | { type: "delivered"; amount: number; receiverKind: EntityKind }
    | { type: "credits-stolen"; amount: number },
  entity: Entity,
  to: Point,
  hit?: BattleEvent["hit"],
  healedId?: number,
): void {
  state.events.push({
    tick: state.tick,
    ...(typeof detail === "string" ? { type: detail } : detail),
    ...(hit && { hit }),
    entityId: entity.id,
    ...(healedId !== undefined && { healedId }),
    from: point(entity),
    to: point(to),
    owner: entity.owner,
    ...(entity.tunnel ? { tunnelId: entity.tunnel.id } : {}),
  });
}
