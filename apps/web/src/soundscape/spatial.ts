/**
 * Camera-relative mix for observed combat SFX (#338). Presentation only —
 * positions come from already-observed BattleEvents, never hidden state.
 */

export type AudioListener = {
  /** Camera world-view centre in world pixels. */
  x: number;
  y: number;
  /** Visible world-pixel width/height (after zoom). */
  width: number;
  height: number;
};

export type SpatialMix = {
  /** 0..1 multiply applied to the synth voice level. */
  gain: number;
  /** -1 (left) .. 1 (right). */
  pan: number;
};

/** Full-loudness centre mix when the camera is unavailable (tests, headless). */
export const FLAT_MIX: SpatialMix = { gain: 1, pan: 0 };

/**
 * How far a cue stays audible relative to the visible diagonal.
 * Larger reach = heard from farther off-screen.
 */
export type SpatialReach = "near" | "normal" | "far";

const REACH: Record<SpatialReach, number> = {
  near: 0.55,
  normal: 0.85,
  far: 1.35,
};

const MIN_GAIN = 0.04;

export function spatialMix(
  worldX: number,
  worldY: number,
  listener: AudioListener | undefined,
  reach: SpatialReach = "normal",
): SpatialMix {
  if (!listener || listener.width <= 0 || listener.height <= 0) return FLAT_MIX;
  const dx = worldX - listener.x;
  const dy = worldY - listener.y;
  const halfDiag =
    Math.hypot(listener.width, listener.height) / 2 || listener.width / 2;
  const ref = halfDiag * REACH[reach];
  const distance = Math.hypot(dx, dy);
  // Smooth inverse-square-ish falloff; continuous under pan/zoom.
  const gain = Math.max(MIN_GAIN, 1 / (1 + (distance / ref) ** 2));
  const pan = Math.max(-1, Math.min(1, dx / (listener.width * 0.55)));
  return { gain, pan };
}
