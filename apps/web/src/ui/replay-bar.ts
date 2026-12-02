import type { BattleScene } from "../game/BattleScene";
import { togglePause, view } from "../game/session";
import { BUILD_INFO } from "../build-info";
import { REPLAY_SPEEDS } from "../replay/playback";
import { matchRecorder } from "../replay/record";
import {
  canExportReplay,
  replayFileName,
  serializeReplayFile,
} from "../replay/replay-file";
import { $ } from "./dom";
import { keyShortcuts } from "./key-hint";
import { formatMatchTime } from "./match-summary";
import { showResult } from "./result-screen";

/** Whether the slider is being dragged, so the clock does not fight the hand. */
let dragging = false;

/** Describe the slider's selected time, including a drag preview or pending seek. */
function updateSeekValueText(seek: HTMLInputElement, length: number): void {
  const text = `${formatMatchTime(Number(seek.value))} of ${formatMatchTime(length)}`;
  if (seek.getAttribute("aria-valuetext") !== text)
    seek.setAttribute("aria-valuetext", text);
}

/** The replay controls, shown over the battlefield while a replay plays. */
export function replayBar(): string {
  const speeds = REPLAY_SPEEDS.map(
    (speed) =>
      `<button type="button" class="small-button" data-replay-speed="${speed}" aria-pressed="${speed === 1}">${speed}×</button>`,
  ).join("");
  return `<section id="replay-bar" class="replay-bar" aria-label="Match replay" hidden>
    <span class="eyebrow">REPLAY</span>
    <button id="replay-toggle" type="button" class="small-button"${keyShortcuts("Space")}>Pause <kbd>SPACE</kbd></button>
    <button id="replay-back" type="button" class="small-button" aria-label="Back 10 seconds" title="Back 10 seconds">−10s</button>
    <button id="replay-forward" type="button" class="small-button" aria-label="Forward 10 seconds" title="Forward 10 seconds">+10s</button>
    <input id="replay-seek" type="range" min="0" max="1" step="1" value="0" aria-label="Replay position" />
    <span id="replay-time" class="replay-time" aria-hidden="true">00:00 / 00:00</span>
    <span class="replay-speeds" role="group" aria-label="Replay speed">${speeds}</span>
    <button id="replay-close" type="button" class="small-button" title="Back to results (Escape)">Back to results</button>
    <span id="replay-status" class="replay-status" role="status" aria-live="polite"></span>
  </section>`;
}

/**
 * Shows the replay controls once `view.replay` is set, from the result card
 * or from a replay file (#740), and moves focus to them.
 */
export function enterReplayView(): void {
  $("result-screen").hidden = true;
  document.querySelector<HTMLElement>(".sidebar")!.inert = true;
  // Show the controls before moving focus to them: a hidden element
  // cannot take focus.
  updateReplayUi();
  $("replay-toggle").focus();
}

