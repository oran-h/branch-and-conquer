import type { GameState } from "@bac/shared";
import { sound } from "../audio";
import { view } from "../game/session";
import { $ } from "./dom";

/** Center-out lava rings, then restart (#824). */
const DURATION_MS = 6000;
const RING_COUNT = 5;
const RESTART_FRACTION = 0.85;
const RESTART_MS = Math.round(DURATION_MS * RESTART_FRACTION);
const SAFETY_MS = DURATION_MS + 400;

/** Square clip inset from each edge (percent); smaller square = larger inset. */
const LAVA_RING_INSETS = ["49%", "37%", "25%", "13%", "0%"] as const;
/** Negative inset bleeds lava past the viewport so corners and edges stay covered. */
const LAVA_EDGE_BLEED = "4%";
/** Five growth steps finish before restart (~85% of the timeline). */
const SPREAD_PHASE = 0.68;

type LavaRun = {
  id: number;
  match: GameState;
  restart: () => void;
  restartRan: boolean;
  timers: ReturnType<typeof setTimeout>[];
  spreadAnim: Animation | null;
  washAnim: Animation | null;
};

let pending: LavaRun | null = null;
let nextRunId = 1;

export function isRestartLavaPending(): boolean {
  return pending !== null;
}

function ringClip(index: number): string {
  const inset = LAVA_RING_INSETS[index] ?? "0%";
  return `inset(${inset} ${inset} ${inset} ${inset})`;
}

function edgeBleedClip(): string {
  const bleed = LAVA_EDGE_BLEED;
  return `inset(-${bleed} -${bleed} -${bleed} -${bleed})`;
}

function spreadRingKeyframes(): Keyframe[] {
  const frames: Keyframe[] = [];
  for (let ring = 0; ring < RING_COUNT; ring++) {
    const start = (ring / RING_COUNT) * SPREAD_PHASE;
    const end = ((ring + 1) / RING_COUNT) * SPREAD_PHASE;
    const clip = ringClip(ring);
    frames.push({ clipPath: clip, offset: start });
    frames.push({ clipPath: clip, offset: Math.max(start, end - 0.0001) });
  }
  const bleed = edgeBleedClip();
  frames.push({ clipPath: bleed, offset: SPREAD_PHASE });
  frames.push({ clipPath: bleed, offset: 1 });
  return frames;
}

function disposeLayer(
  layer: HTMLElement,
  spread: HTMLElement,
  wash: HTMLElement,
): void {
  for (const node of [layer, spread, wash]) {
    for (const animation of node.getAnimations()) animation.cancel();
  }
  layer.classList.add("restart-lava--hidden");
  layer.classList.remove("restart-lava-blocking");
  layer.setAttribute("aria-hidden", "true");
  spread.style.removeProperty("clip-path");
  spread.style.removeProperty("opacity");
  wash.style.removeProperty("opacity");
}

function finishRun(runId: number): void {
  if (!pending || pending.id !== runId) return;
  const run = pending;
  const layer = $<HTMLElement>("restart-lava-layer");
  const spread = $<HTMLElement>("restart-lava-spread");
  const wash = $<HTMLElement>("restart-lava-wash");
  for (const timer of run.timers) clearTimeout(timer);
  if (run.spreadAnim) run.spreadAnim.onfinish = null;
  if (run.washAnim) run.washAnim.onfinish = null;
  disposeLayer(layer, spread, wash);
  pending = null;
}

function runRestartOnce(runId: number): void {
  if (!pending || pending.id !== runId || pending.restartRan) return;
  if (view.state !== pending.match) {
    finishRun(runId);
    return;
  }
  pending.restartRan = true;
  sound("restart-blast");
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
 * Six-second skirmish restart: lava tiles reveal in five centered squares
 * growing outward, bubbling/hiss audio, brief wash, then `restart`.
 */
export function playRestartLava(restart: () => void): void {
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
  const layer = $<HTMLElement>("restart-lava-layer");
  const spread = $<HTMLElement>("restart-lava-spread");
  const wash = $<HTMLElement>("restart-lava-wash");
  const runId = nextRunId++;

  pending = {
    id: runId,
    match,
    restart,
    restartRan: false,
    timers: [],
    spreadAnim: null,
    washAnim: null,
  };

  sound("restart-lava");

  layer.classList.remove("restart-lava--hidden");
  layer.classList.add("restart-lava-blocking");
  layer.setAttribute("aria-hidden", "false");
  spread.style.clipPath = ringClip(0);
  spread.style.opacity = "1";
  wash.style.opacity = "0";
  void layer.getBoundingClientRect();

  const spreadAnim = spread.animate(spreadRingKeyframes(), {
    duration: DURATION_MS,
    fill: "forwards",
    easing: "linear",
  });
  pending.spreadAnim = spreadAnim;

  const washAnim = wash.animate(
    [
      { offset: 0, opacity: 0 },
      { offset: 0.62, opacity: 0 },
      { offset: 0.78, opacity: 0.5 },
      { offset: 0.9, opacity: 0.88 },
      { offset: 1, opacity: 0 },
    ],
    { duration: DURATION_MS, fill: "forwards", easing: "linear" },
  );
  pending.washAnim = washAnim;
  washAnim.onfinish = () => finishRun(runId);

  const restartTimer = setTimeout(() => runRestartOnce(runId), RESTART_MS);
  pending.timers.push(restartTimer);
  scheduleSafety(runId);
}

/** Test-only cleanup. */
export function resetRestartLavaForTests(): void {
  if (!pending) return;
  finishRun(pending.id);
  nextRunId = 1;
}
