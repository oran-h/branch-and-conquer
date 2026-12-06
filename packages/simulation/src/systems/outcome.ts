import type { Entity, GameState } from "@bac/shared";
import { DEFINITIONS, domainOf } from "@bac/content";
import { isGroundUnit } from "../buildings/occupancy";
import { headquarters } from "../entities";
import { event } from "../events";
import { startCrash } from "./crashes";
import { carriedCreditValue } from "./harvesting";
import { survivedAllWaves } from "./survival";
import { releaseWreckage } from "./passengers";
import { loseRepairBay } from "./repair-depot";
import { laboratoryOutcome } from "../laboratory";
export function resolveOutcome(state: GameState): void {
  const destroyed = state.entities.filter((e) => e.health <= 0);
  for (const entity of destroyed) {
    state.players[entity.owner].lost++;
    releaseWreckage(state, entity);
    loseRepairBay(state, entity);
    event(state, "destroyed", entity, entity);
    dropSalvage(state, entity);
    startCrash(state, entity);
  }
  state.entities = state.entities.filter((e) => e.health > 0);
  // A destroyed wall can open a shorter route for units already detouring.
  if (destroyed.some((entity) => entity.kind === "wall"))
    for (const entity of state.entities)
      if (
        entity.movement &&
        entity.movement.path.length > 0 &&
        isGroundUnit(entity) &&
        domainOf(entity.kind) === "ground"
      ) {
        entity.movement.path = [];
        entity.movement.pathGoal = "";
      }
  state.map.deposits = state.map.deposits.filter(
    (d) => !d.salvage || d.amount > 0,
  );
  // A laboratory has no headquarters: its squads decide the fight (#629).
  if (state.mode === "laboratory") {
    state.outcome = laboratoryOutcome(state);
    if (state.outcome !== "playing") state.commands = [];
    return;
  }
  // A Sandbox is practice (#725): losing a headquarters never ends it.
  if (state.mode === "sandbox") return;
  const blue = !!headquarters(state, 0),
    red = !!headquarters(state, 1);
  if (!blue || !red) {
    state.outcome = blue ? "blue" : red ? "red" : "draw";
    state.commands = [];
  } else if (survivedAllWaves(state)) {
    state.outcome = "blue";
    state.commands = [];
  }
}

/**
 * A destroyed Harvester, of any harvesting kind, leaves exactly the crystals
 * it carried as a salvage pile at the wreck (#136). An empty Harvester leaves nothing, and the
 * vehicle itself is worth nothing. The pile takes a fresh id from the entity
 * counter that no deposit uses, so ids are never reused and stay the same in
 * every replay.
 */
function dropSalvage(state: GameState, entity: Entity): void {
  if (DEFINITIONS[entity.kind].behavior !== "harvest" || entity.cargo <= 0)
    return;
  // Map crystal fields number their own ids from 1, as entities do, so an id
  // a field already uses is skipped: a harvest order names one deposit only.
  let id = state.nextId++;
  while (state.map.deposits.some((d) => d.id === id)) id = state.nextId++;
  const value = carriedCreditValue(entity);
  state.map.deposits.push({
    id,
    x: Math.round(entity.x),
    y: Math.round(entity.y),
    amount: entity.cargo,
    salvage: true,
    ...(value > entity.cargo ? { creditValue: value } : {}),
  });
}
