/**
 * Records the first unexpected error of a session so the game can stop
 * safely instead of freezing on a still frame (#793).
 *
 * Phaser schedules its next frame only after the current one returns, so one
 * exception in a frame ends the game loop for good. The battle scene catches
 * errors from its frame and records them here; global `error` and
 * `unhandledrejection` events are recorded too. Listeners (the crash dialog,
 * automatic recovery) react once per crash.
 *
 * Browser presentation state only: it never reads or changes the simulation.
 */
export type CrashSource = "match loop" | "window error" | "unhandled rejection";

export interface CrashReport {
  message: string;
  name: string;
  stack: string | null;
  where: CrashSource;
  /** The simulation tick when the error happened, if a match existed. */
  tick: number | null;
  /** Wall-clock time of the error, for the diagnostics file only. */
  at: string;
}

type Listener = (report: CrashReport) => void;

/** Longest message kept, so a huge thrown value cannot bloat reports. */
const MAX_MESSAGE = 500;
const MAX_STACK = 4000;

function describe(
  error: unknown,
): Pick<CrashReport, "message" | "name" | "stack"> {
  if (error instanceof Error) {
    return {
      name: error.name || "Error",
      message: (error.message || String(error)).slice(0, MAX_MESSAGE),
      stack: error.stack ? error.stack.slice(0, MAX_STACK) : null,
    };
  }
  let message: string;
  try {
    message = typeof error === "string" ? error : JSON.stringify(error);
  } catch {
    message = String(error);
  }
  return {
    name: "Non-error value",
    message: (message ?? String(error)).slice(0, MAX_MESSAGE),
    stack: null,
  };
}

export class CrashGuard {
  private current: CrashReport | null = null;
  private readonly listeners: Listener[] = [];

  constructor(private readonly clock: () => Date = () => new Date()) {}

  /** The first error of the current crash, or null while running normally. */
  get report(): CrashReport | null {
    return this.current;
  }

  get crashed(): boolean {
    return this.current !== null;
  }

  /**
   * Records `error` unless a crash is already being handled; later errors
   * (often consequences of the first) never replace the original report.
   * Returns whether this call started a crash.
   */
  record(error: unknown, where: CrashSource, tick: number | null): boolean {
    if (this.current) return false;
    this.current = {
      ...describe(error),
      where,
      tick,
      at: this.clock().toISOString(),
    };
    for (const listener of [...this.listeners]) {
      try {
        listener(this.current);
      } catch {
        // One failing listener must not keep the others (the dialog, the
        // recovery halt) from reacting.
      }
    }
    return true;
  }

  /** Ends the crash after the player loaded a checkpoint or left the match. */
  clear(): void {
    this.current = null;
  }

  onCrash(listener: Listener): void {
    this.listeners.push(listener);
  }
}

export const crashGuard = new CrashGuard();

/**
 * Errors that are not failures of the game: browser extensions running in the
 * page, a benign layout notice, and media playback the browser refused or
 * interrupted (autoplay policy).
 */
export function ignoredError(error: unknown, filename = ""): boolean {
  if (/^(chrome|moz|safari(-web)?)-extension:/.test(filename)) return true;
  if (error instanceof DOMException)
    return error.name === "NotAllowedError" || error.name === "AbortError";
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  return message.startsWith("ResizeObserver loop");
}

/**
 * Records uncaught errors and unhandled promise rejections. The browser still
 * logs them to the console as usual; nothing is suppressed.
 */
export function installGlobalCrashHandlers(
  target: Pick<Window, "addEventListener">,
  tick: () => number | null,
  guard: CrashGuard = crashGuard,
): void {
  target.addEventListener("error", (event: ErrorEvent) => {
    // Failed image or script loads do not bubble to window; this is a
    // runtime error from script.
    const error = event.error ?? event.message;
    if (ignoredError(error, event.filename)) return;
    guard.record(error, "window error", tick());
  });
  target.addEventListener(
    "unhandledrejection",
    (event: PromiseRejectionEvent) => {
      if (ignoredError(event.reason)) return;
      guard.record(event.reason, "unhandled rejection", tick());
    },
  );
}
