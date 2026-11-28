import type { GameState } from "@bac/shared";
import { DEFINITIONS, UPGRADES } from "@bac/content";
import { researchComplete } from "../research";

/** Preserve absolute missing health once, before this tick's combat. */
export function resolveFortification(state: GameState): void {
  for (const entity of state.entities) {
    if (
      entity.kind !== "headquarters" ||
      entity.health <= 0 ||
      entity.fortificationApplied ||
      !researchComplete(state, entity.owner, "fortification")
    )
      continue;
    const bonus = UPGRADES.fortification.headquartersHealthBonus!;
    entity.maxHealth += bonus;
    entity.health = Math.min(entity.maxHealth, entity.health + bonus);
    entity.fortificationApplied = true;
  }
}

export function restoreFortification(state: GameState): void {
  const invalid = () => new Error("Invalid Fortification state");
  for (const entity of [
    ...state.entities,
    ...(state.cableCar?.journey?.passengers ?? []),
  ]) {
    const ready = state.players[entity.owner].upgrades.fortification;
    if (Object.hasOwn(entity, "fortificationApplied")) {
      if (
        entity.fortificationApplied !== true ||
        entity.kind !== "headquarters" ||
        ready === undefined ||
        ready >= state.tick ||
        entity.maxHealth !==
          DEFINITIONS.headquarters.health +
            UPGRADES.fortification.headquartersHealthBonus!
      )
        throw invalid();
    } else if (
      entity.kind === "headquarters" &&
      ready !== undefined &&
      (entity.maxHealth !== DEFINITIONS.headquarters.health ||
        (ready < state.tick && entity.health > 0))
    )
      throw invalid();
  }
}
