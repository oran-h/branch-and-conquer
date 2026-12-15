import { TICKS_PER_SECOND, type Entity, type GameState } from "@bac/shared";
import {
  besideRefinery,
  carriedCreditValue,
  constructionTotal,
  depositKnownOpenTo,
  extractorField,
  inSmoke,
  ironCurtainTicksLeft,
  isAirborne,
  isSetUp,
  siegeStatus,
} from "@bac/simulation";
import {
  CRIPPLED_SPEED_PERCENT,
  DEFINITIONS,
  cargoCapacity,
  hasWeapon,
  isCrippled,
  OBSTACLE_CLEAR_TICKS,
  transportAvailableInMode,
  domainOf,
  THIEF_STEAL_CAP,
  THIEF_STEAL_PERCENT,
} from "@bac/content";
const SIEGE_LABELS = {
  firing: "Engaging enemy",
  "needs-spotter": "Holding fire · needs a spotter",
} as const;

/**
 * The selection panel's note for a crippled vehicle (#829), so the slowdown
 * is explained in words and not only by the damage smoke. Empty otherwise.
 */
export function crippledNote(entity: Entity): string {
  return isCrippled(entity)
    ? ` · Crippled (${CRIPPLED_SPEED_PERCENT}% speed until repaired)`
    : "";
}

/**
 * A Thief's infiltrate order (#830). Once it has arrived beside a Refinery
 * the player can see, it is waiting: it steals as soon as there is something
 * to take (#867). Nothing here reads the victim's bank, so the text never
 * reveals it; only the public Iron Curtain (#810) is named as a reason.
 */
function describeInfiltration(
  thief: Entity,
  refineryId: number,
  state: GameState | undefined,
): string {
  const refinery = state?.entities.find((e) => e.id === refineryId);
  if (refinery && besideRefinery(refinery, thief))
    return refinery.ironCurtain
      ? "Waiting beside the enemy Refinery · the Iron Curtain protects it"
      : "Waiting beside the enemy Refinery · steals as soon as there are credits to take";
  return `Slipping into the enemy Refinery · steals ${THIEF_STEAL_PERCENT}% of their credits, up to ${THIEF_STEAL_CAP} · waits if they have none`;
}

/**
 * The selected entity's activity. With `state`, a siege weapon's attack
 * order also says why it is or is not firing.
 */
