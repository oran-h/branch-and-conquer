import type { Entity, GameState } from "@bac/shared";
import {
  REPAIR_STATIONS,
  domainOf,
  repairStationAmount,
  type RepairStationProfile,
} from "@bac/content";
import { isUnit } from "../buildings/occupancy";
import { battleDistance } from "../layers";
import { event } from "../events";

/** Whether `station`'s profile repairs `unit` (#743). */
function serves(profile: RepairStationProfile, unit: Entity): boolean {
  switch (profile.serves) {
    case "ships":
      return isUnit(unit) && domainOf(unit.kind) === "water";
  }
}

/**
 * Finished repair stations (a Port, #743) restore health to their owner's
 * damaged units in range, for free, on ticks divisible by the station's
 * interval. A repaired unit takes the heal lockout like a Medic's patient,
 * so a unit beside two stations, or a station and a Medic, is healed once.
 * Stations run in entity order, so the outcome is deterministic, and the
 * rhythm comes from the tick alone, so snapshots need no extra state.
 */
export function resolveRepairStations(state: GameState): void {
  for (const station of state.entities) {
    const profile = REPAIR_STATIONS[station.kind];
    if (
      !profile ||
      station.health <= 0 ||
      station.construction > 0 ||
      state.tick % profile.intervalTicks !== 0
    )
      continue;
    for (const unit of state.entities) {
      if (
        unit.owner !== station.owner ||
        unit.health <= 0 ||
        unit.health >= unit.maxHealth ||
        unit.nextHealTick > state.tick ||
        !serves(profile, unit) ||
        battleDistance(unit, station) > profile.radius
      )
        continue;
      unit.health = Math.min(
        unit.maxHealth,
        unit.health + repairStationAmount(profile, unit.maxHealth),
      );
      unit.nextHealTick = state.tick + profile.intervalTicks;
      event(state, "heal", station, unit, undefined, unit.id);
    }
  }
}
