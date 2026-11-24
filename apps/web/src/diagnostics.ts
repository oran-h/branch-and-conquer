import type { GameCommand, GameState } from "@bac/shared";
import { BUILD_INFO, REPOSITORY_URL } from "./build-info";

const HISTORY_LIMIT = 200;
const recentCommands: GameCommand[] = [];

export function recordCommand(command: GameCommand): void {
  recentCommands.push(structuredClone(command));
  if (recentCommands.length > HISTORY_LIMIT) recentCommands.shift();
}

export function resetDiagnostics(): void {
  recentCommands.length = 0;
}

export function diagnosticReport(state: GameState) {
  return structuredClone({
    formatVersion: 1,
    build: BUILD_INFO,
    environment: { browser: navigator.userAgent },
    seed: state.seed,
    difficulty: state.difficulty,
    tick: state.tick,
    state,
    recentCommands,
    note: "Current game snapshot and up to 200 accepted commands. This is diagnostic context, not a complete match replay.",
  });
}

export function downloadDiagnostics(state: GameState): void {
  const blob = new Blob([JSON.stringify(diagnosticReport(state), null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `branch-and-conquer-${BUILD_INFO.revision.slice(0, 7)}-tick-${state.tick}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function bugReportUrl(): string {
  const query = new URLSearchParams({
    template: "bug.yml",
    version: `Build ${BUILD_INFO.version}, commit ${BUILD_INFO.revision}\nBrowser: ${navigator.userAgent}`,
  });
  return `${REPOSITORY_URL}/issues/new?${query}`;
}
