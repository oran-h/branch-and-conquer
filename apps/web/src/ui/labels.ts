import { TICKS_PER_SECOND, type Entity, type GameState } from "@bac/shared";
import { siegeStatus } from "@bac/simulation";
import { DEFINITIONS, cargoCapacity, OBSTACLE_CLEAR_TICKS } from "@bac/content";
const SIEGE_LABELS = {
  firing: "Engaging enemy",
  "needs-spotter": "Holding fire · needs a spotter",
} as const;

/**
 * The selected entity's activity. With `state`, a siege weapon's attack
 * order also says why it is or is not firing.
 */
export function describeOrder(entity: Entity, state?: GameState): string {
  if (entity.construction > 0) {
    const total = DEFINITIONS[entity.kind].buildTicks;
    const done = Math.floor(((total - entity.construction) / total) * 100);
    return `Under construction · ${done}% · inactive until complete`;
  }
  if (entity.repair) return "Repairing · health restores over time";
  if (DEFINITIONS[entity.kind].behavior === "defense")
    return "Guarding · fires at enemies in range";
  if (entity.kind === "headquarters")
    return entity.queue.length
      ? "Production active · Right click ground to set rally"
      : "Awaiting production orders · Right click ground to set rally";
  if (entity.order.type === "harvest") {
    const capacity = cargoCapacity(entity.kind);
    return entity.cargo >= capacity
      ? `Returning resources · ${entity.cargo}/${capacity} carried`
      : `Harvesting · ${entity.cargo}/${capacity} carried`;
  }
  if (entity.order.type === "return-cargo")
    return `Returning to headquarters · ${entity.cargo} carried`;
  if (entity.order.type === "clear") {
    if (entity.clearProgress > 0) {
      const done = Math.min(
        100,
        Math.floor((entity.clearProgress / OBSTACLE_CLEAR_TICKS) * 100),
      );
      return `Clearing obstacle · ${done}%`;
    }
    return "Moving to clear obstacle";
  }
  if (entity.order.type === "escort")
    return `Escorting Harvester #${entity.order.targetId}`;
  if (entity.order.type === "disarm-mine") {
    if (entity.order.completesAt === null) return "Approaching enemy mine";
    if (!state) return "Disarming mine";
    const secondsLeft = Math.ceil(
      (entity.order.completesAt - state.tick) / TICKS_PER_SECOND,
    );
    return `Disarming mine · ${Math.max(0, secondsLeft)} s remaining`;
  }
  if (entity.kind === "robot-dog" && entity.order.type === "idle")
    return "Awaiting orders · Right-click a detected enemy mine";
  if (entity.order.type === "attack") {
    const siege = state && siegeStatus(state, entity);
    return siege ? SIEGE_LABELS[siege] : "Engaging enemy";
  }
  if (entity.order.type === "attack-move")
    return entity.kind === "robot-dog"
      ? "Moving to destination"
      : "Advancing · engage on contact";
  if (entity.order.type === "patrol")
    return entity.order.returning
      ? "Patrolling · returning"
      : "Patrolling · outbound";
  if (entity.order.type === "move") return "Moving to destination";
  if (DEFINITIONS[entity.kind].behavior === "intercept")
    return "Awaiting orders · Right-click an enemy Tank or infantry unit";
  return DEFINITIONS[entity.kind].damage > 0
    ? "Holding position · weapons ready"
    : "Awaiting orders";
}
export const unitName = (entity: Entity): string =>
  DEFINITIONS[entity.kind].name;
