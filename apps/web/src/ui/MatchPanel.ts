import type { Battlefield, GameState, Entity } from "@bac/shared";
import {
  BATTLEFIELDS,
  DEFAULT_BATTLEFIELD,
  DEFINITIONS,
  POPULATION_LIMIT,
} from "@bac/content";
import {
  countCableCarPassengers,
  countTransportPassengers,
  countGarrisonOccupants,
  countRepairDepotOccupants,
} from "@bac/simulation";
import { crystalIncome } from "../game/crystal-income";
import { observed, view } from "../game/session";
import { EnemyHqMemory, updateEnemyHqStatus } from "./enemy-hq-status";
import { updateNextStepsPanel } from "./next-steps-panel";
import { settings } from "../settings";
import { $ } from "./dom";
import { formatMatchTime } from "./match-summary";
import {
  RAIN_SPEED_PERCENT,
  raining,
  ticksUntilWeatherChange,
} from "@bac/content";
import { showResult } from "./result-screen";
import { clearResultAnnouncement } from "./result-announcement";
import { updateReplayUi } from "./replay-bar";
import { updateIdleHarvestersButton } from "./idle-harvesters-button";
import { idleCombatUnits } from "../input/idle-combat-units";
import { damagedCombatUnits } from "../input/combat-selection";
import { selectArmyShortcutAllowed } from "../input/action-shortcuts";
import { disarmRestart } from "./restart-confirmation";
import { restartBannerSuppressed } from "./restart-effects";
import { updateSurvivalHud } from "./survival";
import { updateSandboxPanel } from "./sandbox-panel";
import { updateObjectiveStrip } from "./objective-strip";
import { settleSavedGame } from "./saved-game-ui";
export class MatchPanel {
  private map: Battlefield | null = null;
  private weatherPhase: boolean | undefined;
  private readonly enemyHq = new EnemyHqMemory();
  update(state: GameState, units: Entity[]): void {
    if (this.map !== state.map) {
      this.map = state.map;
      this.weatherPhase = undefined;
      this.enemyHq.reset();
      const id = state.map.id ?? DEFAULT_BATTLEFIELD;
      // The combat laboratory's open arena is not a battlefield (#629).
      const laboratory = state.mode === "laboratory";
      const sandbox = state.mode === "sandbox";
      const name = laboratory ? "ARENA" : BATTLEFIELDS[id].name.toUpperCase();
      $("objective-title").textContent =
        state.mode === "naval"
          ? "Command the sea."
          : state.mode === "survival"
            ? "Hold the line."
            : laboratory
              ? "Watch the engagement."
              : sandbox
                ? "Practice freely."
                : "Break their command.";
      const objectiveDetail = $("objective-detail");
      objectiveDetail.textContent =
        state.mode === "naval"
          ? "Build Ports · Train Gunboats · Destroy red HQ."
          : state.mode === "survival"
            ? "Survive 3 waves · Protect your HQ."
            : laboratory
              ? "Both squads fight on their own · Rerun to compare."
              : sandbox
                ? "Sandbox · not saved or recorded · settings below."
                : "Destroy red HQ · Protect harvesters.";
      objectiveDetail.hidden = !settings().showDetailedObjectives;
      $("operation-map").textContent = name;
      $("map-name").textContent = name;
      $("map-details").textContent =
        id === "random"
          ? `${state.map.width} × ${state.map.height} · SEED ${state.seed} · FOG OF WAR`
          : `${state.map.width} × ${state.map.height} · ${state.mode === "naval" ? "NAVAL WARFARE" : laboratory ? "COMBAT LABORATORY" : sandbox ? "SANDBOX" : "FOG OF WAR"}`;
    }
    updateSandboxPanel(state);
    updateObjectiveStrip(state);
    updateIdleHarvestersButton(units);
    const idleCount = idleCombatUnits(state.entities).length;
    $("idle-combat-count").textContent = String(idleCount).padStart(2, "0");
    $<HTMLButtonElement>("select-idle-combat").disabled =
      idleCount === 0 || !selectArmyShortcutAllowed(view);
    const damagedCount = damagedCombatUnits(state.entities).length;
    $("damaged-combat-count").textContent = String(damagedCount).padStart(
      2,
      "0",
    );
    $<HTMLButtonElement>("select-damaged-combat").disabled =
      damagedCount === 0 || !selectArmyShortcutAllowed(view);
    $("credits").textContent = state.players[0].credits.toLocaleString();
    const income = $("crystal-income");
    const rate = `+${crystalIncome.rate.toLocaleString()}/min`;
    if (income.textContent !== rate) income.textContent = rate;
    income.classList.toggle("income-falling", crystalIncome.falling);
    $("match-time").textContent = formatMatchTime(state.tick);
    const wet = raining(state.tick);
    const change = formatMatchTime(ticksUntilWeatherChange(state.tick));
    const weather = $("weather");
    weather.classList.toggle("raining", wet);
    const forecast = wet
      ? `☂ Rain · −${100 - RAIN_SPEED_PERCENT}% speed · ${change}`
      : `☀ Clear · rain in ${change}`;
    if (weather.textContent !== forecast) weather.textContent = forecast;
    const announcement = $("weather-announcement");
    if (!view.started || view.replay || state.outcome !== "playing") {
      this.weatherPhase = undefined;
      if (announcement.textContent) announcement.textContent = "";
    } else {
      if (this.weatherPhase === undefined) {
        if (announcement.textContent) announcement.textContent = "";
      } else if (this.weatherPhase !== wet) {
        announcement.textContent = wet
          ? `Rain started. Ground units move ${100 - RAIN_SPEED_PERCENT}% slower.`
          : "Rain ended.";
      }
      this.weatherPhase = wet;
    }
    const seen = observed();
    // One remembered HQ status for the header and the checklist (#940).
    const enemyHq = this.enemyHq.next(seen);
    updateEnemyHqStatus(enemyHq);
    updateNextStepsPanel(seen, enemyHq);
    updateSurvivalHud(state);
    // Riders still count against the limit, as production counts them.
    const population =
      units.length +
      countCableCarPassengers(state, 0) +
      countTransportPassengers(state, 0) +
      countGarrisonOccupants(state, 0) +
      countRepairDepotOccupants(state, 0);
    $("population").textContent = `${population} / ${POPULATION_LIMIT}`;
    $("army-count").textContent = String(
      units.filter((e) => DEFINITIONS[e.kind].behavior === "combat").length,
    ).padStart(2, "0");

    const paused = view.replay ? view.replay.paused : view.paused;
    const bannerHidden =
      !paused ||
      !view.started ||
      state.outcome !== "playing" ||
      !!view.replay ||
      restartBannerSuppressed();
    $("paused-banner").hidden = bannerHidden;
    if (bannerHidden) disarmRestart();
    // The tutorial's director lives outside the saved state (#147), a
    // laboratory fight is never saved (#629) and a Sandbox is practice only
    // (#725), so none of them offers a save button (#722, #814).
    const unsaveable =
      view.practice || state.mode === "laboratory" || state.mode === "sandbox";
    $("pause-save").hidden = unsaveable;
    $("pause-checkpoint").hidden = unsaveable;
    $("pause").innerHTML = `${paused ? "Resume" : "Pause"} <kbd>SPACE</kbd>`;
    $("message").textContent = view.patrolMode
      ? "Click the far end of the patrol route. Esc cancels."
      : view.attackMode
        ? "Attack move: click a destination on the battlefield."
        : view.message;
    // A replay ends in the same state as the match; it must not show the
    // result card again or count the match a second time. While no result
    // card is shown, the screen-reader announcement stays empty.
    if (state.outcome !== "playing" && !view.replay) {
      settleSavedGame();
      showResult(state);
    } else clearResultAnnouncement();
    updateReplayUi();
  }
}
