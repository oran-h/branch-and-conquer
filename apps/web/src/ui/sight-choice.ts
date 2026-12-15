import type { BattleScene } from "../game/BattleScene";

/**
 * The main menu's fog-of-war choice (#358): the permanent shroud (Classic,
 * the default) or live sight. Chosen before a match starts and kept across
 * Play again and the main menu, like the difficulty; it applies to both
 * players, the computer opponent included.
 */
export const SIGHT_CHOICE_MARKUP = `<div id="sight-section" class="setup-section">
              <div class="setup-label-row">
                <span id="sight-group-label" class="setup-label">Fog of war</span>
                <div class="setting-choices" role="group" aria-labelledby="sight-group-label">
                  <button id="sight-classic" type="button" class="difficulty-choice" data-live-sight="false" aria-pressed="true" title="Explored ground stays in view for the rest of the match.">Classic</button>
                  <button id="sight-live" type="button" class="difficulty-choice" data-live-sight="true" aria-pressed="false" title="Enemies show only where your units see now; the rest of the map is blurred.">Live sight</button>
                </div>
              </div>
            </div>`;

/** Marks the button for the next match's sight rule as pressed. */
export function renderSightChoice(battle: BattleScene): void {
  const live = battle.liveSight;
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "button[data-live-sight]",
  ))
    button.setAttribute(
      "aria-pressed",
      String((button.dataset.liveSight === "true") === live),
    );
}

export function bindSightChoice(battle: BattleScene): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "button[data-live-sight]",
  ))
    button.addEventListener("click", () => {
      battle.setLiveSight(button.dataset.liveSight === "true");
      renderSightChoice(battle);
    });
  renderSightChoice(battle);
}
