import {
  isStrategicObjectivesSetting,
  type BattlefieldId,
  type GameMode,
  type StrategicObjectivesSetting,
} from "@bac/shared";
import type { BattleScene } from "../game/BattleScene";
import { $ } from "./dom";

/** Whether a battlefield + game mode combination supports Strategic Objectives. */
export function objectivesSupportedFor(
  battlefield: BattlefieldId,
  mode: GameMode,
): boolean {
  if (mode === "survival" || mode === "laboratory") return false;
  return (
    battlefield === "verdant-divide" ||
    battlefield === "tidal-reach" ||
    battlefield === "random"
  );
}

/** Concise helper caption explaining the resolved Strategic Objectives behavior. */
export function objectivesHintText(
  battlefield: BattlefieldId,
  mode: GameMode,
  setting: StrategicObjectivesSetting,
): string {
  if (mode === "survival") return "Disabled in Survival (wave defense mode).";
  if (battlefield === "copper-spring" || battlefield === "alpine-spring")
    return "Not supported on compact 40×28 battlefields — playing classic rules.";
  if (setting === "disabled")
    return "Objectives disabled — classic HQ and expansion-anchor construction.";
  if (battlefield === "tidal-reach")
    return "1 central island beachhead objective active.";
  if (battlefield === "random")
    return "Up to 3 deterministic objectives (falls back to classic rules if terrain cannot fit them).";
  return "3 strategic objectives active on Verdant Divide (A–C).";
}

export const OBJECTIVES_CHOICE_MARKUP = `<div id="objectives-section" class="setup-section">
              <div class="setup-label-row">
                <span id="objectives-group-label" class="setup-label">Strategic objectives</span>
                <div class="setting-choices" role="group" aria-labelledby="objectives-group-label">
                  <button id="objectives-recommended" type="button" class="difficulty-choice" data-objectives-setting="recommended" aria-pressed="true" title="Use the battlefield and mode default.">Recommended</button>
                  <button id="objectives-enabled" type="button" class="difficulty-choice" data-objectives-setting="enabled" aria-pressed="false" title="Enable strategic objectives when supported by the battlefield.">Enabled</button>
                  <button id="objectives-disabled" type="button" class="difficulty-choice" data-objectives-setting="disabled" aria-pressed="false" title="Play without strategic objectives using classic expansion anchors.">Disabled</button>
                </div>
              </div>
              <p id="objectives-hint" class="setup-hint"></p>
            </div>`;

export function renderObjectivesChoice(
  battle: BattleScene,
  battlefield: BattlefieldId,
  mode: GameMode,
): void {
  const supported = objectivesSupportedFor(battlefield, mode);
  const current = battle.objectivesSetting;
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "button[data-objectives-setting]",
  )) {
    const value = button.dataset.objectivesSetting;
    const isEnabledBtn = value === "enabled";
    button.disabled = isEnabledBtn && !supported;
    button.setAttribute("aria-pressed", String(value === current));
  }
  const hint = $("objectives-hint");
  hint.textContent = objectivesHintText(battlefield, mode, current);
}

export function bindObjectivesChoice(
  battle: BattleScene,
  onChange: () => void,
): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "button[data-objectives-setting]",
  )) {
    button.addEventListener("click", () => {
      const choice = button.dataset.objectivesSetting;
      if (isStrategicObjectivesSetting(choice)) {
        battle.setObjectivesSetting(choice);
        onChange();
      }
    });
  }
}
