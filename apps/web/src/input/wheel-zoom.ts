/** Zoom factors of one mouse-wheel notch, as before #606. */
const ZOOM_OUT_STEP = 0.9;
const ZOOM_IN_STEP = 1.1;

/**
 * Pixel delta of one mouse-wheel notch. Browsers report about 100 px per
 * notch, so a notch keeps its full step, while the many small deltas of a
 * trackpad swipe add up to the same zoom instead of one step each (#606).
 */
export const NOTCH_PIXELS = 100;

/**
 * Pixel delta worth one step during a pinch. Browsers report a trackpad pinch
 * as a wheel event with `ctrlKey` set and much smaller deltas than a swipe.
 */
export const PINCH_PIXELS = 10;

/** `WheelEvent.DOM_DELTA_PIXEL`, without relying on the DOM global. */
const DOM_DELTA_PIXEL = 0;

/** What `wheelZoomFactor` reads from a wheel event. */
export interface WheelInput {
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
}

/**
 * The zoom factor for one wheel event; 1 when it should not zoom.
 *
 * A delta of at least one notch is one full step, exactly as before, so a
 * mouse wheel is unchanged. A smaller pixel delta zooms by the matching
 * fraction of a step (`step ** (delta / notch)`), so a trackpad zooms
 * gradually. Line and page deltas are whole notches.
 */
export function wheelZoomFactor({
  deltaY,
  deltaMode,
  ctrlKey,
}: WheelInput): number {
  if (!deltaY || !Number.isFinite(deltaY)) return 1;
  const step = deltaY > 0 ? ZOOM_OUT_STEP : ZOOM_IN_STEP;
  if (deltaMode !== DOM_DELTA_PIXEL) return step;
  const notch = ctrlKey ? PINCH_PIXELS : NOTCH_PIXELS;
  return step ** Math.min(1, Math.abs(deltaY) / notch);
}
