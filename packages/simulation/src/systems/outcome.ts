import type { Entity, GameState } from "@bac/shared";
import { DEFINITIONS, HEALERS } from "@bac/content";
import { carriedCreditValue } from "./harvesting";
import { headquarters } from "../entities";
import { event } from "../events";
import { startCrash } from "./crashes";
import { survivedAllWaves } from "./survival";
import { isUnit } from "../buildings/occupancy";
export function resolveOutcome(state: GameState): void {
  for (const entity of state.entities.filter((e) => e.health <= 0)) {
    state.players[entity.owner].lost++;
    creditVeterancy(state, entity);
    event(state, "destroyed", entity, entity);
    dropSalvage(state, entity);
    startCrash(state, entity);
  }
  state.entities = state.entities.filter((e) => e.health > 0);
  state.map.deposits = state.map.deposits.filter(
    (d) => !d.salvage || d.amount > 0,
  );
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
 * Credits the unit that landed the killing shot this tick with a veterancy
 * kill. Only a surviving enemy unit earns it, and only for a slain unit (not a
 * building); area damage sets no `lastAttackerId`, so it grants nothing.
 */
function creditVeterancy(state: GameState, victim: Entity): void {
  if (
    !isUnit(victim) ||
    victim.lastAttackerId === null ||
    victim.lastAttackedTick !== state.tick
  )
    return;
  const killer = state.entities.find((e) => e.id === victim.lastAttackerId);
  if (
    killer &&
    killer.health > 0 &&
    killer.owner !== victim.owner &&
    isUnit(killer) &&
    // Healers (the Medic) are support units: an incidental killing shot from a
    // heal pulse does not earn them a combat rank.
    HEALERS[killer.kind] === undefined
  )
    killer.kills++;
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
