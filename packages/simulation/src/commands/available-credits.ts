import type { GameState, PlayerCommand, PlayerId } from "@bac/shared";
import {
  AIRSTRIKE_COST,
  SMOKE_SCREEN_COST,
  IRON_CURTAIN_COST,
  SCATTERED_AIRSTRIKE_COST,
  DEFINITIONS,
  MINE_COST,
  RECON_COST,
  SCAN_COST,
  UNIT_UPGRADES,
  TRENCH_COST,
  UPGRADES,
  isHarvester,
  repairCost,
  tunnelCost,
  tunnelRoute,
} from "@bac/content";
import { productionPrice } from "../production-price";
import { stimPrice, stimTargets } from "../systems/combat-stim";

/**
 * The credits a command spends once applied, 0 for one that spends none.
 * A repair's price depends on the building's damage now, and a harvest
 * unit's on how many its owner has (#278): `pendingHarvests` counts earlier
 * harvest orders of `owner` not yet applied. Without `owner`, a `produce`
 * is priced for the owner of its producer.
 */
export function commandCost(
  state: Readonly<GameState>,
  c: PlayerCommand,
  owner?: PlayerId,
  pendingHarvests = 0,
): number {
  switch (c.type) {
    case "build-tunnel":
      return tunnelCost(tunnelRoute(c.start, c.end));
    case "place-mine":
      return MINE_COST;
    case "dig-trench":
      return TRENCH_COST;
    case "scattered-airstrike":
      return SCATTERED_AIRSTRIKE_COST;
    case "airstrike":
      return AIRSTRIKE_COST;
    case "smoke-screen":
      return SMOKE_SCREEN_COST;
    case "iron-curtain":
      return IRON_CURTAIN_COST;
    case "launch-recon":
      return RECON_COST;
    case "scan":
      return SCAN_COST;
    case "research":
      return UPGRADES[c.upgrade].cost;
    case "upgrade-unit":
      return UNIT_UPGRADES[c.upgrade].cost * c.entityIds.length;
    case "produce": {
      const buyer =
        owner ?? state.entities.find((e) => e.id === c.headquartersId)?.owner;
      return buyer === undefined
        ? DEFINITIONS[c.kind].cost
        : productionPrice(state, buyer, c.kind, pendingHarvests);
    }
    case "build":
      return DEFINITIONS[c.buildingKind].cost;
    case "combat-stim": {
      const buyer =
        owner ?? state.entities.find((e) => c.entityIds.includes(e.id))?.owner;
      return buyer === undefined
        ? 0
        : stimPrice(stimTargets(state, buyer, c.entityIds));
    }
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
  // Pending harvest orders are priced in submission order: the k-th one
  // follows k earlier ones, so it reserves the price of the next unit.
  let pendingHarvests = 0;
  const pendingStimIds: number[] = [];
  for (const command of state.commands) {
    if (command.playerId !== owner) continue;
    if (command.type === "combat-stim") {
      pendingStimIds.push(...command.entityIds);
      continue;
    }
    credits -= commandCost(state, command, owner, pendingHarvests);
    if (command.type === "produce" && isHarvester(command.kind))
      pendingHarvests++;
  }
  // Price all queued boosts together so each eligible unit is reserved once.
  if (pendingStimIds.length)
    credits -= stimPrice(stimTargets(state, owner, pendingStimIds));
  return credits;
}
