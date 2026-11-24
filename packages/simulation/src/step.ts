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
import { resolveWrecks } from "./systems/crashes";
import { separateFlyers } from "./systems/flight";
import { resolveDrones } from "./systems/drones";
import { resolveRepairs } from "./buildings/repair";
import { withSpatialIndex } from "./spatial-index";
import { maintainTunnels, updateTunnelUnit } from "./tunnels/transit";
import { resolveSupplyDrops } from "./systems/supply-drops";
import { revealVision } from "./systems/vision";
import { passageActions, updatePassageMove } from "./systems/passage-move";
import { resolveCableCar } from "./systems/cable-car";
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
  if (state.tunnels.length) maintainTunnels(state, true);
  for (const producer of state.entities.filter(isProducer))
    production(state, producer);
  // Drones fly before units act: a rifle that fires at a drone this tick has
  // spent its shot on it.
  resolveDrones(state, observer);
  const passages = passageActions(state);
  withSpatialIndex(state, () => {
    for (const entity of state.entities)
      if (
        entity.kind !== "headquarters" &&
        entity.kind !== "tunnel-entrance" &&
        entity.health > 0
      ) {
        if (entity.tunnel || entity.order.type === "enter-tunnel")
          updateTunnelUnit(state, entity, observer);
        else {
          const action = passages?.get(entity.id);
          if (action) updatePassageMove(state, entity, action);
          else updateUnit(state, entity, observer);
        }
      }
  });
  // After every unit has moved: helicopters keep their distance (#328).
  separateFlyers(state);
  resolveRepairs(state);
  resolveMines(state, observer);
  resolveAirstrikes(state, observer);
  resolveWrecks(state, observer);
  if (state.tunnels.length) maintainTunnels(state);
  resolveCableCar(state);
  resolveSupplyDrops(state);
  revealVision(state);
  resolveBaseBlasts(state, observer);
  recordSurvivalUnits(state);
  protectSurvivalHeadquarters(state);
  resolveOutcome(state);
  state.events = state.events.filter((e) => state.tick - e.tick < 40);
  state.tick++;
}
