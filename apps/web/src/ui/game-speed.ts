import { GAME_SPEEDS, onSettingsChange, type GameSpeed } from "../settings";
import { $ } from "./dom";

export const GAME_SPEED_LABELS: Record<GameSpeed, string> = {
  slow: "Slow",
  normal: "Normal",
  fast: "Fast",
};

/** Short multiplier shown beside the match clock, e.g. "×1.5". */
export const GAME_SPEED_BADGES: Record<GameSpeed, string> = {
  slow: "×0.5",
  normal: "×1",
  fast: "×1.5",
};

/** The Game speed choice in the settings dialog. */
export function gameSpeedSetting(): string {
  const options = GAME_SPEEDS.map(
    (speed) =>
      `<label class="setting-choice"><input type="radio" name="game-speed" value="${speed}"/><span>${GAME_SPEED_LABELS[speed]} ${GAME_SPEED_BADGES[speed]}</span></label>`,
  ).join("");
  return `<fieldset class="setting-row setting-pan setting-game-speed"><legend>Game speed</legend><div class="setting-choices">${options}</div></fieldset>`;
}

/** Badge beside the match clock; hidden at Normal speed. */
export function gameSpeedBadge(): string {
  return `<span id="game-speed-badge" class="game-speed-badge" hidden></span>`;
}

/**
 * Keeps the Game speed radios and the clock badge in step with the stored
 * setting. The badge's title names the speed for screen readers and hover.
 */
export function bindGameSpeed(update: (speed: GameSpeed) => void): void {
  for (const input of document.querySelectorAll<HTMLInputElement>(
    'input[name="game-speed"]',
  ))
    input.addEventListener("change", () => {
      if (input.checked) update(input.value as GameSpeed);
    });
  onSettingsChange(({ gameSpeed }) => {
    for (const input of document.querySelectorAll<HTMLInputElement>(
      'input[name="game-speed"]',
    ))
      input.checked = input.value === gameSpeed;
    const badge = $("game-speed-badge");
    badge.hidden = gameSpeed === "normal";
    badge.textContent = `Speed ${GAME_SPEED_BADGES[gameSpeed]}`;
    // Match speed, not camera pan speed; the clock still shows game time.
    badge.title = `Game speed: ${GAME_SPEED_LABELS[gameSpeed]} (${GAME_SPEED_BADGES[gameSpeed]})`;
    badge.setAttribute("aria-label", badge.title);
  });
}
