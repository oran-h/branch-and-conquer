import type { GameState } from "@bac/shared";
import { sound } from "../audio";
import { view } from "../game/session";
import { $ } from "./dom";

/** Left-to-right flood; leading edge (right) is wave-4, tail wave-1; handoffs crossfade. */
const FILL_TIME_FRACTION = 0.8;
const DURATION_MS = 6000;
const FILL_MS = Math.round(DURATION_MS * FILL_TIME_FRACTION);
const RESTART_FRACTION = 0.85;
const RESTART_MS = Math.round(DURATION_MS * RESTART_FRACTION);
const SAFETY_MS = DURATION_MS + 400;
/** 6s total: 80% fill (~4.8s), 20% handoffs (~1.2s, ends all wave-1). */
const SPREAD_PHASE = 1;
const HANDOFF_COMPLETE_PROGRESS = SPREAD_PHASE;
const FILL_COMPLETE_PROGRESS = FILL_MS / DURATION_MS;
/** Slow flood from 0% width (no mid-run snap). */
const FILL_CURVE = [
  { offset: 0, visible: 0 },
  { offset: 0.12, visible: 10 },
  { offset: 0.28, visible: 26 },
  { offset: 0.46, visible: 48 },
  { offset: 0.64, visible: 70 },
  { offset: FILL_COMPLETE_PROGRESS, visible: 100 },
] as const;
const PAIR_WIDTH_PERCENT = 25;
const PAIR_COUNT = 4;
const MAX_VISIBLE_PERCENT = 100 + (PAIR_COUNT - 1) * PAIR_WIDTH_PERCENT;
type WaveNum = 1 | 2 | 3 | 4;

type TsunamiRun = {
  id: number;
  match: GameState;
  restart: () => void;
  restartRan: boolean;
  timers: ReturnType<typeof setTimeout>[];
  clipAnim: Animation | null;
  washAnim: Animation | null;
  waveRaf: number | null;
};

let pending: TsunamiRun | null = null;
let nextRunId = 1;

export function isRestartTsunamiPending(): boolean {
  return pending !== null;
}

function clipEl(): HTMLElement {
  return $<HTMLElement>("restart-tsunami-clip");
}

function stageEl(): HTMLElement {
  return $<HTMLElement>("restart-tsunami-stage");
}

function pairEls(): HTMLElement[] {
  return [...stageEl().querySelectorAll<HTMLElement>(".restart-tsunami-pair")];
}

function pairFaces(pair: HTMLElement): [HTMLElement, HTMLElement] {
  const faces = pair.querySelectorAll<HTMLElement>(
    ".restart-tsunami-pair-face",
  );
  return [faces.item(0)!, faces.item(1)!];
}

function waveBackground(n: WaveNum): string {
  return `url(/restart-wave-${n}.png)`;
}

function setFaceWave(face: HTMLElement, n: WaveNum): void {
  face.style.backgroundImage = waveBackground(n);
}

function leftClip(visiblePercent: number): string {
  const x = Math.min(MAX_VISIBLE_PERCENT, Math.max(0, visiblePercent));
  return `polygon(0 0, ${x}% 0, ${x}% 100%, 0 100%)`;
}

function visibleOnFillCurve(progress: number): number {
  const p = Math.min(FILL_COMPLETE_PROGRESS, Math.max(0, progress));
  for (let i = 0; i < FILL_CURVE.length - 1; i++) {
    const a = FILL_CURVE[i]!;
    const b = FILL_CURVE[i + 1]!;
    if (p <= b.offset) {
      const span = b.offset - a.offset;
      if (span <= 0) return b.visible;
      const t = (p - a.offset) / span;
      return a.visible + t * (b.visible - a.visible);
    }
  }
  return FILL_CURVE[FILL_CURVE.length - 1]!.visible;
}

function smoothSpreadKeyframes(): Keyframe[] {
  const frames: Keyframe[] = FILL_CURVE.map((point) => ({
    clipPath: leftClip(point.visible),
    offset: point.offset,
  }));
  frames.push(
    {
      clipPath: leftClip(MAX_VISIBLE_PERCENT),
      offset: HANDOFF_COMPLETE_PROGRESS,
    },
    { clipPath: leftClip(MAX_VISIBLE_PERCENT), offset: 1 },
  );
  return frames;
}

