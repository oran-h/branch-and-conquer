import type { GameCommand, GameState } from "@bac/shared";
import { BUILD_INFO, REPOSITORY_URL } from "./build-info";
import type { CrashReport } from "./crash/crash-guard";

const HISTORY_LIMIT = 200;
const recentCommands: GameCommand[] = [];

export function recordCommand(command: GameCommand): void {
  recentCommands.push(structuredClone(command));
  if (recentCommands.length > HISTORY_LIMIT) recentCommands.shift();
}

export function resetDiagnostics(): void {
  recentCommands.length = 0;
}

/**
 * `error` is the crash that stopped the match (#793), when there was one. It
 * is an optional addition: reports without it keep format version 1 unchanged.
 */
export function diagnosticReport(state: GameState, error?: CrashReport) {
  return structuredClone({
    formatVersion: 1,
    build: BUILD_INFO,
    environment: { browser: navigator.userAgent },
    seed: state.seed,
    difficulty: state.difficulty,
    tick: state.tick,
    ...(error ? { error } : {}),
    state,
    recentCommands,
    note: "Current game snapshot and up to 200 accepted commands. This is diagnostic context, not a complete match replay.",
  });
}

/** Without the snapshot, for a crash that left state which cannot be copied or written. */
function crashOnlyReport(state: GameState, error: CrashReport) {
  return {
    formatVersion: 1,
    build: BUILD_INFO,
    environment: { browser: navigator.userAgent },
    tick: state.tick,
    error,
    state: null,
    recentCommands,
    note: "The game snapshot could not be copied or written. Error details and up to 200 accepted commands are included.",
  };
}

/**
 * The diagnostics file's text. After a crash the state may be impossible to
 * copy or to serialize (for example a cycle left by a half-finished tick:
 * `structuredClone` keeps it, `JSON.stringify` throws), so both steps are
 * guarded and the error report is kept without the snapshot (#798 review).
 */
export function diagnosticsText(state: GameState, error?: CrashReport): string {
  try {
    return JSON.stringify(diagnosticReport(state, error), null, 2);
  } catch (failure) {
    if (!error) throw failure;
  }
  try {
    return JSON.stringify(crashOnlyReport(state, error), null, 2);
  } catch {
    // Even the command history could not be written: keep the error itself.
    return JSON.stringify(
      { formatVersion: 1, build: BUILD_INFO, error, state: null },
      null,
      2,
    );
  }
}

export function downloadDiagnostics(
  state: GameState,
  error?: CrashReport,
): void {
  const blob = new Blob([diagnosticsText(state, error)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `branch-and-conquer-${BUILD_INFO.revision.slice(0, 7)}-tick-${state.tick}${error ? "-crash" : ""}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The bug template, prefilled with the build and, after a crash, its error. */
export function bugReportUrl(error?: CrashReport): string {
  const query = new URLSearchParams({
    template: "bug.yml",
    version: `Build ${BUILD_INFO.version}, commit ${BUILD_INFO.revision}\nBrowser: ${navigator.userAgent}`,
  });
  if (error) {
    query.set("title", `[Bug] Crash: ${error.message.slice(0, 80)}`);
    query.set(
      "behavior",
      `Expected: the match keeps running.\nObserved: the match stopped with an error (${error.where}${error.tick === null ? "" : `, tick ${error.tick}`}).\n\n${error.name}: ${error.message}`,
    );
    query.set(
      "evidence",
      "Attach the diagnostics file from the crash screen (Download diagnostics).",
    );
  }
  return `${REPOSITORY_URL}/issues/new?${query}`;
}
