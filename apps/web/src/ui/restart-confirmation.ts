import type { GameState } from "@bac/shared";
import { view } from "../game/session";
import { $ } from "./dom";
import { isRestartEffectPending } from "./restart-effects";
import { preloadRestartTsunamiWaves } from "./restart-tsunami";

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
const nukeButton = () => $<HTMLButtonElement>("restart-nuke");
const lavaButton = () => $<HTMLButtonElement>("restart-lava");
const tsunamiButton = () => $<HTMLButtonElement>("restart-tsunami");
const restartCluster = () => $<HTMLElement>("pause-restart-cluster");

/**
 * Optional dramatic restart (nuke, etc.) for real skirmish only (#754). Tutorial
 * uses skirmish simulation state but `view.practice`, like save eligibility.
 */
export function dramaticSkirmishRestartEligible(): boolean {
  if (view.practice) return false;
  return (view.state.mode ?? "skirmish") === "skirmish";
}

function focusWithinRestartCluster(target: EventTarget | null): boolean {
  return target instanceof Node && restartCluster().contains(target);
}

function syncArmedDramaticButtons(): void {
  const show =
    stillArmed() &&
    dramaticSkirmishRestartEligible() &&
    !isRestartEffectPending();
  nukeButton().hidden = !show;
  lavaButton().hidden = !show;
  tsunamiButton().hidden = !show;
  if (show) preloadRestartTsunamiWaves();
}

export function syncRestartNukeButton(): void {
  syncArmedDramaticButtons();
}

function arm(): void {
  if (isRestartEffectPending()) return;
  armedFor = { state: view.state, tick: view.state.tick };
  button().textContent = ARMED_LABEL;
  button().classList.add("armed");
  $("restart-note").textContent = NOTE;
  syncArmedDramaticButtons();
}

/** Puts the button back to its first step. Safe to call at any time. */
export function disarmRestart(): void {
  button().textContent =
    view.state.mode === "naval" ? "Restart Naval Warfare" : LABEL;
  const wasArmed = armedFor !== null;
  if (wasArmed) {
    armedFor = null;
    button().classList.remove("armed");
    $("restart-note").textContent = "";
  }
  syncArmedDramaticButtons();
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

function bindRestartClusterFocusOut(disarm: () => void): void {
  for (const control of [
    button(),
    nukeButton(),
    lavaButton(),
    tsunamiButton(),
  ]) {
    control.addEventListener("focusout", (event) => {
      if (focusWithinRestartCluster(event.relatedTarget)) return;
      disarm();
    });
  }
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
    if (isRestartEffectPending()) return;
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
  bindRestartClusterFocusOut(disarmRestart);
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (focusWithinRestartCluster(event.target)) return;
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

/** Skirmish-only alternate restart while the ordinary control is armed. */
export function bindRestartNuke(onNuke: () => void): void {
  const control = nukeButton();
  control.addEventListener("click", (event) => {
    if (event.detail > 1) return;
    if (
      !stillArmed() ||
      !dramaticSkirmishRestartEligible() ||
      isRestartEffectPending()
    )
      return;
    disarmRestart();
    onNuke();
  });
  control.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.repeat) {
      event.preventDefault();
    }
  });
}

/** Skirmish-only lava restart while the ordinary control is armed (#824). */
export function bindRestartLava(onLava: () => void): void {
  const control = lavaButton();
  control.addEventListener("click", (event) => {
    if (event.detail > 1) return;
    if (
      !stillArmed() ||
      !dramaticSkirmishRestartEligible() ||
      isRestartEffectPending()
    )
      return;
    disarmRestart();
    onLava();
  });
  control.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.repeat) {
      event.preventDefault();
    }
  });
}

/** Skirmish-only tsunami restart while the ordinary control is armed. */
export function bindRestartTsunami(onTsunami: () => void): void {
  const control = tsunamiButton();
  control.addEventListener("click", (event) => {
    if (event.detail > 1) return;
    if (
      !stillArmed() ||
      !dramaticSkirmishRestartEligible() ||
      isRestartEffectPending()
    )
      return;
    disarmRestart();
    onTsunami();
  });
  control.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.repeat) {
      event.preventDefault();
    }
  });
}
