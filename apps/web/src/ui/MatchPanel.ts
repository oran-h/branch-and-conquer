import type { GameState, Entity } from "@bac/shared";
import { DEFINITIONS, POPULATION_LIMIT } from "@bac/content";
import { view } from "../game/session";
import { $ } from "./dom";
import { formatMatchTime } from "./match-summary";
import { ticksUntilBloom } from "@bac/simulation";
import { showResult } from "./result-screen";
import { updateIdleHarvestersButton } from "./idle-harvesters-button";
export class MatchPanel {
  update(state: GameState, units: Entity[]): void {
    updateIdleHarvestersButton(units);
    $("credits").textContent = state.players[0].credits.toLocaleString();
    $("match-time").textContent = formatMatchTime(state.tick);
    $("bloom-time").textContent = formatMatchTime(ticksUntilBloom(state.tick));
    $("population").textContent = `${units.length} / ${POPULATION_LIMIT}`;
    $("army-count").textContent = String(
      units.filter((e) => DEFINITIONS[e.kind].behavior === "combat").length,
    ).padStart(2, "0");

    $("paused-banner").hidden =
      !view.paused || !view.started || state.outcome !== "playing";
    $("pause").innerHTML =
      `${view.paused ? "Resume" : "Pause"} <kbd>SPACE</kbd>`;
    $("message").textContent = view.attackMode
      ? "Attack move: click a destination on the battlefield."
      : view.message;
    if (state.outcome !== "playing") showResult(state);
  }
}
