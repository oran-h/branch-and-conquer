/**
 * Click-to-target actions (airstrike aiming, building placement, future
 * abilities) are mutually exclusive: entering one cancels every other, so
 * the most recently chosen action is the only one a battlefield click can
 * trigger. Each action registers when it is active and how to cancel itself.
 */
const modes = new Map<
  string,
  { isActive: () => boolean; cancel: () => void }
>();

export function registerTargeting(
  mode: string,
  cancel: () => void,
  isActive: () => boolean,
): void {
  modes.set(mode, { cancel, isActive });
}

export function hasActiveTargeting(): boolean {
  for (const { isActive } of modes.values()) if (isActive()) return true;
  return false;
}

/** Cancels every targeting mode except `mode`, which is about to start. */
export function enterTargeting(mode: string): void {
  for (const [other, { cancel }] of modes) if (other !== mode) cancel();
}
