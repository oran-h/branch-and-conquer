import type { GameState } from "@bac/shared";
import { sound } from "../audio";
import { view } from "../game/session";
import { $ } from "./dom";

/** Whole sequence from fall to fade-out (skirmish pause restart nuke). */
const DURATION_MS = 5000;
const RESTART_FRACTION = 0.68;
const RESTART_MS = Math.round(DURATION_MS * RESTART_FRACTION);
const SAFETY_MS = DURATION_MS + 400;

type NukeRun = {
  id: number;
  match: GameState;
  restart: () => void;
  restartRan: boolean;
  timers: ReturnType<typeof setTimeout>[];
  sequenceAnim: Animation | null;
  warheadAnim: Animation | null;
};

let pending: NukeRun | null = null;
let nextRunId = 1;

export function isRestartNukePending(): boolean {
  return pending !== null;
}

function disposeLayer(
  layer: HTMLElement,
  warhead: HTMLElement,
  flash: HTMLElement,
): void {
  for (const node of [layer, warhead, flash]) {
    for (const animation of node.getAnimations()) animation.cancel();
  }
  layer.classList.add("restart-nuke--hidden");
  layer.classList.remove("restart-nuke-blocking");
  layer.setAttribute("aria-hidden", "true");
  warhead.hidden = true;
  flash.style.removeProperty("opacity");
  flash.style.removeProperty("backgroundColor");
}

function finishRun(runId: number): void {
  if (!pending || pending.id !== runId) return;
  const run = pending;
  const layer = $<HTMLElement>("restart-nuke-layer");
  const warhead = $<HTMLElement>("restart-nuke-warhead");
  const flash = $<HTMLElement>("restart-nuke-flash");
  for (const timer of run.timers) clearTimeout(timer);
  if (run.sequenceAnim) run.sequenceAnim.onfinish = null;
  if (run.warheadAnim) run.warheadAnim.onfinish = null;
  disposeLayer(layer, warhead, flash);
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

/**
 * Five-second skirmish restart: warhead fall, red impact, white hold with
 * `restart-blast`, then `restart` while the flash lingers.
 */
export function playRestartNuke(restart: () => void): void {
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
  const layer = $<HTMLElement>("restart-nuke-layer");
  const warhead = $<HTMLElement>("restart-nuke-warhead");
  const flash = $<HTMLElement>("restart-nuke-flash");
  const runId = nextRunId++;

  pending = {
    id: runId,
    match,
    restart,
    restartRan: false,
    timers: [],
    sequenceAnim: null,
    warheadAnim: null,
  };

  sound("restart-blast");

  layer.classList.remove("restart-nuke--hidden");
  layer.classList.add("restart-nuke-blocking");
  layer.setAttribute("aria-hidden", "false");
  warhead.hidden = false;
  flash.style.opacity = "0";
  flash.style.backgroundColor = "transparent";
  void layer.getBoundingClientRect();

  const warheadFall = warhead.animate(
    [
      { transform: "translate(-50%, -120%) rotate(-8deg)", opacity: 1 },
      { transform: "translate(-50%, 72vh) rotate(12deg)", opacity: 1 },
      { transform: "translate(-50%, 75vh) rotate(14deg)", opacity: 0 },
    ],
    {
      duration: 2000,
      fill: "forwards",
      easing: "cubic-bezier(0.55, 0.06, 0.68, 0.98)",
    },
  );
  pending.warheadAnim = warheadFall;
  warheadFall.onfinish = () => {
    warhead.hidden = true;
  };

  const sequence = flash.animate(
    [
      { offset: 0, opacity: 0, backgroundColor: "rgba(0, 0, 0, 0)" },
      { offset: 0.4, opacity: 0, backgroundColor: "rgba(0, 0, 0, 0)" },
      {
        offset: 0.52,
        opacity: 1,
        backgroundColor: "rgba(160, 35, 22, 0.92)",
      },
      {
        offset: 0.62,
        opacity: 1,
        backgroundColor: "rgba(255, 90, 45, 0.96)",
      },
      {
        offset: 0.68,
        opacity: 1,
        backgroundColor: "rgba(255, 248, 236, 1)",
      },
      {
        offset: 0.84,
        opacity: 1,
        backgroundColor: "rgba(255, 248, 236, 1)",
      },
      {
        offset: 1,
        opacity: 0,
        backgroundColor: "rgba(255, 248, 236, 0)",
      },
    ],
    {
      duration: DURATION_MS,
      fill: "forwards",
      easing: "linear",
    },
  );
  pending.sequenceAnim = sequence;
  sequence.onfinish = () => finishRun(runId);

  const restartTimer = setTimeout(() => runRestartOnce(runId), RESTART_MS);
  pending.timers.push(restartTimer);
  scheduleSafety(runId);
}

/** Test-only cleanup. */
export function resetRestartNukeForTests(): void {
  if (!pending) return;
  finishRun(pending.id);
  nextRunId = 1;
}
