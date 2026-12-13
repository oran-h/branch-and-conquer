import type Phaser from "phaser";
import type { Point } from "@bac/shared";
import { settings } from "../settings";

/**
 * Touch helpers for Phone mode (the setting is `settings().phoneMode`). They
 * only add behaviour for touch pointers: with the setting off, none of this
 * runs and mouse and keyboard play is unchanged.
 */

/** A finger drifts more than a mouse: this far (px) is still a tap. */
const TOUCH_TAP_SLOP = 12;

/** One finger press, from touch down until it lifts. */
export interface TouchPress {
  x: number;
  y: number;
  /** The press began on empty ground, not on a unit or building. */
  onGround: boolean;
  /** The finger has moved past the tap slop: this is a drag, not a tap. */
  dragging: boolean;
  lastX: number;
  lastY: number;
}

/**
 * One finger moving. Past the tap slop the press becomes a drag: it pans the
 * camera when it began on empty ground, and does nothing when it began on a
 * unit or building. Either way it is no longer a tap, and a touch never
 * draws a selection box (box-select is for the mouse).
 */
export function handleTouchCameraDrag(
  press: TouchPress,
  pointer: Pick<Phaser.Input.Pointer, "x" | "y">,
  camera: { panByScreenDelta(dx: number, dy: number): void },
): void {
  if (!press.dragging) {
    if (Math.hypot(pointer.x - press.x, pointer.y - press.y) < TOUCH_TAP_SLOP)
      return;
    press.dragging = true;
    press.lastX = pointer.x;
    press.lastY = pointer.y;
    return;
  }
  if (press.onGround)
    camera.panByScreenDelta(pointer.x - press.lastX, pointer.y - press.lastY);
  press.lastX = pointer.x;
  press.lastY = pointer.y;
}

/** Turns two fingers moving into a zoom factor around their midpoint. */
export class PinchGesture {
  private distance = 0;
  /**
   * Call on every pointer move. Returns the zoom factor since the last call
   * and the screen point to zoom toward, or undefined unless both fingers
   * were already down and apart on the previous call.
   */
  update(
    first: Phaser.Input.Pointer,
    second: Phaser.Input.Pointer | undefined,
  ): { factor: number; center: Point } | undefined {
    if (!second?.isDown || !first.isDown) {
      this.distance = 0;
      return undefined;
    }
    const previous = this.distance;
    this.distance = Math.hypot(first.x - second.x, first.y - second.y);
    if (!previous || !this.distance) return undefined;
    return {
      factor: this.distance / previous,
      center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    };
  }
  reset(): void {
    this.distance = 0;
  }
}

/** True for a finger press while Phone mode is on. */
export function phoneTouch(pointer: Phaser.Input.Pointer): boolean {
  return settings().phoneMode && pointer.wasTouch;
}
