import type { GameState } from "@bac/shared";
import { sound } from "../audio";
import { view } from "../game/session";
import { $ } from "./dom";

/** Must match fade durations in main-menu.css (#714). */
const FADE_IN_MS = 450;
const FADE_OUT_MS = 650;
const SAFETY_MS = FADE_IN_MS + FADE_OUT_MS + 200;
const FADE_IN_EASING = "cubic-bezier(0.33, 1, 0.68, 1)";
const FADE_OUT_EASING = "cubic-bezier(0.32, 0, 0.67, 0)";
/** Peak fallback after fade-in animation starts, not on confirm. */
const FADE_IN_FALLBACK_MS = FADE_IN_MS + 80;

type FlashRun = {
  id: number;
  match: GameState;
  restart: () => void;
  restartRan: boolean;
  fadeInDone: boolean;
  timers: ReturnType<typeof setTimeout>[];
  rafId: number | null;
  fadeInAnim: Animation | null;
  fadeOutAnim: Animation | null;
};

let pending: FlashRun | null = null;
let nextRunId = 1;

/** True while the pause-menu restart effect is in flight; blocks re-confirm. */
export function isRestartFlashPending(): boolean {
  return pending !== null;
}

/** Keeps MatchPanel from showing the pause banner while the effect runs (#717). */
export function restartBannerSuppressed(): boolean {
  return pending !== null;
}

function cancelOverlayAnimations(overlay: HTMLElement): void {
  for (const animation of overlay.getAnimations()) animation.cancel();
}

function disposeOverlay(overlay: HTMLElement): void {
  cancelOverlayAnimations(overlay);
  overlay.classList.remove(
    "fade-in",
    "fade-out",
    "restart-flash-blocking",
    "restart-flash--hidden",
  );
  overlay.classList.add("restart-flash--hidden");
  overlay.style.removeProperty("opacity");
  overlay.setAttribute("aria-hidden", "true");
}

function finishRun(runId: number): void {
  if (!pending || pending.id !== runId) return;
  const run = pending;
  const overlay = $<HTMLElement>("restart-flash");
  for (const timer of run.timers) clearTimeout(timer);
  if (run.rafId !== null) cancelAnimationFrame(run.rafId);
  if (run.fadeInAnim) run.fadeInAnim.onfinish = null;
  if (run.fadeOutAnim) run.fadeOutAnim.onfinish = null;
  disposeOverlay(overlay);
  pending = null;
}

function runRestartOnce(runId: number): void {
  if (!pending || pending.id !== runId || pending.restartRan) return;
  if (view.state !== pending.match) {
    finishRun(runId);
    return;
  }
  pending.restartRan = true;
  pending.restart();
}

function scheduleSafety(runId: number): void {
  if (!pending || pending.id !== runId) return;
  const safetyTimer = setTimeout(() => {
    if (!pending || pending.id !== runId) return;
    runRestartOnce(runId);
    finishRun(runId);
  }, SAFETY_MS);
  pending.timers.push(safetyTimer);
}

function flashOpacity(overlay: HTMLElement): number {
  return parseFloat(getComputedStyle(overlay).opacity);
}

function completeFadeIn(runId: number, overlay: HTMLElement): void {
  if (!pending || pending.id !== runId || pending.fadeInDone) return;
  pending.fadeInDone = true;
  if (pending.fadeInAnim) pending.fadeInAnim.onfinish = null;
  runRestartOnce(runId);
  beginFadeOut(runId, overlay);
}

/** Restart only after compositor reports a visible opacity sample. */
function finishFadeInAfterVisible(runId: number, overlay: HTMLElement): void {
  if (!pending || pending.id !== runId || pending.fadeInDone) return;
  const deadline = performance.now() + 2_000;
  const step = () => {
    if (!pending || pending.id !== runId || pending.fadeInDone) return;
    if (flashOpacity(overlay) > 0.1) {
      completeFadeIn(runId, overlay);
      return;
    }
    if (performance.now() < deadline) {
      pending.rafId = requestAnimationFrame(step);
      return;
    }
    completeFadeIn(runId, overlay);
  };
  pending.rafId = requestAnimationFrame(step);
}

function beginFadeOut(runId: number, overlay: HTMLElement): void {
  if (!pending || pending.id !== runId) return;
  const run = pending;
  overlay.classList.remove("fade-in");
  overlay.classList.add("fade-out");
  cancelOverlayAnimations(overlay);

  const fadeOut = overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: FADE_OUT_MS,
    fill: "forwards",
    easing: FADE_OUT_EASING,
  });
  run.fadeOutAnim = fadeOut;
  fadeOut.onfinish = () => {
    if (!pending || pending.id !== runId) return;
    finishRun(runId);
  };
  const endTimer = setTimeout(() => finishRun(runId), FADE_OUT_MS + 80);
  run.timers.push(endTimer);
}

function startFadeIn(runId: number, overlay: HTMLElement): void {
  if (!pending || pending.id !== runId) return;
  const run = pending;
  cancelOverlayAnimations(overlay);
  overlay.classList.remove("fade-out", "restart-flash--hidden");
  overlay.classList.add("restart-flash-blocking", "fade-in");
  overlay.style.removeProperty("opacity");
  overlay.setAttribute("aria-hidden", "false");

  const fadeIn = overlay.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: FADE_IN_MS,
    fill: "forwards",
    easing: FADE_IN_EASING,
  });
  run.fadeInAnim = fadeIn;
  fadeIn.onfinish = () => finishFadeInAfterVisible(runId, overlay);

  const peakFallback = setTimeout(() => {
    if (!pending || pending.id !== runId) return;
    if (!pending.fadeInDone && fadeIn.playState !== "finished") fadeIn.finish();
    else if (!pending.fadeInDone) finishFadeInAfterVisible(runId, overlay);
  }, FADE_IN_FALLBACK_MS);
  run.timers.push(peakFallback);
  scheduleSafety(runId);
}

/**
 * Brief full-screen white flash, then runs `restart` at most once. Pause-menu
 * restart only (#714).
 */
export function playRestartFlash(restart: () => void): void {
  if (pending) return;

  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;

  if (reducedMotion) {
    sound("restart-blast");
    restart();
    return;
  }

  const match = view.state;
  const overlay = $<HTMLElement>("restart-flash");
  const runId = nextRunId++;
  pending = {
    id: runId,
    match,
    restart,
    restartRan: false,
    fadeInDone: false,
    timers: [],
    rafId: null,
    fadeInAnim: null,
    fadeOutAnim: null,
  };

  sound("restart-blast");
  overlay.classList.add("restart-flash--hidden");
  overlay.classList.remove("fade-in", "fade-out", "restart-flash-blocking");
  void overlay.getBoundingClientRect();

  pending.rafId = requestAnimationFrame(() => {
    if (!pending || pending.id !== runId) return;
    pending.rafId = null;
    startFadeIn(runId, overlay);
  });
}

/** Test-only cleanup. */
export function resetRestartFlashForTests(): void {
  if (!pending) return;
  finishRun(pending.id);
  nextRunId = 1;
}
// guard smoke test ‮
