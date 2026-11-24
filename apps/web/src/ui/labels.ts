import { TICKS_PER_SECOND, type Entity, type GameState } from "@bac/shared";
import { constructionTotal, siegeStatus } from "@bac/simulation";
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
  if (entity.tunnel)
    return "Underground · moves at 80% speed · fights en route · exits automatically";
  if (entity.order.type === "enter-tunnel")
    return "Approaching shared tunnel · travels to the opposite exit";
  if (entity.kind === "tunnel-entrance" && entity.construction === 0)
    return "Shared tunnel · right click with Sentinels or Medics to enter · use attack mode to attack";
  if (entity.construction > 0) {
    const total = state
      ? constructionTotal(state, entity)
      : DEFINITIONS[entity.kind].buildTicks;
    const done = Math.floor(((total - entity.construction) / total) * 100);
    return `Under construction · ${done}% · ${entity.kind === "tunnel-entrance" ? "protected from enemy attacks until both entrances finish" : "inactive until complete"}`;
  }
  if (entity.repair) return "Repairing · health restores over time";
  if (DEFINITIONS[entity.kind].behavior === "defense") {
    const { targets } = DEFINITIONS[entity.kind];
    // An air-only battery never fires at the ground, so it says what it hits.
    return targets?.length === 1 && targets[0] === "air"
      ? "Guarding · shoots aircraft in range"
      : "Guarding · fires at enemies in range";
  }
  if (entity.kind === "refinery") return "Active · accepts crystal deliveries";
  if (entity.kind === "headquarters")
    return entity.queue.length
      ? "Production active · Right click ground to set rally"
      : "Awaiting production orders · Right click ground to set rally";
  if (entity.order.type === "harvest") {
    const capacity = cargoCapacity(entity.kind);
    return entity.order.delivery || entity.cargo >= capacity
      ? `Returning resources · ${entity.cargo}/${capacity} carried`
      : `Harvesting · ${entity.cargo}/${capacity} carried`;
  }
  if (entity.order.type === "return-cargo") {
    const capacity = cargoCapacity(entity.kind);
    return `Returning to headquarters · ${entity.cargo}/${capacity} carried`;
  }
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
  if (entity.order.type === "board-cable-car") return "Boarding the cable car";
  if (DEFINITIONS[entity.kind].behavior === "intercept")
    return "Awaiting orders · Right-click an enemy Tank or infantry unit";
  return DEFINITIONS[entity.kind].damage > 0
    ? "Holding position · weapons ready"
    : "Awaiting orders";
}
export const unitName = (entity: Entity): string =>
  DEFINITIONS[entity.kind].name;
