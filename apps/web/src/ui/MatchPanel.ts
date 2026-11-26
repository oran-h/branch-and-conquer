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
} from "@bac/simulation";
import { crystalIncome } from "../game/crystal-income";
import { observed, view } from "../game/session";
import { updateEnemyHqStatus } from "./enemy-hq-status";
import { $ } from "./dom";
import { formatMatchTime } from "./match-summary";
import { showResult } from "./result-screen";
import { updateReplayUi } from "./replay-bar";
import { updateIdleHarvestersButton } from "./idle-harvesters-button";
import { idleCombatUnits } from "../input/idle-combat-units";
import { selectArmyShortcutAllowed } from "../input/action-shortcuts";
import { disarmRestart } from "./restart-confirmation";
import { updateSurvivalHud } from "./survival";
import { settleSavedGame } from "./saved-game-ui";
import { PauseAnnouncer, setStatus } from "./pause-announcement";
export class MatchPanel {
  private map: Battlefield | null = null;
  private readonly pause = new PauseAnnouncer();
  /** `view.message` as the previous frame left it. */
  private lastMessage = "";
  update(state: GameState, units: Entity[]): void {
    if (this.map !== state.map) {
      this.map = state.map;
      const id = state.map.id ?? DEFAULT_BATTLEFIELD;
      const name = BATTLEFIELDS[id].name.toUpperCase();
      $("objective-title").textContent =
        state.mode === "naval" ? "Command the sea." : "Break their command.";
      $("objective-detail").textContent =
        state.mode === "naval"
          ? "Build Ports · Train Gunboats · Destroy red HQ."
          : "Destroy red HQ · Protect harvesters.";
      $("operation-map").textContent = name;
      $("map-name").textContent = name;
      $("map-details").textContent =
        id === "random"
          ? `${state.map.width} × ${state.map.height} · SEED ${state.seed} · FOG OF WAR`
          : `${state.map.width} × ${state.map.height} · ${state.mode === "naval" ? "NAVAL WARFARE" : "FOG OF WAR"}`;
    }
    updateIdleHarvestersButton(units);
    const idleCount = idleCombatUnits(state.entities).length;
    $("idle-combat-count").textContent = String(idleCount).padStart(2, "0");
    $<HTMLButtonElement>("select-idle-combat").disabled =
      idleCount === 0 || !selectArmyShortcutAllowed(view);
    $("credits").textContent = state.players[0].credits.toLocaleString();
    const income = $("crystal-income");
    const rate = `+${crystalIncome.rate.toLocaleString()}/min`;
    if (income.textContent !== rate) income.textContent = rate;
    income.classList.toggle("income-falling", crystalIncome.falling);
    $("match-time").textContent = formatMatchTime(state.tick);
    updateEnemyHqStatus(observed());
    updateSurvivalHud(state);
    // Riders still count against the limit, as production counts them.
    const population =
      units.length +
      countCableCarPassengers(state, 0) +
      countTransportPassengers(state, 0);
    $("population").textContent = `${population} / ${POPULATION_LIMIT}`;
    $("army-count").textContent = String(
      units.filter((e) => DEFINITIONS[e.kind].behavior === "combat").length,
    ).padStart(2, "0");

    const paused = view.replay ? view.replay.paused : view.paused;
    const bannerHidden =
      !paused || !view.started || state.outcome !== "playing" || !!view.replay;
    $("paused-banner").hidden = bannerHidden;
    if (bannerHidden) disarmRestart();
    const live = view.started && state.outcome === "playing" && !view.replay;
    const announcement = this.pause.next(state, !bannerHidden, live);
    // A message written since the last frame (such as "Resume the match to
    // build." for a key pressed right after Space) is more specific than the
    // announcement and already reports the pause, so it is kept.
    if (announcement && view.message === this.lastMessage)
      view.message = announcement;
    this.lastMessage = view.message;
    // The tutorial's director lives outside the saved state (#147).
    $("pause-save").hidden = view.practice;
    $("pause").innerHTML = `${paused ? "Resume" : "Pause"} <kbd>SPACE</kbd>`;
    setStatus(
      $("message"),
      view.patrolMode
        ? "Click the far end of the patrol route. Esc cancels."
        : view.attackMode
          ? "Attack move: click a destination on the battlefield."
          : view.message,
    );
    // A replay ends in the same state as the match; it must not show the
    // result card again or count the match a second time.
    if (state.outcome !== "playing" && !view.replay) {
      settleSavedGame();
      showResult(state);
    }
    updateReplayUi();
  }
}