const FILL_BAND_BLEND = 0.35;

/** While filling: leading 25% band is wave-4; each band to the left steps down. */
export function wavesForFill(
  pairIndex: number,
  fillPercent: number,
): { lo: WaveNum; hi: WaveNum; blend: number } {
  const depth = fillPercent / PAIR_WIDTH_PERCENT;
  if (depth <= 0) return { lo: 4, hi: 4, blend: 0 };

  const active = Math.min(PAIR_COUNT, Math.max(1, Math.ceil(depth)));
  const prevActive = Math.max(1, active - 1);
  const frac = depth - Math.floor(depth);

  if (
    frac > 0 &&
    frac < FILL_BAND_BLEND &&
    active > prevActive &&
    pairIndex < active
  ) {
    if (pairIndex === active - 1) {
      return { lo: 4, hi: 4, blend: 0 };
    }
    const before = (4 - (prevActive - 1 - pairIndex)) as WaveNum;
    const after = (4 - (active - 1 - pairIndex)) as WaveNum;
    return { lo: before, hi: after, blend: frac / FILL_BAND_BLEND };
  }

  if (pairIndex >= active) return { lo: 4, hi: 4, blend: 0 };
  const w = (4 - (active - 1 - pairIndex)) as WaveNum;
  return { lo: w, hi: w, blend: 0 };
}

/** After full width: step bands down until all wave-1 (shift from 1|2|3|4). */
export function waveForPairAfterHandoff(
  pairIndex: number,
  shift: number,
): WaveNum {
  const n = 1 + pairIndex - shift;
  return (n < 1 ? 1 : n > 4 ? 4 : n) as WaveNum;
}

function shiftFloat(visiblePercent: number): number {
  if (visiblePercent <= 100) return 0;
  return (visiblePercent - 100) / PAIR_WIDTH_PERCENT;
}

function setPairBlend(
  pair: HTMLElement,
  low: WaveNum,
  high: WaveNum,
  blend: number,
): void {
  const [a, b] = pairFaces(pair);
  setFaceWave(a, low);
  setFaceWave(b, high);
  if (low === high) {
    a.style.opacity = "1";
    b.style.opacity = "0";
    return;
  }
  const t = Math.min(1, Math.max(0, blend));
  a.style.opacity = "1";
  b.style.opacity = String(t);
}

function applyPairWavesSmooth(visiblePercent: number): void {
  if (visiblePercent <= 100) {
    for (const [index, pair] of pairEls().entries()) {
      const { lo, hi, blend } = wavesForFill(index, visiblePercent);
      setPairBlend(pair, lo, hi, blend);
    }
    return;
  }
  const sf = shiftFloat(visiblePercent);
  const lowShift = Math.floor(sf);
  const blend = sf - lowShift;
  const highShift = Math.min(lowShift + 1, PAIR_COUNT - 1);
  for (const [index, pair] of pairEls().entries()) {
    const wLow = waveForPairAfterHandoff(index, lowShift);
    const wHigh = waveForPairAfterHandoff(index, highShift);
    setPairBlend(pair, wLow, wHigh, blend);
  }
}

function visiblePercentAtProgress(progress: number): number {
  if (progress <= 0) return 0;
  if (progress >= HANDOFF_COMPLETE_PROGRESS) return MAX_VISIBLE_PERCENT;
  if (progress < FILL_COMPLETE_PROGRESS) return visibleOnFillCurve(progress);
  if (progress === FILL_COMPLETE_PROGRESS) return 100;
  const handoffT =
    (progress - FILL_COMPLETE_PROGRESS) /
    (HANDOFF_COMPLETE_PROGRESS - FILL_COMPLETE_PROGRESS);
  return 100 + handoffT * (MAX_VISIBLE_PERCENT - 100);
}

