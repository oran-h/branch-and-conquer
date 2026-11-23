import type { GameState, PlayerCommand, PlayerId } from "@bac/shared";
import {
  AIRSTRIKE_COST,
  DEFINITIONS,
  MINE_COST,
  TRENCH_COST,
  UPGRADES,
  repairCost,
  tunnelCost,
  tunnelRoute,
} from "@bac/content";

/**
 * The credits a command spends once applied, 0 for one that spends none.
 * A repair's price depends on the building's damage now.
 */
export function commandCost(
  state: Readonly<GameState>,
  c: PlayerCommand,
): number {
  switch (c.type) {
    case "build-tunnel":
      return tunnelCost(tunnelRoute(c.start, c.end));
    case "place-mine":
      return MINE_COST;
    case "dig-trench":
      return TRENCH_COST;
    case "airstrike":
      return AIRSTRIKE_COST;
    case "research":
      return UPGRADES[c.upgrade].cost;
    case "produce":
      return DEFINITIONS[c.kind].cost;
    case "build":
      return DEFINITIONS[c.buildingKind].cost;
    case "repair": {
      const building = state.entities.find((e) => e.id === c.buildingId);
      return building
        ? repairCost(building.kind, building.maxHealth - building.health)
        : 0;
    }
    default:
      return 0;
  }
}

export function availableCredits(state: GameState, owner: PlayerId): number {
  let credits = state.players[owner].credits;
  for (const command of state.commands)
    if (command.playerId === owner) credits -= commandCost(state, command);
  return credits;
}
