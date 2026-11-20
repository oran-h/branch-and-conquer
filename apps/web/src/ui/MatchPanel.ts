import type { GameState, Entity } from "@bac/shared";
import { DEFINITIONS, POPULATION_LIMIT } from "@bac/content";
import { crystalIncome } from "../game/crystal-income";
import { view } from "../game/session";
import { $ } from "./dom";
import { formatMatchTime } from "./match-summary";
import { showResult } from "./result-screen";
import { updateIdleHarvestersButton } from "./idle-harvesters-button";
import { disarmRestart } from "./restart-confirmation";
export class MatchPanel {
  update(state: GameState, units: Entity[]): void {
    updateIdleHarvestersButton(units);
    $("credits").textContent = state.players[0].credits.toLocaleString();
    const income = $("crystal-income");
    const rate = `+${crystalIncome.rate.toLocaleString()}/min`;
    if (income.textContent !== rate) income.textContent = rate;
    income.classList.toggle("income-falling", crystalIncome.falling);
    $("match-time").textContent = formatMatchTime(state.tick);
    $("population").textContent = `${units.length} / ${POPULATION_LIMIT}`;
    $("army-count").textContent = String(
      units.filter((e) => DEFINITIONS[e.kind].behavior === "combat").length,
    ).padStart(2, "0");

    const bannerHidden =
      !view.paused || !view.started || state.outcome !== "playing";
    $("paused-banner").hidden = bannerHidden;
    if (bannerHidden) disarmRestart();
    $("pause").innerHTML =
      `${view.paused ? "Resume" : "Pause"} <kbd>SPACE</kbd>`;
    $("message").textContent = view.patrolMode
      ? "Click the far end of the patrol route. Esc cancels."
      : view.attackMode
        ? "Attack move: click a destination on the battlefield."
        : view.message;
    if (state.outcome !== "playing") showResult(state);
  }
}
