import type { Point } from "@bac/shared";

/** A camera position: the view centre in screen pixels at zoom 1, and the zoom. */
export interface CameraView {
  center: Point;
  zoom: number;
}

/** Centres closer than this (screen pixels at zoom 1) count as the same view. */
const SAME_CENTER = 0.5;

export function sameView(a: CameraView, b: CameraView): boolean {
  return (
    Math.abs(a.center.x - b.center.x) < SAME_CENTER &&
    Math.abs(a.center.y - b.center.y) < SAME_CENTER &&
    a.zoom === b.zoom
  );
}

/** The zoom to restore, kept within the camera's current limits. */
export function restoredZoom(saved: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, saved));
}

/**
 * The one view a player can return to after jumping to headquarters (#130).
 * It is browser camera state only: it never enters the game state, commands
 * or snapshots.
 */
export class ViewBookmark {
  private saved: CameraView | null = null;

  /**
   * Remembers `before` when a jump to headquarters actually changed the view.
   * A jump that leaves the view where it was (H pressed while already centred
   * on headquarters) keeps the earlier bookmark. Returns whether it saved.
   */
  recordJump(before: CameraView, after: CameraView): boolean {
    if (sameView(before, after)) return false;
    this.saved = { center: { ...before.center }, zoom: before.zoom };
    return true;
  }

  /** Returns the saved view and forgets it, or null when there is none. */
  take(): CameraView | null {
    const saved = this.saved;
    this.saved = null;
    return saved;
  }

  clear(): void {
    this.saved = null;
  }
}
