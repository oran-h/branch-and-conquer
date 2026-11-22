import type { DamageObserver } from "./entities";
import type { GameState } from "@bac/shared";
import { applyCommand } from "./commands/apply-command";
import { isProducer } from "./commands/producers";
import { production } from "./systems/production";
import { updateUnit } from "./systems/units";
import { resolveOutcome } from "./systems/outcome";
import { resolveMines } from "./systems/mines";
import { resolveAirstrikes } from "./systems/airstrikes";
import { resolveBaseBlasts } from "./systems/base-blast";
import { resolveDrones } from "./systems/drones";
import { resolveRepairs } from "./buildings/repair";
import { resolveDisarming } from "./systems/robot-dog";
import { resolveSupplyDrops } from "./systems/supply-drops";
import { revealVision } from "./systems/vision";
import {
  creditSurvivalWaves,
  protectSurvivalHeadquarters,
  recordSurvivalUnits,
} from "./systems/survival";

export function step(state: GameState, observer?: DamageObserver): void {
  if (state.outcome !== "playing") return;
  creditSurvivalWaves(state);
  const ready = state.commands.filter((c) => c.tick <= state.tick);
  state.commands = state.commands.filter((c) => c.tick > state.tick);
  for (const command of ready) applyCommand(state, command);
  for (const producer of state.entities.filter(isProducer))
    production(state, producer);
  // Drones fly before units act: a rifle that fires at a drone this tick has
  // spent its shot on it.
  resolveDrones(state, observer);
  for (const entity of state.entities)
    if (entity.kind !== "headquarters" && entity.health > 0)
      updateUnit(state, entity, observer);
  resolveRepairs(state);
  resolveMines(state, observer);
  resolveAirstrikes(state, observer);
  resolveSupplyDrops(state);
  revealVision(state);
  resolveBaseBlasts(state, observer);
  resolveDisarming(state);
  recordSurvivalUnits(state);
  protectSurvivalHeadquarters(state);
  resolveOutcome(state);
  state.events = state.events.filter((e) => state.tick - e.tick < 40);
  state.tick++;
}
