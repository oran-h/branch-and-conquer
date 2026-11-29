import type { GameState } from "@bac/shared";
import { view } from "../game/session";
import { $ } from "./dom";
import { isRestartFlashPending } from "./restart-flash";

/**
 * The pause banner's Restart skirmish asks for a second, deliberate
 * activation before it discards a running match (issue #191). The first
 * activation only arms it; a later click or Enter restarts.
 *
 * One physical press must never do both: a held Enter's repeats are ignored,
 * the second click of a double-click does not confirm, and Space on the armed
 * button resumes the match, as the banner promises, instead of confirming.
 * Escape, resuming, or moving focus or the pointer elsewhere disarms it.
 *
 * Arming is browser presentation state only; it never touches the match.
 */
const LABEL = "Restart skirmish";
const ARMED_LABEL = "Confirm restart";
const NOTE =
  "Restarting discards this match. Click again or press Enter to confirm; Space resumes, Escape keeps it.";

/** The paused match the button was armed for, or null while disarmed. */
let armedFor: { state: GameState; tick: number } | null = null;
/** True from an Escape that disarmed until that key is released. */
let swallowingEscape = false;

const button = () => $<HTMLButtonElement>("restart-match");

function arm(): void {
  if (isRestartFlashPending()) return;
  armedFor = { state: view.state, tick: view.state.tick };
  button().textContent = ARMED_LABEL;
  button().classList.add("armed");
  $("restart-note").textContent = NOTE;
}

/** Puts the button back to its first step. Safe to call at any time. */
export function disarmRestart(): void {
  button().textContent =
    view.state.mode === "naval" ? "Restart Naval Warfare" : LABEL;
  if (!armedFor) return;
  armedFor = null;
  button().classList.remove("armed");
  $("restart-note").textContent = "";
}

/**
 * Still the same paused match the button was armed for. The banner is
 * refreshed on a timer, so a resume and a new pause between two refreshes
 * would otherwise leave an old arming in place: a paused match does not
 * advance, and a restart replaces the state object.
 */
function stillArmed(): boolean {
  return (
    armedFor !== null &&
    view.paused &&
    armedFor.state === view.state &&
    armedFor.tick === view.state.tick
  );
}

export function bindRestartConfirmation(restart: () => void): void {
  const control = button();
  control.addEventListener("click", (event) => {
    if (!stillArmed()) {
      arm();
      return;
    }
    // The second click of a double-click is part of the first gesture.
    if (event.detail > 1) return;
    if (isRestartFlashPending()) return;
    disarmRestart();
    restart();
  });
  control.addEventListener("keydown", (event) => {
    // Chromium activates a button on every repeated Enter keydown.
    if (event.key === "Enter" && event.repeat) {
      event.preventDefault();
      return;
    }
    if (event.key !== " " || !armedFor) return;
    // Space is the banner's resume key: keep it from confirming.
    event.preventDefault();
    if (event.repeat) return;
    disarmRestart();
    if (view.started && view.state.outcome === "playing") view.paused = false;
  });
  control.addEventListener("focusout", disarmRestart);
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (event.target instanceof Node && control.contains(event.target))
        return;
      disarmRestart();
    },
    true,
  );
  // Capture phase, so the Escape that disarms never reaches the battlefield,
  // which would clear the selection. Its held repeats are swallowed too: the
  // battlefield's ESC key never saw that press go down, so it would take the
  // first repeat for a new press.
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape") return;
      // A fresh press ends any earlier swallowing, even if its keyup was
      // missed (released while the window was not focused).
      if (!event.repeat) swallowingEscape = false;
      if (armedFor) {
        disarmRestart();
        swallowingEscape = true;
      } else if (!(swallowingEscape && event.repeat)) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
  document.addEventListener(
    "keyup",
    (event) => {
      if (event.key === "Escape") swallowingEscape = false;
    },
    true,
  );
}
