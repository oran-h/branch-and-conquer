import { enterTargeting, registerTargeting } from "./targeting";

/**
 * Pan mode (#679): while it is on, a plain left drag on the battlefield pans
 * the camera, for players on a trackpad without a middle button. It is a
 * click-to-target mode like the others, so choosing it cancels building
 * placement, aiming, Attack move or Patrol, and choosing any of those turns
 * it off.
 */
let active = false;
const exitListeners = new Set<() => void>();

/** Let the input controller end gestures that belong to Pan mode on any exit. */
export function onPanModeExit(listener: () => void): () => void {
  exitListeners.add(listener);
  return () => exitListeners.delete(listener);
}

export const panModeActive = (): boolean => active;

export function exitPanMode(): void {
  if (!active) return;
  active = false;
  for (const listener of exitListeners) listener();
}
registerTargeting("pan", exitPanMode, panModeActive);

/** Turns Pan mode on or off; returns whether it is now on. */
export function togglePanMode(): boolean {
  if (active) {
    exitPanMode();
    return false;
  }
  enterTargeting("pan");
  active = true;
  return true;
}
