import type { GameState, PlayerId } from "@bac/shared";
import {
  AIRSTRIKE_COST,
  DEFINITIONS,
  MINE_COST,
  SCAN_COST,
  UPGRADES,
  repairCost,
} from "@bac/content";

export function availableCredits(state: GameState, owner: PlayerId): number {
  let credits = state.players[owner].credits;
  for (const command of state.commands) {
    if (command.playerId !== owner) continue;
    if (command.type === "place-mine") credits -= MINE_COST;
    if (command.type === "airstrike") credits -= AIRSTRIKE_COST;
    if (command.type === "research") credits -= UPGRADES[command.upgrade].cost;
    if (command.type === "scan") credits -= SCAN_COST;
    if (command.type === "produce") credits -= DEFINITIONS[command.kind].cost;
    if (command.type === "build")
      credits -= DEFINITIONS[command.buildingKind].cost;
    if (command.type === "repair") {
      const building = state.entities.find((e) => e.id === command.buildingId);
      if (building)
        credits -= repairCost(
          building.kind,
          building.maxHealth - building.health,
        );
    }
  }
  return credits;
}