function disposeLayer(
  layer: HTMLElement,
  clip: HTMLElement,
  stage: HTMLElement,
  wash: HTMLElement,
): void {
  for (const node of [layer, clip, stage, wash, ...pairEls()]) {
    for (const animation of node.getAnimations()) animation.cancel();
  }
  layer.classList.add("restart-tsunami--hidden");
  layer.classList.remove("restart-tsunami-blocking");
  layer.setAttribute("aria-hidden", "true");
  clip.style.removeProperty("clip-path");
  wash.style.removeProperty("opacity");
  for (const pair of pairEls()) {
    for (const face of pairFaces(pair)) {
      face.style.removeProperty("background-image");
      face.style.removeProperty("opacity");
    }
  }
}

function finishRun(runId: number): void {
  if (!pending || pending.id !== runId) return;
  const layer = $<HTMLElement>("restart-tsunami-layer");
  for (const timer of pending.timers) clearTimeout(timer);
  if (pending.waveRaf !== null) cancelAnimationFrame(pending.waveRaf);
  if (pending.clipAnim) pending.clipAnim.onfinish = null;
  if (pending.washAnim) pending.washAnim.onfinish = null;
  disposeLayer(
    layer,
    clipEl(),
    stageEl(),
    $<HTMLElement>("restart-tsunami-wash"),
  );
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

function startPairWaveSync(runId: number, clipAnim: Animation): void {
  const clip = clipEl();
  const tick = () => {
    if (!pending || pending.id !== runId) return;
    const timing = clipAnim.effect?.getComputedTiming();
    const progress = typeof timing?.progress === "number" ? timing.progress : 0;
    applyPairWavesSmooth(visiblePercentAtProgress(progress));
    if (clipAnim.playState === "idle" || clipAnim.playState === "finished") {
      pending.waveRaf = null;
      return;
    }
    pending.waveRaf = requestAnimationFrame(tick);
  };
  if (!pending || pending.id !== runId) return;
  pending.waveRaf = requestAnimationFrame(tick);
  void clip.getBoundingClientRect();
}

/**
 * Skirmish restart: one left-to-right flood; tail w1 → lead w4;
 * smooth crossfade as each leading pair exits the screen edge.
 */
export function playRestartTsunami(restart: () => void): void {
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
  const layer = $<HTMLElement>("restart-tsunami-layer");
  const clip = clipEl();
  const wash = $<HTMLElement>("restart-tsunami-wash");
  const runId = nextRunId++;

  pending = {
    id: runId,
    match,
    restart,
    restartRan: false,
    timers: [],
    clipAnim: null,
    washAnim: null,
    waveRaf: null,
  };

  sound("restart-tsunami");

  layer.classList.remove("restart-tsunami--hidden");
  layer.classList.add("restart-tsunami-blocking");
  layer.setAttribute("aria-hidden", "false");
  clip.style.clipPath = leftClip(0);
  applyPairWavesSmooth(0);
  wash.style.opacity = "0";
  void layer.getBoundingClientRect();

  const clipAnim = clip.animate(smoothSpreadKeyframes(), {
    duration: DURATION_MS,
    fill: "forwards",
    easing: "linear",
  });
  pending.clipAnim = clipAnim;
  startPairWaveSync(runId, clipAnim);

  const washAnim = wash.animate(
    [
      { offset: 0, opacity: 0 },
      { offset: 0.58, opacity: 0 },
      { offset: 0.76, opacity: 0.45 },
      { offset: 0.9, opacity: 0.75 },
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
export function resetRestartTsunamiForTests(): void {
  if (!pending) return;
  finishRun(pending.id);
  nextRunId = 1;
}

const preloadedWaves = new Set<WaveNum>();

/** Warm wave textures when dramatic restart options appear (skirmish pause). */
export function preloadRestartTsunamiWaves(): void {
  if (typeof Image === "undefined") return;
  for (const n of [1, 2, 3, 4] as const) {
    if (preloadedWaves.has(n)) continue;
    preloadedWaves.add(n);
    const img = new Image();
    img.src = `/restart-wave-${n}.png`;
  }
}