/** Saves the finished match's recording as a replay file (#740). */
function downloadReplay(): void {
  const record = matchRecorder.record();
  if (!canExportReplay(record, BUILD_INFO.revision)) return;
  const url = URL.createObjectURL(
    new Blob([serializeReplayFile(record)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = replayFileName(record);
  document.body.append(link);
  link.click();
  link.remove();
  // Revoke after the browser has started the download.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function resultButton(id: string, text: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.id = id;
  button.type = "button";
  button.className = "secondary-button result-menu";
  button.textContent = text;
  button.hidden = true;
  $("result-menu").before(button);
  return button;
}

/**
 * Adds "Watch replay" and "Download replay" to the result card and wires the
 * controls. `toMenu` closes a replay opened from a file, which returns to the
 * main menu rather than to a result card.
 */
export function bindReplay(battle: BattleScene, toMenu: () => void): void {
  const watch = resultButton("watch-replay", "Watch replay");
  resultButton("download-replay", "Download replay").addEventListener(
    "click",
    downloadReplay,
  );
  const sidebar = document.querySelector<HTMLElement>(".sidebar")!;
  const seek = $<HTMLInputElement>("replay-seek");

  watch.addEventListener("click", () => {
    if (battle.startReplay()) enterReplayView();
  });
  const close = () => {
    const replay = view.replay;
    if (!replay) return;
    battle.stopReplay();
    sidebar.inert = false;
    if (replay.origin === "file") {
      updateReplayUi();
      toMenu();
      $("open-replay").focus();
      return;
    }
    // Show the result card and its button now, then give the button focus.
    showResult(view.state);
    updateReplayUi();
    watch.focus();
  };
  $("replay-close").addEventListener("click", close);
  document.addEventListener("keydown", (event) => {
    if (
      event.key !== "Escape" ||
      !view.replay ||
      document.querySelector("dialog[open]")
    )
      return;
    event.preventDefault();
    close();
  });
  $("replay-toggle").addEventListener("click", togglePause);
  $("replay-back").addEventListener("click", () => view.replay?.skip(-10));
  $("replay-forward").addEventListener("click", () => view.replay?.skip(10));
  for (const button of document.querySelectorAll<HTMLElement>(
    "[data-replay-speed]",
  ))
    button.addEventListener("click", () => {
      if (view.replay)
        view.replay.speed = Number(
          button.dataset.replaySpeed,
        ) as (typeof REPLAY_SPEEDS)[number];
    });
  // The slider only moves the replay when released, so dragging it does not
  // start a jump for every value it passes.
  seek.addEventListener("pointerdown", () => (dragging = true));
  seek.addEventListener("input", () => {
    updateSeekValueText(seek, view.replay?.length ?? 0);
    $("replay-time").textContent =
      `${formatMatchTime(Number(seek.value))} / ${formatMatchTime(view.replay?.length ?? 0)}`;
  });
  seek.addEventListener("change", () => {
    dragging = false;
    battle.seekReplay(Number(seek.value));
  });
  seek.addEventListener("pointerup", () => (dragging = false));
  seek.addEventListener("pointercancel", () => {
    // The preview was abandoned. Resume displaying the replay position.
    dragging = false;
    updateReplayUi();
  });
  seek.addEventListener("blur", () => (dragging = false));
}

/** Keeps the result-card button and the replay bar in step with the match. */
export function updateReplayUi(): void {
  const replay = view.replay;
  $("watch-replay").hidden = !!replay || !matchRecorder.record();
  $("download-replay").hidden =
    !!replay || !canExportReplay(matchRecorder.record(), BUILD_INFO.revision);
  const bar = $("replay-bar");
  bar.hidden = !replay;
  if (!replay) return;
  const closeLabel = replay.origin === "file" ? "Main menu" : "Back to results";
  const closeButton = $("replay-close");
  if (closeButton.textContent !== closeLabel) {
    closeButton.textContent = closeLabel;
    closeButton.title = `${closeLabel} (Escape)`;
  }
  const seek = $<HTMLInputElement>("replay-seek");
  if (seek.max !== String(replay.length)) seek.max = String(replay.length);
  // The slider follows playback, also while it keeps keyboard focus; only a
  // drag in progress holds it where the hand put it.
  if (!dragging) seek.value = String(replay.seekTarget ?? replay.tick);
  updateSeekValueText(seek, replay.length);
  if (!dragging)
    $("replay-time").textContent =
      `${formatMatchTime(replay.tick)} / ${formatMatchTime(replay.length)}`;
  $("replay-toggle").innerHTML =
    `${replay.paused ? "Play" : "Pause"} <kbd>SPACE</kbd>`;
  for (const button of document.querySelectorAll<HTMLElement>(
    "[data-replay-speed]",
  ))
    button.setAttribute(
      "aria-pressed",
      String(Number(button.dataset.replaySpeed) === replay.speed),
    );
  const status = $("replay-status");
  const text = replay.problem
    ? `${replay.problem} The replay was stopped.`
    : replay.seeking
      ? `Jumping to ${formatMatchTime(replay.seekTarget ?? 0)}…`
      : replay.ended
        ? "End of the match. This replay matches the recorded match."
        : // A file is only known to reproduce its match once it reaches the
          // recorded end hash (#740).
          replay.origin === "file"
          ? "Unverified until it reaches the end of the match."
          : "";
  if (status.textContent !== text) status.textContent = text;
  status.dataset.problem = String(!!replay.problem);
}
