import type { BattleScene } from "../game/BattleScene";
import { BUILD_INFO } from "../build-info";
import {
  MAX_REPLAY_FILE_SIZE,
  REPLAY_FILE_EXTENSION,
  parseReplayFile,
} from "../replay/replay-file";
import { $ } from "./dom";
import { enterReplayView } from "./replay-bar";

/** "Open replay file" on the main menu (#740). */
export function replayFileButton(className = "secondary-button"): string {
  const role = className.includes("start-menu-item") ? ' role="menuitem"' : "";
  return `<button id="open-replay" type="button" class="${className}"${role} disabled title="Watch a match saved with Download replay.">Open replay file</button>
    <input id="replay-file-input" type="file" accept="${REPLAY_FILE_EXTENSION},application/json" hidden />`;
}

/** Where the menu says why a replay file was refused. */
export function replayFileNote(): string {
  return `<p id="replay-file-note" class="continue-note replay-file-note" role="status" aria-live="polite"></p>`;
}

/**
 * Reads a chosen replay file and opens it in the replay viewer. A refused
 * file changes nothing: the menu stays, with the reason shown.
 */
export function bindReplayFile(battle: BattleScene): void {
  const button = $<HTMLButtonElement>("open-replay");
  const input = $<HTMLInputElement>("replay-file-input");
  const note = $("replay-file-note");
  void battle.ready.then(() => {
    button.disabled = false;
  });
  button.addEventListener("click", () => {
    note.textContent = "";
    // Clear the last choice so choosing the same file again still opens it.
    input.value = "";
    input.click();
  });
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    // Refuse an oversized file before reading any of it.
    if (file.size > MAX_REPLAY_FILE_SIZE) {
      note.textContent = "This replay file is too large.";
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      note.textContent = "The replay file could not be read.";
      return;
    }
    const result = parseReplayFile(text, BUILD_INFO.revision);
    if (!result.ok) {
      note.textContent = result.reason;
      return;
    }
    if (!battle.startFileReplay(result.record)) return;
    note.textContent = "";
    $("start-screen").hidden = true;
    enterReplayView();
  });
}
