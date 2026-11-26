import type { GameState } from "@bac/shared";

export const PAUSED_ANNOUNCEMENT = "Match paused. Press Space to resume.";
export const RESUMED_ANNOUNCEMENT = "Match resumed.";

/**
 * Tells screen-reader users when the match pauses or resumes (#566). The
 * status bar (`#message`, `role="status"`) is the channel; this decides when
 * it should say so: once on each change of the visible pause (the paused
 * banner), whatever caused it (Space, the Pause button, a dialog that pauses),
 * and never on an ordinary frame. A different `GameState` is a new match, a
 * loaded save, a restart or a replay: those bring their own message, so the
 * pause state is only remembered there, not announced.
 */
export class PauseAnnouncer {
  private state: GameState | null = null;
  private paused = false;

  /**
   * The announcement for this frame, or undefined when there is none.
   * `paused` is whether the paused banner shows; `live` whether a match is
   * being played (started, not over, not a replay), so a banner hidden by the
   * result or a replay is not reported as a resume.
   */
  next(state: GameState, paused: boolean, live: boolean): string | undefined {
    if (state !== this.state) {
      this.state = state;
      this.paused = paused;
      return undefined;
    }
    if (paused === this.paused) return undefined;
    this.paused = paused;
    if (paused) return PAUSED_ANNOUNCEMENT;
    return live ? RESUMED_ANNOUNCEMENT : undefined;
  }
}

/**
 * Writes the status bar only when its text changes, so a live region is not
 * rewritten with the same words on every frame (#566).
 */
export function setStatus(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}
