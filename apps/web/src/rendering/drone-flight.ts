import type { GameObjects } from "phaser";
import { DIRECTIONS, directionFrame } from "../art/units3d/direction";

/** All distances here are display pixels at zoom 1. The simulation stays on the map. */
export function droneFlightPose(
  id: number,
  facing: number,
  tick: number,
  interpolation: number,
  horizontalStep: number,
  reducedMotion: boolean,
) {
  const time = tick + interpolation;
  const phase = reducedMotion ? 0 : Math.floor((time + id) / 2) % 2;
  return {
    frame: phase * DIRECTIONS + directionFrame(facing),
    lift: 17 + (reducedMotion ? 0 : 1.8 * Math.sin(time * 0.13 + id)),
    // Lean subtly into sideways travel. A stationary drone levels immediately.
    bank: reducedMotion
      ? 0
      : Math.max(-0.06, Math.min(0.06, horizontalStep / 4000)),
  };
}

export function drawDroneShadow(
  ground: Pick<GameObjects.Graphics, "fillStyle" | "fillEllipse">,
  x: number,
  y: number,
): void {
  // The key light is above-left for every facing; the shadow stays on the map.
  ground.fillStyle(0x0c1713, 0.16);
  ground.fillEllipse(x + 4, y + 3, 36, 11);
  ground.fillStyle(0x0c1713, 0.22);
  ground.fillEllipse(x + 4, y + 3, 26, 7);
}
