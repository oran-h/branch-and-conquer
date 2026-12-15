import type { GameState, SandboxOpponentSetting } from "@bac/shared";
import {
  SANDBOX_OPPONENT_SETTINGS,
  sandboxOpponentSetting,
} from "@bac/simulation";
import { issue, view } from "../game/session";
import { $ } from "./dom";

/**
 * The Sandbox panel (#725): opponent, unlimited credits and reveal map. Each
 * control issues the ordinary `sandbox-settings` command, so the panel only
 * reflects what the simulation holds and never changes the state itself.
 */

const OPPONENT_LABELS: Record<SandboxOpponentSetting, string> = {
  off: "Off",
  passive: "Passive",
  easy: "Easy",
  normal: "Normal",
  hard: "Hard",
};

const OPPONENT_TITLES: Record<SandboxOpponentSetting, string> = {
  off: "Red does nothing; red units you place hold position.",
  passive:
    "Red's units defend in place: they fire at enemies in range but never move.",
  easy: "The relaxed Easy opponent plans from the current state.",
  normal: "The ordinary Normal opponent plans from the current state.",
  hard: "The ordinary Hard opponent plans from the current state.",
};

export function sandboxPanelMarkup(): string {
  const opponents = SANDBOX_OPPONENT_SETTINGS.map(
    (setting) =>
      `<button id="sandbox-opponent-${setting}" type="button" class="sandbox-choice" data-sandbox-opponent="${setting}" aria-pressed="false" title="${OPPONENT_TITLES[setting]}">${OPPONENT_LABELS[setting]}</button>`,
  ).join("");
  return `<section id="sandbox-panel" class="sandbox-panel" aria-labelledby="sandbox-title" hidden>
        <div class="sandbox-heading"><h2 id="sandbox-title">Sandbox</h2><span class="sandbox-practice">Practice only · not saved or recorded</span></div>
        <div class="sandbox-row"><span id="sandbox-opponent-label" class="sandbox-label">Opponent</span><div class="sandbox-choices" role="group" aria-labelledby="sandbox-opponent-label">${opponents}</div></div>
        <div class="sandbox-row"><button id="sandbox-credits" type="button" class="sandbox-toggle" aria-pressed="true" title="Keep both banks full. Turning it off resets both sides to the normal Skirmish opening credits.">Unlimited credits</button><button id="sandbox-reveal" type="button" class="sandbox-toggle" title="Explore the whole map for you. This cannot be undone in this match.">Reveal map</button></div>
      </section>`;
}

export function bindSandboxPanel(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "button[data-sandbox-opponent]",
  ))
    button.addEventListener("click", () => {
      const opponent = button.dataset.sandboxOpponent as SandboxOpponentSetting;
      if (opponent === sandboxOpponentSetting(view.state)) return;
      if (issue({ type: "sandbox-settings", opponent }))
        view.message = `Sandbox opponent: ${OPPONENT_LABELS[opponent]}.`;
    });
  $("sandbox-credits").addEventListener("click", () => {
    const unlimitedCredits = !view.state.sandbox?.unlimitedCredits;
    if (issue({ type: "sandbox-settings", unlimitedCredits }))
      view.message = unlimitedCredits
        ? "Sandbox: unlimited credits on."
        : "Sandbox: unlimited credits off. Both sides start from the opening bank.";
  });
  $("sandbox-reveal").addEventListener("click", () => {
    if (view.state.sandbox?.mapRevealed) return;
    if (issue({ type: "sandbox-settings", revealMap: true }))
      view.message = "Sandbox: the whole map is revealed.";
  });
}

export function updateSandboxPanel(state: Readonly<GameState>): void {
  const panel = $("sandbox-panel");
  const sandbox = state.mode === "sandbox" ? state.sandbox : undefined;
  panel.hidden = !sandbox;
  if (!sandbox) return;
  const active = sandboxOpponentSetting(state);
  const blocked = !view.started || view.paused || state.outcome !== "playing";
  for (const button of panel.querySelectorAll<HTMLButtonElement>(
    "button[data-sandbox-opponent]",
  )) {
    const pressed = String(button.dataset.sandboxOpponent === active);
    if (button.getAttribute("aria-pressed") !== pressed)
      button.setAttribute("aria-pressed", pressed);
    button.disabled = blocked;
  }
  const credits = $<HTMLButtonElement>("sandbox-credits");
  const unlimited = String(sandbox.unlimitedCredits);
  if (credits.getAttribute("aria-pressed") !== unlimited)
    credits.setAttribute("aria-pressed", unlimited);
  credits.disabled = blocked;
  const reveal = $<HTMLButtonElement>("sandbox-reveal");
  reveal.disabled = blocked || sandbox.mapRevealed;
  const label = sandbox.mapRevealed ? "Map revealed" : "Reveal map";
  if (reveal.textContent !== label) reveal.textContent = label;
}
