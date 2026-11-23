import type { GameState } from "@bac/shared";
import { headquarters } from "../entities";
import { event } from "../events";
import { startCrash } from "./crashes";
import { survivedAllWaves } from "./survival";
export function resolveOutcome(state: GameState): void {
  for (const entity of state.entities.filter((e) => e.health <= 0)) {
    state.players[entity.owner].lost++;
    event(state, "destroyed", entity, entity);
    startCrash(state, entity);
  }
  state.entities = state.entities.filter((e) => e.health > 0);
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
