import { resolveFreezeShots } from "./systems/freeze-shot";
import { isFrozen } from "./systems/pin";
import type { DamageObserver } from "./entities";
import type { GameState } from "@bac/shared";
import { TERRITORY, type TerritoryRules } from "@bac/content";
import { applyCommand } from "./commands/apply-command";
import { updateSmokeScreens } from "./systems/smoke";
import { endIronCurtains, updateIronCurtains } from "./systems/iron-curtain";
import { resolveFlameBurns } from "./systems/flame-burn";
import { fireGarrisons } from "./garrisons/combat";
import { isProducer } from "./commands/producers";
import { resolveFortification } from "./systems/fortification";
import { resolveAmbushes } from "./systems/ambush";
import { crushPositions, resolveCrushing } from "./systems/crushing";
import { production } from "./systems/production";
import { updateUnit } from "./systems/units";
import { resolveOutcome } from "./systems/outcome";
import { resolveSandbox } from "./sandbox";
import { resolveMines } from "./systems/mines";
import { resolveAirstrikes } from "./systems/airstrikes";
import { resolveStorms } from "./systems/storms";
import { resolveBaseBlasts } from "./systems/base-blast";
import { resolveWrecks } from "./systems/crashes";
import { separateFlyers } from "./systems/flight";
import { resolveDrones } from "./systems/drones";
import { resolveRecons } from "./systems/recon";
import { resolveRepairs } from "./buildings/repair";
import { resolveRepairStations } from "./systems/repair-stations";
import { resolveRepairDepots } from "./systems/repair-depot";
import { maintainTunnels, updateTunnelUnit } from "./tunnels/transit";
import { maintainPontoons } from "./systems/pontoons";
import { resolveSupplyDrops } from "./systems/supply-drops";
import { revealVision } from "./systems/vision";
import { rememberTerritory } from "./systems/sight-memory";
import { updateCamouflage } from "./systems/camouflage";
import { updateTerritory } from "./systems/territory";
import { withSpatialIndex } from "./spatial-index";
import { withCombatPhase } from "./systems/combat-queue";
import { passageActions, updatePassageMove } from "./systems/passage-move";
import { resolveCableCar } from "./systems/cable-car";
import {
  creditSurvivalWaves,
  protectSurvivalHeadquarters,
  recordSurvivalUnits,
} from "./systems/survival";

/**
 * Advances the match by one tick. `territory` overrides the territory rules,
 * so experiments can compare rule variants (#365); play uses the default.
 */
export function step(
  state: GameState,
  observer?: DamageObserver,
  territory: TerritoryRules = TERRITORY,
): void {
  if (state.outcome !== "playing") return;
  withSpatialIndex(state, () => {
    resolveFlameBurns(state, observer);
    creditSurvivalWaves(state);
    const ready = state.commands.filter((c) => c.tick <= state.tick);
    state.commands = state.commands.filter((c) => c.tick > state.tick);
    // A Smoke Screen whose cooldown has ended leaves the list before this
    // tick's commands, so its side may lay the next one now (#630).
    updateSmokeScreens(state);
    // Likewise an Iron Curtain whose cooldown has ended (#810).
    updateIronCurtains(state);
    resolveFreezeShots(state);
    for (const command of ready) applyCommand(state, command);
    resolveFortification(state);
    if (state.tunnels.length) maintainTunnels(state, true);
    for (const producer of state.entities.filter(isProducer))
      production(state, producer);
    // Sandbox (#725): refill the banks and keep a non-planning red holding,
    // including any unit that just left production, before units act.
    resolveSandbox(state);
    // Drones fly before units act: a rifle that fires at a drone this tick has
    // spent its shot on it.
    resolveDrones(state, observer);
    // Recon drones fly before units act too, for the same reason.
    resolveRecons(state);
    resolveAmbushes(state);
    const passages = passageActions(state);
    withCombatPhase(state, (flushCombat) => {
      for (const entity of state.entities)
        if (
          entity.kind !== "headquarters" &&
          entity.kind !== "tunnel-entrance" &&
          entity.health > 0 &&
          !isFrozen(state, entity) &&
          !passages?.has(entity.id)
        ) {
          if (entity.tunnel) updateTunnelUnit(state, entity, observer, "fire");
          else if (entity.order.type !== "enter-tunnel")
            updateUnit(state, entity, observer, territory, "fire");
        }
      fireGarrisons(state, observer);
      flushCombat();
      const positionsBeforeMovement = crushPositions(state);
      for (const entity of state.entities)
        if (
          entity.kind !== "headquarters" &&
          entity.kind !== "tunnel-entrance" &&
          entity.health > 0 &&
          !isFrozen(state, entity)
        ) {
          if (entity.tunnel || entity.order.type === "enter-tunnel")
            updateTunnelUnit(state, entity, observer, "move");
          else {
            const action = passages?.get(entity.id);
            if (action) updatePassageMove(state, entity, action);
            else updateUnit(state, entity, observer, territory, "move");
          }
        }
      resolveCrushing(state, positionsBeforeMovement, observer);
      // After every unit has moved: helicopters keep their distance (#328).
      separateFlyers(state);
    });
    resolveRepairs(state);
    // Ports repair nearby friendly ships after this tick's fire (#743).
    resolveRepairStations(state);
    // Vehicles inside Repair Depots are repaired after this tick's fire (#747).
    resolveRepairDepots(state);
    resolveMines(state, observer);
    resolveAirstrikes(state, observer);
    resolveStorms(state, observer);
    resolveWrecks(state, observer);
    if (state.tunnels.length) maintainTunnels(state);
    if (state.pontoons?.length) maintainPontoons(state);
    resolveCableCar(state);
    resolveSupplyDrops(state);
    updateCamouflage(state);
    revealVision(state);
    resolveBaseBlasts(state, observer);
    if (state.tick % territory.updateIntervalTicks === 0) {
      updateTerritory(state, territory);
      // A border change the player saw this tick is remembered (#358).
      rememberTerritory(state);
    }
    recordSurvivalUnits(state);
    protectSurvivalHeadquarters(state);
    resolveOutcome(state);
    state.events = state.events.filter((e) => state.tick - e.tick < 40);
    // Last of all, so a curtain protects through its final tick (#810).
    endIronCurtains(state);
    state.tick++;
  });
}
