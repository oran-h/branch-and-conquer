import type { Point } from "@bac/shared";

export const DOG_TROT_POSES = 8;
const STRIDE = 920; // One full cycle per 0.92 tile of travel.

// A diagonal pair swings forward together while the other pair carries the chassis.
export function dogLegPose(frame: number, oppositePair: boolean) {
  if (frame === 0) return { reach: 0, lift: 0 };
  const phase =
    ((frame - 1) / DOG_TROT_POSES + (oppositePair ? 0.5 : 0)) * Math.PI * 2;
  return {
    reach: -5.5 * Math.cos(phase),
    lift: 4 * Math.max(0, Math.sin(phase)),
  };
}

/** Carry completed travel between simulation steps, then interpolate only the current step. */
export class RobotDogGait {
  private stepStart?: Point;
  private distance = 0;

  frame(start: Point, end: Point, interpolation: number, resting: boolean) {
    if (resting || (start.x === end.x && start.y === end.y)) {
      this.stepStart = undefined;
      this.distance = 0;
      return 0;
    }
    if (this.stepStart && this.stepStart !== start) {
      this.distance =
        (this.distance +
          Math.hypot(start.x - this.stepStart.x, start.y - this.stepStart.y)) %
        STRIDE;
    }
    this.stepStart = start;
    const step = Math.hypot(end.x - start.x, end.y - start.y);
    const phase = (this.distance + step * interpolation) % STRIDE;
    return 1 + Math.floor((phase / STRIDE) * DOG_TROT_POSES);
  }
}