export function describeOrder(entity: Entity, state?: GameState): string {
  if (state && (entity.frozenUntil ?? 0) > state.tick)
    return "Frozen · cannot move or fire";
  if (
    entity.kind === "cryo-trooper" &&
    (entity.order.type === "idle" || entity.order.type === "hold-position")
  )
    return "Select Freeze Shot to aim at an enemy ground unit.";
  if (entity.owner === 0 && entity.ambush)
    return "Ambush armed · holding position and fire";
  // Under an Iron Curtain (#810): public, like its glow.
  const curtain =
    state && entity.ironCurtain ? ironCurtainTicksLeft(state, entity.owner) : 0;
  if (curtain > 0)
    return `Iron Curtain · ${Math.ceil(curtain / TICKS_PER_SECOND)}s · takes no damage`;
  // In a Smoke Screen (#630): it fights only what is in the smoke with it.
  if (
    state &&
    hasWeapon(entity.kind) &&
    !isAirborne(entity) &&
    !entity.tunnel &&
    inSmoke(state, entity)
  )
    return "In smoke · cannot fire across its edge";
  if (entity.order.type === "enter-garrison")
    return "Approaching strongpoint · collapse kills occupants";
  // An Engineer on its way to, or waiting at, a building to capture (#142).
  if (entity.order.type === "capture")
    return "Capturing · takes the building once it is below half health";
  // A Thief on its way to, or waiting beside, an enemy Refinery (#830).
  if (entity.order.type === "infiltrate")
    return describeInfiltration(entity, entity.order.refineryId, state);
  // A vehicle on its way to, or waiting at, a Repair Depot (#747).
  if (entity.order.type === "enter-repair-depot")
    return "Heading to the Repair Depot · waits its turn if another vehicle is inside";
  if (entity.order.type === "attack-garrison")
    return state && siegeStatus(state, entity) === "needs-spotter"
      ? "Holding fire · needs a spotter"
      : "Attacking strongpoint shell";
  if (entity.tunnel)
    return "Underground · moves at 80% speed · fights en route · exits automatically";
  // Pinned by an Attack Dog (#423): held in place, still firing.
  const pinned = state ? (entity.pinnedUntil ?? 0) - state.tick : 0;
  if (pinned > 0)
    return `Pinned by an Attack Dog · ${Math.ceil(pinned / TICKS_PER_SECOND)}s · cannot move, still fires`;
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
  if (entity.repair)
    return `Repairing · ${Math.max(1, Math.ceil(entity.repair.remaining / TICKS_PER_SECOND))}s remaining`;
  if (entity.kind === "repair-depot") {
    // The enemy's view never carries the vehicle inside (#747).
    if (entity.owner !== 0) return "Enemy Repair Depot · repairs its vehicles";
    const inside = entity.repairBay;
    if (!inside)
      return "Empty · right click it with damaged vehicles to repair them";
    const percent = Math.floor((inside.health / inside.maxHealth) * 100);
    return `Repairing ${DEFINITIONS[inside.kind].name} · ${percent}% · drives out when whole`;
  }
  if (entity.kind === "storm-beacon")
    return (entity.charge ?? 0) > 0
      ? `Charging the storm · ready in ${Math.ceil((entity.charge ?? 0) / TICKS_PER_SECOND)} s`
      : "Storm ready · Call storm to strike anywhere";
  if (entity.kind === "wall") return "Passive barrier · blocks ground units";
  if (entity.uav) return describeUav(entity, state);
  const seats = DEFINITIONS[entity.kind].transport?.capacity;
  if (seats && transportAvailableInMode(entity.kind, state?.mode)) {
    if (domainOf(entity.kind) === "water")
      return entity.owner === 0
        ? `Sentinels aboard ${entity.passengers?.length ?? 0}/${seats} · Unload near shore`
        : "Enemy vessel · Passengers concealed";
    return describeTransport(entity, seats);
  }
  if (entity.kind === "port" && state?.mode === "naval")
    return "Naval base · Trains Harvesters and accepts crystals";
  if (DEFINITIONS[entity.kind].behavior === "defense") {
    const { targets } = DEFINITIONS[entity.kind];
    // An air-only battery never fires at the ground, so it says what it hits.
    return targets?.length === 1 && targets[0] === "air"
      ? "Guarding · shoots aircraft in range"
      : "Guarding · fires at enemies in range";
  }
  if (entity.kind === "refinery") return "Active · accepts crystal deliveries";
  if (entity.kind === "observation-tower")
    return `Watching · reveals ${DEFINITIONS[entity.kind].vision / 1000} tiles around it`;
  if (entity.kind === "crystal-extractor") {
    const field = state && extractorField(state, entity);
    if (!field || field.amount <= 0)
      return "Depleted · its crystal field is empty";
    // Territory (#365): judged from exploration, like a Harvester's order.
    return depositKnownOpenTo(state, entity.owner, field)
      ? `Extracting · ${field.amount.toLocaleString("en-US")} crystals left`
      : "Paused · its crystal field is in enemy territory";
  }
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
    return `Returning cargo · ${entity.cargo}/${capacity} carried${valueNote}`;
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
  if (entity.order.type === "attack") {
    const siege = state && siegeStatus(state, entity);
    return siege ? SIEGE_LABELS[siege] : "Engaging enemy";
  }
  if (entity.order.type === "attack-move")
    return "Advancing · engage on contact";
  if (entity.order.type === "patrol")
    return entity.order.returning
      ? "Patrolling · returning"
      : "Patrolling · outbound";
  if (entity.order.type === "hold-position")
    return "Holding position · fires in range";
  if (entity.order.type === "move") return "Moving to destination";
  if (entity.order.type === "board-cable-car") return "Boarding the cable car";
  // A weapon that needs setting up (#253) says so while it cannot fire yet.
  if (state && DEFINITIONS[entity.kind].setupTicks && !isSetUp(state, entity))
    return "Setting up · holds fire until set";
  if (DEFINITIONS[entity.kind].behavior === "intercept")
    return "Awaiting orders · Right-click an enemy Tank or infantry unit";
  return hasWeapon(entity.kind)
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
