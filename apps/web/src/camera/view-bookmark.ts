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
  /** Where the last alert jump (U, #641) left the camera, while unchanged. */
  private alertLanding: CameraView | null = null;

  /**
   * Remembers `before` when a jump to headquarters actually changed the view.
   * A jump that leaves the view where it was (H pressed while already centred
   * on headquarters) keeps the earlier bookmark. Returns whether it saved.
   */
  recordJump(before: CameraView, after: CameraView): boolean {
    if (sameView(before, after)) return false;
    this.saved = copy(before);
    this.alertLanding = null;
    return true;
  }

  /**
   * An alert jump (U, #641). Jumping on from where the previous alert jump
   * landed, without the player moving the camera in between, keeps the view
   * saved before the first one, so B returns there and not to an earlier
   * alert. Otherwise it records like any other jump. Returns whether a view
   * to return to was saved or kept by this jump.
   */
  recordAlertJump(before: CameraView, after: CameraView): boolean {
    if (sameView(before, after)) return false;
    const continuing =
      this.saved !== null &&
      this.alertLanding !== null &&
      sameView(before, this.alertLanding);
    if (!continuing) this.saved = copy(before);
    this.alertLanding = copy(after);
    return true;
  }

  /** Returns the saved view and forgets it, or null when there is none. */
  take(): CameraView | null {
    const saved = this.saved;
    this.saved = null;
    this.alertLanding = null;
    return saved;
  }

  clear(): void {
    this.saved = null;
    this.alertLanding = null;
  }
}

const copy = (view: CameraView): CameraView => ({
  center: { ...view.center },
  zoom: view.zoom,
});
