/**
 * Tracks a lost WebGL context (#799). While the browser resets the graphics,
 * nothing is drawn but the match would keep running; the player is told and
 * the match is held. If the graphics do not come back in time, the player is
 * offered a reload instead of a blank battlefield forever.
 *
 * Browser presentation state only: holding the match is the player's pause,
 * never a change to the simulation.
 */
export type GraphicsStatus = "running" | "restarting" | "stalled";

/** How long to wait for the browser to restore the context before offering a reload. */
export const RESTORE_WAIT_MS = 10_000;

interface Dependencies {
  /** Holds the match still; called once when the context is lost. */
  hold: () => void;
  onChange: (status: GraphicsStatus) => void;
  setTimer?: (callback: () => void, ms: number) => number;
  clearTimer?: (id: number) => void;
}

export class GraphicsReset {
  private current: GraphicsStatus = "running";
  private timer: number | null = null;

  constructor(private readonly dependencies: Dependencies) {}

  get status(): GraphicsStatus {
    return this.current;
  }

  /** The context was lost. Repeated losses while waiting change nothing. */
  lost(): void {
    if (this.current !== "running") return;
    this.dependencies.hold();
    this.set("restarting");
    const setTimer =
      this.dependencies.setTimer ??
      ((callback, ms) => window.setTimeout(callback, ms));
    this.timer = setTimer(() => {
      this.timer = null;
      if (this.current === "restarting") this.set("stalled");
    }, RESTORE_WAIT_MS);
  }

  /** The renderer rebuilt its resources; drawing works again. */
  restored(): void {
    if (this.current === "running") return;
    if (this.timer !== null) {
      const clearTimer =
        this.dependencies.clearTimer ?? ((id) => window.clearTimeout(id));
      clearTimer(this.timer);
      this.timer = null;
    }
    this.set("running");
  }

  private set(status: GraphicsStatus): void {
    this.current = status;
    this.dependencies.onChange(status);
  }
}
