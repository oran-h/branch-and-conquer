import { TICKS_PER_SECOND, type Entity, type GameState } from "@bac/shared";
import {
  carriedCreditValue,
  constructionTotal,
  siegeStatus,
} from "@bac/simulation";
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
  if (entity.kind === "wall") return "Passive barrier · blocks ground units";
  if (entity.uav) return describeUav(entity, state);
  const seats = DEFINITIONS[entity.kind].transport?.capacity;
  if (seats) return describeTransport(entity, seats);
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
    const value = carriedCreditValue(entity);
    const valueNote = value > entity.cargo ? ` (${value} cr)` : "";
    return entity.order.delivery || entity.cargo >= capacity
      ? `Returning resources · ${entity.cargo}/${capacity} carried${valueNote}`
      : `Harvesting · ${entity.cargo}/${capacity} carried${valueNote}`;
  }
  if (entity.order.type === "return-cargo") {
    const capacity = cargoCapacity(entity.kind);
    const value = carriedCreditValue(entity);
    const valueNote = value > entity.cargo ? ` (${value} cr)` : "";
    return `Returning to headquarters · ${entity.cargo}/${capacity} carried${valueNote}`;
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
    ? "Standing by · returns fire"
    : "Awaiting orders";
}
export const unitName = (entity: Entity): string =>
  DEFINITIONS[entity.kind].name;

/** A Troop Transport's load and what the player can do with it (#392). */
function describeTransport(entity: Entity, seats: number): string {
  const aboard = entity.passengers?.length ?? 0;
  const moving =
    entity.order.type === "move" || entity.order.type === "attack-move";
  return `${moving ? "Driving" : "Ready"} · Sentinels aboard ${aboard}/${seats} · right click it with Sentinels selected to board · Unload puts them down`;
}

/**
 * A UAV's state (#589): where it is in its loiter, strike and rearm cycle,
 * with the munitions it has left.
 */
function describeUav(entity: Entity, state?: GameState): string {
  const uav = entity.uav!;
  const load = DEFINITIONS[entity.kind].munitions!.load;
  const munitions = `Munitions ${uav.munitions}/${load}`;
  if (uav.rearmUntil !== null) {
    const left = state
      ? Math.max(0, Math.ceil((uav.rearmUntil - state.tick) / TICKS_PER_SECOND))
      : undefined;
    return left === undefined
      ? `Rearming · ${munitions}`
      : `Rearming · ${left}s · ${munitions}`;
  }
  if (uav.returning) return `Returning to rearm · ${munitions}`;
  if (entity.order.type === "attack") return `Striking · ${munitions}`;
  if (entity.order.type !== "idle") return `Flying to position · ${munitions}`;
  return uav.loiter
    ? `Circling · ${munitions} · Right click a ground target to strike`
    : `Holding · ${munitions} · Right click to send it to an area`;
}
