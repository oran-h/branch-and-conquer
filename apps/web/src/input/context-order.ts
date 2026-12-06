import { TILE, type Entity, type Point } from "@bac/shared";
import {
  canAttack,
  DEFINITIONS,
  isHarvester,
  transportAvailableInMode,
} from "@bac/content";
import {
  canEnterRepairDepot,
  distance,
  isBuilding,
  isClearableTile,
} from "@bac/simulation";
import { issue, observed, view } from "../game/session";
import { planEnemyClick } from "./attack-orders";
import { engineersToCapture } from "./capture";
import { handleCableCarClick } from "./cable-car";
import { issueGroundOrder } from "./ground-order";
import { thievesToInfiltrate } from "./infiltrate";
import { selectedUnits } from "./selection";

/**
 * The command a right-click gives the selected units: capture, enter a tunnel,
 * board, escort, attack, clear, harvest or move, depending on what is under
 * `destination`. Mouse (right button) and touch (a tap with a selection) both
 * call it. `contextual` is false for an attack-move click, which keeps the
 * order-only rules. Returns whether to show the order marker.
 */
export function issueContextOrder(
  target: Entity | undefined,
  destination: Point,
  contextual: boolean,
  shift: boolean,
): boolean {
  const units = selectedUnits().filter(
      (e) => !view.attackMode || DEFINITIONS[e.kind].behavior !== "intercept",
    ),
    soldiers = units.filter((e) => canAttack(e.kind)),
    escorts = soldiers.filter((e) => DEFINITIONS[e.kind].behavior === "combat"),
    harvesters = units.filter(
      (e) => DEFINITIONS[e.kind].behavior === "harvest",
    ),
    bulldozers = units.filter((e) => DEFINITIONS[e.kind].behavior === "clear");
  if (!units.length) {
    return issueGroundOrder(destination, shift);
  }
  // Right click on an enemy building sends the selected Engineers to
  // capture it (#142); armed units still attack it below.
  const special = contextual && !view.attackMode && !shift;
  const engineers = special ? engineersToCapture(units, target, 0) : [];
  // ...and on a completed enemy Refinery, the selected Thieves to steal
  // from it (#830).
  const thieves = special ? thievesToInfiltrate(units, target, 0) : [];
  if (engineers.length && target)
    issue({
      type: "capture",
      entityIds: engineers.map((e) => e.id),
      buildingId: target.id,
    });
  if (thieves.length && target)
    issue({
      type: "infiltrate",
      entityIds: thieves.map((e) => e.id),
      refineryId: target.id,
    });
  if ((engineers.length || thieves.length) && !soldiers.length) return false;
  const plan = planEnemyClick(soldiers, target, 0);
  if (contextual && !view.attackMode && target?.kind === "tunnel-entrance") {
    issue({
      type: "enter-tunnel",
      entityIds: units.map((e) => e.id),
      entranceId: target.id,
    });
    return false;
  }
  // Right click on your own Troop Transport sends the selected Sentinels
  // aboard (#392).
  if (
    contextual &&
    !view.attackMode &&
    target?.owner === 0 &&
    transportAvailableInMode(target.kind, view.state.mode) &&
    units.some((e) => e.kind === "soldier")
  ) {
    issue({
      type: "board",
      entityIds: units.filter((e) => e.kind === "soldier").map((e) => e.id),
      transportId: target.id,
    });
    return false;
  }
  // Right click on your own Repair Depot sends the selected damaged
  // vehicles in to be repaired, one at a time (#747). With no ground
  // vehicle selected it gives no order, so infantry do not walk up to it
  // as if they could enter.
  const vehicles = units.filter(canEnterRepairDepot);
  if (
    contextual &&
    !view.attackMode &&
    !shift &&
    target?.owner === 0 &&
    target.kind === "repair-depot"
  ) {
    if (!vehicles.length) {
      view.message = "Only ground vehicles can enter the Repair Depot.";
      return false;
    }
    const damaged = vehicles.filter((e) => e.health < e.maxHealth);
    if (damaged.length)
      issue({
        type: "enter-repair-depot",
        entityIds: damaged.map((e) => e.id),
        depotId: target.id,
      });
    else view.message = "The selected vehicles are already at full health.";
    return false;
  }
  if (
    contextual &&
    !view.attackMode &&
    !shift &&
    target?.owner === 0 &&
    isHarvester(target.kind) &&
    escorts.length
  ) {
    issue({
      type: "escort",
      entityIds: escorts.map((e) => e.id),
      targetId: target.id,
    });
  } else if (!shift && target && plan.type === "attack") {
    issue({
      type: "attack",
      entityIds: plan.attackers.map((e) => e.id),
      targetId: target.id,
    });
    // Units whose weapon reaches the target's layer but whose target rule
    // refuses it (an RPG soldier and enemy infantry) walk with the rest: an
    // attack-move to the target lets them engage only what they may fire at.
    if (plan.followers.length)
      issue({
        type: "attack-move",
        entityIds: plan.followers.map((e) => e.id),
        destination: { x: target.x, y: target.y },
      });
  } else if (!shift && plan.type === "refuse") {
    // Nothing selected can hit that enemy, so issue no order at all. A
    // Shift-click is a queued waypoint, not an attack, so it is not refused.
    view.message =
      plan.reason ??
      (soldiers.every((e) => DEFINITIONS[e.kind].behavior === "intercept")
        ? "Choose an enemy Tank or infantry unit for the drone."
        : "Selected units cannot hit that target.");
    // Leave attack move like any other click on the battlefield, so the
    // status line shows the reason instead of the attack-move prompt.
    view.attackMode = false;
    return false;
  } else if (
    !contextual ||
    view.attackMode ||
    shift ||
    !handleCableCarClick(destination, units)
  ) {
    // The nearest deposit under the click, so a salvage pile lying beside
    // a crystal field can be chosen.
    const deposit = observed()
      .map.deposits.filter(
        (d) => distance(d, destination) < 1600 && d.amount > 0,
      )
      .sort(
        (a, b) =>
          distance(a, destination) - distance(b, destination) || a.id - b.id,
      )[0];
    const tileX = Math.floor(destination.x / TILE);
    const tileY = Math.floor(destination.y / TILE);
    if (
      bulldozers.length &&
      !view.attackMode &&
      !shift &&
      isClearableTile(view.state, tileX, tileY, 0)
    ) {
      issue({
        type: "clear-obstacle",
        entityIds: bulldozers.map((e) => e.id),
        tileX,
        tileY,
      });
      const others = units.filter(
        (e) => DEFINITIONS[e.kind].behavior !== "clear",
      );
      if (others.length)
        issue({
          type: "move",
          entityIds: others.map((e) => e.id),
          destination,
        });
    } else if (deposit && harvesters.length && !view.attackMode && !shift) {
      issue({
        type: "harvest",
        entityIds: harvesters.map((e) => e.id),
        depositId: deposit.id,
      });
      if (soldiers.length)
        issue({
          type: "move",
          entityIds: soldiers.map((e) => e.id),
          destination,
        });
    } else
      issueGroundOrder(
        target && isBuilding(target)
          ? { x: target.x, y: target.y }
          : destination,
        shift,
      );
  }
  view.attackMode = false;
  return true;
}
